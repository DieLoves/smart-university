import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// 0020: full removal. sp_delete_student takes a student card with all its academic history and
// its account; sp_delete_user takes an account only (a linked card stays without it). The owner
// connection builds the history; the procedures run under SET LOCAL ROLE su_app, as from the web.

function appTx(fn: (c: PoolClient, w: World) => Promise<void>) {
  return withTx(ownerPool, async (c) => {
    const w = await makeWorld(c);
    await c.query("SET LOCAL ROLE su_app");
    await fn(c, w);
  });
}

async function refused(c: PoolClient, re: RegExp, sql: string, params: unknown[]) {
  await c.query("SAVEPOINT r");
  await expect(c.query(sql, params)).rejects.toThrow(re);
  await c.query("ROLLBACK TO SAVEPOINT r");
}

/** Every kind of row that hangs on a student: lesson mark, grade (+history), exam attempt, status history, session. */
async function giveHistory(c: PoolClient, w: World, s: { id: number; userId: number }) {
  await c.query("RESET ROLE");
  await asActor(c, w.adminUserId);
  const lesson = await c.query<{ id: number }>(
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
     VALUES ($1, $2, now() + interval '500 days', now() + interval '500 days 1 hour') RETURNING id`,
    [w.course.id, w.classroom.id],
  );
  await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`, [
    lesson.rows[0].id,
    s.id,
  ]);
  await c.query(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES ($1, $2, 'current', 4, $3)`,
    [w.course.id, s.id, w.teacher.userId],
  );
  const exam = await c.query<{ id: number }>(
    `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, opens_at, closes_at, max_attempts, created_by)
     VALUES ($1, 'exam', 'Экзамен', 30, 50, now() - interval '2 days', now() - interval '1 day', 1, $2) RETURNING id`,
    [w.course.id, w.teacher.userId],
  );
  const result = await c.query<{ id: number }>(
    `INSERT INTO exam_results (exam_id, student_id, attempt_no, passed, status, score_percent, started_at, deadline_at, finished_at)
     VALUES ($1, $2, 1, true, 'finished', 90, now() - interval '1 hour', now(), now() - interval '30 minutes') RETURNING id`,
    [exam.rows[0].id, s.id],
  );
  await c.query(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by, exam_result_id)
     VALUES ($1, $2, 'final', 5, $3, $4)`,
    [w.course.id, s.id, w.teacher.userId, result.rows[0].id],
  );
  await c.query("UPDATE students SET status = 'academic_leave' WHERE id = $1", [s.id]);
  await c.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, md5(random()::text), now() + interval '1 day')`,
    [s.userId],
  );
  await c.query("SET LOCAL ROLE su_app");
}

const TRACES = [
  "students WHERE id = $1",
  "enrollments WHERE student_id = $1",
  "attendance WHERE student_id = $1",
  "grades WHERE student_id = $1",
  "grade_history WHERE student_id = $1",
  "exam_results WHERE student_id = $1",
  "student_status_history WHERE student_id = $1",
];

/** Row counts per table for a student and its account (owner view: su_app does not read every table). */
async function traces(c: PoolClient, s: { id: number; userId: number }) {
  await c.query("RESET ROLE");
  const counts: Record<string, number> = {};
  for (const t of TRACES) {
    const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`, [s.id]);
    counts[t.split(" ")[0]] = rows[0].n;
  }
  for (const t of ["users WHERE id = $1", "sessions WHERE user_id = $1"]) {
    const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`, [s.userId]);
    counts[t.split(" ")[0]] = rows[0].n;
  }
  await c.query("SET LOCAL ROLE su_app");
  return counts;
}

describe("sp_delete_student (0020)", () => {
  test("removes the card, all its academic history and its account", () =>
    appTx(async (c, w) => {
      const s = w.students[0];
      await giveHistory(c, w, s);
      const before = await traces(c, s);
      for (const t of ["students", "enrollments", "attendance", "grades", "grade_history", "exam_results", "student_status_history", "users", "sessions"]) {
        expect(before[t], t).toBeGreaterThan(0);
      }

      await asActor(c, w.adminUserId);
      await c.query("CALL sp_delete_student($1)", [s.id]);

      expect(Object.values(await traces(c, s)).every((n) => n === 0)).toBe(true);
      // the other students keep theirs
      expect((await traces(c, w.students[1])).enrollments).toBe(1);

      // the deletion itself stays in the audit, with the administrator as the actor
      await c.query("RESET ROLE");
      const audit = await c.query(
        `SELECT table_name FROM audit_logs WHERE operation = 'DELETE' AND actor_user_id = $1
            AND ((table_name = 'students' AND record_id = $2) OR (table_name = 'users' AND record_id = $3))
          ORDER BY table_name`,
        [w.adminUserId, s.id, s.userId],
      );
      expect(audit.rows.map((r) => r.table_name)).toEqual(["students", "users"]);
    }));

  test("a card without an account is removed too", () =>
    appTx(async (c, w) => {
      const s = w.students[0];
      await c.query("RESET ROLE");
      await c.query("UPDATE students SET user_id = NULL WHERE id = $1", [s.id]);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.adminUserId);
      await c.query("CALL sp_delete_student($1)", [s.id]);
      const counts = await traces(c, s);
      expect(counts.students).toBe(0);
      // the account was not linked any more: it is not the card's to remove
      expect(counts.users).toBe(1);
    }));

  test("only an administrator; an unknown id is refused", () =>
    appTx(async (c, w) => {
      const s = w.students[0];
      await giveHistory(c, w, s);
      for (const who of [w.teacher.userId, w.students[1].userId]) {
        await asActor(c, who);
        await refused(c, /SU_FORBIDDEN: удалять студентов может только администратор/, "CALL sp_delete_student($1)", [s.id]);
      }
      await asActor(c, w.adminUserId);
      await refused(c, /SU_FORBIDDEN: студент не найден/, "CALL sp_delete_student($1)", [-1]);
      expect((await traces(c, s)).grades).toBe(2);
    }));
});

describe("sp_delete_user (0020)", () => {
  test("removes an account; a linked student card stays, without it", () =>
    appTx(async (c, w) => {
      const s = w.students[0];
      await giveHistory(c, w, s);
      await asActor(c, w.adminUserId);
      await c.query("CALL sp_delete_user($1)", [s.userId]);

      const counts = await traces(c, s);
      expect(counts.users).toBe(0);
      expect(counts.sessions).toBe(0);
      expect(counts.students).toBe(1);
      expect(counts.grades).toBe(2);
      await c.query("RESET ROLE");
      const card = await c.query("SELECT user_id FROM students WHERE id = $1", [s.id]);
      expect(card.rows[0].user_id).toBeNull();
    }));

  test("removes a pending registration", () =>
    appTx(async (c, w) => {
      await c.query("SELECT set_config('app.user_id', '', true)");
      const u = await c.query<{ id: number }>(
        `INSERT INTO users (email, password_hash, role_id, status, display_name)
         VALUES ($1, 'x', (SELECT id FROM roles WHERE code = 'student'), 'pending', 'Новый') RETURNING id`,
        [`pending-${Date.now().toString(36)}@delete.test`],
      );
      await asActor(c, w.adminUserId);
      await c.query("CALL sp_delete_user($1)", [u.rows[0].id]);
      await c.query("RESET ROLE");
      expect((await c.query("SELECT 1 FROM users WHERE id = $1", [u.rows[0].id])).rowCount).toBe(0);
    }));

  test("refuses: not an administrator, oneself, an author of grades or tests, an unknown id", () =>
    appTx(async (c, w) => {
      const s = w.students[0];
      await giveHistory(c, w, s);
      for (const who of [w.teacher.userId, w.students[1].userId]) {
        await asActor(c, who);
        await refused(c, /SU_FORBIDDEN: удалять пользователей может только администратор/, "CALL sp_delete_user($1)", [s.userId]);
      }
      await asActor(c, w.adminUserId);
      await refused(c, /SU_FORBIDDEN: нельзя удалить собственную учётную запись/, "CALL sp_delete_user($1)", [w.adminUserId]);
      await refused(c, /SU_FORBIDDEN: .*заблокируйте/, "CALL sp_delete_user($1)", [w.teacher.userId]);
      await refused(c, /SU_FORBIDDEN: пользователь не найден/, "CALL sp_delete_user($1)", [-1]);
      // a teacher who authored nothing goes; his card stays
      await c.query("CALL sp_delete_user($1)", [w.otherTeacher.userId]);
      await c.query("RESET ROLE");
      const card = await c.query("SELECT user_id FROM teachers WHERE id = $1", [w.otherTeacher.id]);
      expect(card.rows[0].user_id).toBeNull();
    }));
});
