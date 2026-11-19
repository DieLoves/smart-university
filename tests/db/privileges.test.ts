import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { appPool, asActor, loginPool, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// Real separate logins, not SET ROLE: under SET ROLE session_user stays su_owner, which
// fn_current_actor() trusts, so a spoofing test would prove nothing. Other connections cannot
// see uncommitted rows, so the fixtures are committed here and removed in afterAll.
const teacherPool = loginPool("t_demo1", "SU_TEACHER_PASSWORD");
const readerPool = loginPool("su_reader", "SU_READER_PASSWORD");
const adminPool = loginPool("su_admin", "SU_ADMIN_PASSWORD");

/** World whose course teacher logs in as t_demo1. */
let own: World;
/** Another world whose course teacher logs in as t_demo2. */
let other: World;
/** A lesson of own.course. */
let lessonId: number;

const denied = { code: "42501" };

async function committed<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

async function addGrade(c: PoolClient, w: World, createdBy: number) {
  const { rows } = await c.query<{ id: number }>(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by)
     VALUES ($1, $2, 'current', 5, $3) RETURNING id`,
    [w.course.id, w.students[0].id, createdBy],
  );
  return rows[0].id;
}

/** Removes everything the worlds left behind (owner, triggers off: no guards, no audit). */
async function cleanup(worlds: World[]) {
  await committed(ownerPool, async (c) => {
    await c.query("SET LOCAL session_replication_role = replica");
    const courses = worlds.map((w) => w.course.id);
    const students = worlds.flatMap((w) => w.students.map((s) => s.id));
    const teachers = worlds.flatMap((w) => [w.teacher.id, w.otherTeacher.id]);
    const users = worlds.flatMap((w) => [
      w.adminUserId,
      w.teacher.userId,
      w.otherTeacher.userId,
      ...w.students.map((s) => s.userId),
    ]);
    const groups = worlds.flatMap((w) => [w.group.id, w.otherGroup.id]);
    const ids = async (sql: string, params: unknown[]) =>
      (await c.query<{ id: number }>(sql, params)).rows.map((r) => r.id);

    const lessons = await ids("SELECT id FROM schedule WHERE course_id = ANY($1)", [courses]);
    const grades = await ids("SELECT id FROM grades WHERE course_id = ANY($1)", [courses]);
    const enrollments = await ids(
      "SELECT id FROM enrollments WHERE course_id = ANY($1) OR student_id = ANY($2)",
      [courses, students],
    );
    const { rows: tree } = await c.query<{ specialties: number[]; faculties: number[] }>(
      `SELECT array_agg(DISTINCT sp.id) AS specialties, array_agg(DISTINCT sp.faculty_id) AS faculties
         FROM groups g JOIN specialties sp ON sp.id = g.specialty_id
        WHERE g.id = ANY($1)`,
      [groups],
    );

    await c.query(
      `DELETE FROM audit_logs a
        USING (VALUES ('users', $1::int[]), ('students', $2::int[]), ('teachers', $3::int[]),
                      ('teacher_subjects', $4::int[]), ('enrollments', $5::int[]),
                      ('schedule', $6::int[]), ('grades', $7::int[])) v(t, ids)
        WHERE a.table_name = v.t AND a.record_id = ANY(v.ids)`,
      [users, students, teachers, courses, enrollments, lessons, grades],
    );
    await c.query("DELETE FROM attendance WHERE lesson_id = ANY($1)", [lessons]);
    await c.query("DELETE FROM grade_history WHERE course_id = ANY($1)", [courses]);
    await c.query("DELETE FROM grades WHERE id = ANY($1)", [grades]);
    await c.query("DELETE FROM schedule WHERE id = ANY($1)", [lessons]);
    await c.query("DELETE FROM enrollments WHERE id = ANY($1)", [enrollments]);
    await c.query("DELETE FROM teacher_subjects WHERE id = ANY($1)", [courses]);
    await c.query("DELETE FROM student_status_history WHERE student_id = ANY($1)", [students]);
    await c.query(
      "DELETE FROM notifications WHERE recipient_user_id = ANY($1) OR sender_user_id = ANY($1)",
      [users],
    );
    await c.query("DELETE FROM students WHERE id = ANY($1)", [students]);
    await c.query("DELETE FROM teachers WHERE id = ANY($1)", [teachers]);
    await c.query("DELETE FROM groups WHERE id = ANY($1)", [groups]);
    await c.query("DELETE FROM specialties WHERE id = ANY($1)", [tree[0].specialties]);
    await c.query("DELETE FROM faculties WHERE id = ANY($1)", [tree[0].faculties]);
    await c.query("DELETE FROM subjects WHERE id = ANY($1)", [worlds.map((w) => w.subject.id)]);
    await c.query("DELETE FROM classrooms WHERE id = ANY($1)", [
      worlds.flatMap((w) => [w.classroom.id, w.otherClassroom.id]),
    ]);
    await c.query("DELETE FROM users WHERE id = ANY($1)", [users]);
  });
}

beforeAll(async () => {
  await committed(ownerPool, async (c) => {
    own = await makeWorld(c);
    other = await makeWorld(c);
    await c.query("UPDATE teachers SET db_login = 't_demo1' WHERE id = $1", [own.teacher.id]);
    await c.query("UPDATE teachers SET db_login = 't_demo2' WHERE id = $1", [other.teacher.id]);
    await asActor(c, own.adminUserId);
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
       VALUES ($1, $2, now() + interval '400 days', now() + interval '400 days 1 hour')
       RETURNING id`,
      [own.course.id, own.classroom.id],
    );
    lessonId = rows[0].id;
  });
});

afterAll(async () => {
  try {
    if (own && other) await cleanup([own, other]);
  } finally {
    await Promise.all([teacherPool.end(), readerPool.end(), adminPool.end()]);
  }
});

describe("teacher login t_demo1 (member of su_teacher)", () => {
  test("su_teacher login cannot delete students", () =>
    withTx(teacherPool, async (c) => {
      const { rows } = await c.query(
        "SELECT session_user::text AS login, pg_has_role('su_teacher', 'MEMBER') AS teacher",
      );
      expect(rows[0]).toEqual({ login: "t_demo1", teacher: true });
      await expect(
        c.query("DELETE FROM students WHERE id = $1", [own.students[0].id]),
      ).rejects.toMatchObject(denied);
    }));

  test("t_demo1 grades own course", () =>
    withTx(teacherPool, async (c) => {
      const id = await addGrade(c, own, own.teacher.userId);
      expect(id).toBeGreaterThan(0);
      await c.query("UPDATE grades SET value = 4, comment = 'исправлено' WHERE id = $1", [id]);
    }));

  test("t_demo1 cannot grade other course even with spoofed app.user_id", async () => {
    for (const spoofed of [other.adminUserId, other.teacher.userId]) {
      await withTx(teacherPool, async (c) => {
        await asActor(c, spoofed);
        await expect(addGrade(c, other, spoofed)).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
      });
    }
  });

  test("t_demo1 can insert attendance for own course", () =>
    withTx(teacherPool, async (c) => {
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')
         RETURNING id`,
        [lessonId, own.students[0].id],
      );
      await c.query("UPDATE attendance SET status = 'late' WHERE id = $1", [rows[0].id]);
    }));

  test("t_demo1 writes exams, questions, answers and notifications of own course", () =>
    withTx(teacherPool, async (c) => {
      const exam = await c.query<{ id: number }>(
        `INSERT INTO exams (course_id, kind, title, duration_min, pass_percent, created_by)
         VALUES ($1, 'test', 'Самопроверка', 20, 50, $2) RETURNING id`,
        [own.course.id, own.teacher.userId],
      );
      const examId = exam.rows[0].id;
      await c.query("UPDATE exams SET title = 'Самопроверка 1' WHERE id = $1", [examId]);
      const q = await c.query<{ id: number }>(
        `INSERT INTO questions (exam_id, text, type, points, position)
         VALUES ($1, 'Вопрос', 'single', 1, 1) RETURNING id`,
        [examId],
      );
      const a = await c.query<{ id: number }>(
        `INSERT INTO answers (question_id, text, is_correct, position)
         VALUES ($1, 'Ответ', true, 1), ($1, 'Лишний', false, 2) RETURNING id`,
        [q.rows[0].id],
      );
      await c.query("UPDATE answers SET text = 'Верный ответ' WHERE id = $1", [a.rows[0].id]);
      await c.query("DELETE FROM answers WHERE id = $1", [a.rows[1].id]);
      await c.query(
        `INSERT INTO notifications (recipient_user_id, sender_user_id, kind, title, body)
         VALUES ($1, $2, 'message', 'Тест', 'Откройте самопроверку')`,
        [own.students[0].userId, own.teacher.userId],
      );
    }));

  test("t_demo1 cannot read users/sessions", async () => {
    for (const table of ["users", "sessions", "password_resets", "login_history"]) {
      await expect(teacherPool.query(`SELECT 1 FROM ${table} LIMIT 1`)).rejects.toMatchObject(
        denied,
      );
    }
  });

  test("t_demo1 can read reporting views", async () => {
    const { rows } = await teacherPool.query(
      "SELECT * FROM v_student_performance WHERE student_id = ANY($1)",
      [own.students.map((s) => s.id)],
    );
    expect(rows).toHaveLength(3);
  });

  test("audit_logs.db_user = 't_demo1' for his grade", async () => {
    // Even a spoofed app.user_id is ignored: the actor is the teacher behind the login.
    const id = await committed(teacherPool, async (c) => {
      await asActor(c, own.adminUserId);
      return addGrade(c, own, own.teacher.userId);
    });
    const { rows } = await ownerPool.query(
      `SELECT db_user, actor_user_id FROM audit_logs
        WHERE table_name = 'grades' AND operation = 'INSERT' AND record_id = $1`,
      [id],
    );
    expect(rows).toEqual([{ db_user: "t_demo1", actor_user_id: own.teacher.userId }]);
    const history = await ownerPool.query(
      "SELECT changed_by FROM grade_history WHERE grade_id = $1 AND operation = 'INSERT'",
      [id],
    );
    expect(history.rows).toEqual([{ changed_by: own.teacher.userId }]);
  });
});

describe("read-only login su_reader", () => {
  test("su_reader can select views but not tables", async () => {
    const { rows: views } = await ownerPool.query<{ viewname: string }>(
      `SELECT viewname FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\\_%'
        ORDER BY viewname`,
    );
    expect(views.length).toBeGreaterThanOrEqual(5);
    for (const { viewname } of views) {
      await readerPool.query(`SELECT * FROM ${viewname}`);
    }
    const perf = await readerPool.query(
      "SELECT * FROM v_student_performance WHERE student_id = ANY($1)",
      [own.students.map((s) => s.id)],
    );
    expect(perf.rows).toHaveLength(3);

    for (const table of ["students", "grades", "users", "audit_logs"]) {
      await expect(readerPool.query(`SELECT 1 FROM ${table} LIMIT 1`)).rejects.toMatchObject(
        denied,
      );
    }
  });

  test("su_reader cannot execute sp_start_exam", async () => {
    await expect(readerPool.query("SELECT sp_start_exam(1)")).rejects.toMatchObject(denied);
  });
});

describe("administrator login su_admin", () => {
  test("su_admin cannot archive without a trusted actor; su_app with admin actor can", async () => {
    const student = own.students[1].id;
    await withTx(adminPool, async (c) => {
      await expect(c.query("CALL sp_archive_student($1)", [student])).rejects.toThrow(
        /SU_NO_ACTOR/,
      );
    });
    await withTx(adminPool, async (c) => {
      await asActor(c, own.adminUserId);
      await expect(c.query("CALL sp_archive_student($1)", [student])).rejects.toThrow(
        /SU_NO_ACTOR/,
      );
    });
    await withTx(appPool, async (c) => {
      await asActor(c, own.adminUserId);
      await c.query("CALL sp_archive_student($1)", [student]);
      const { rows } = await c.query("SELECT archived_at FROM students WHERE id = $1", [student]);
      expect(rows[0].archived_at).not.toBeNull();
    });
  });
});

describe("routine EXECUTE privileges", () => {
  const executable = async (role: string) =>
    (
      await ownerPool.query<{ routine: string }>(
        `SELECT p.proname AS routine
           FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege($1, p.oid, 'EXECUTE')
          ORDER BY 1`,
        [role],
      )
    ).rows.map((r) => r.routine);

  test("no routine in schema public is executable by PUBLIC", async () => {
    expect(await executable("public")).toEqual([]);
  });

  test("each role executes only its own routines", async () => {
    const viewHelpers = ["fn_attendance_percent", "fn_course_avg", "fn_student_gpa"];
    expect(await executable("su_reader")).toEqual(viewHelpers);
    expect(await executable("su_teacher")).toEqual(viewHelpers);
    expect(await executable("t_demo1")).toEqual(viewHelpers);
    expect(await executable("su_admin")).toEqual([
      "sp_archive_student",
      "sp_restore_student",
      "sp_transfer_student",
    ]);
    const { rows } = await ownerPool.query<{ routine: string }>(
      `SELECT p.proname AS routine
         FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace
          AND NOT has_function_privilege('su_app', p.oid, 'EXECUTE')`,
    );
    expect(rows.map((r) => r.routine)).toEqual(["fn_finalize_attempt"]);
  });
});
