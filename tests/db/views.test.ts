import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// Data is built as the owner inside the rolled-back transaction with the admin as actor.
// Views are plain views and never write; readers of exam data call fn_close_expired_attempts()
// first (the app does), so the tests that depend on expiry do the same.
function tx(fn: (c: PoolClient, w: World) => Promise<void>) {
  return withTx(ownerPool, async (c) => {
    const w = await makeWorld(c);
    await asActor(c, w.adminUserId);
    await fn(c, w);
  });
}

async function grade(c: PoolClient, w: World, student: number, value: number, kind = "current") {
  await c.query(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES ($1, $2, $3, $4, $5)`,
    [w.course.id, student, kind, value, w.adminUserId],
  );
}

/** A course of `w.group` in an ended period (owner insert; the group's students are enrolled). */
async function pastCourse(c: PoolClient, w: World): Promise<number> {
  const p = await c.query<{ id: number }>(
    `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
     VALUES (1996, 'fall', DATE '1996-09-01', DATE '1996-12-31')
     ON CONFLICT (year_start, term) DO UPDATE SET ends_on = EXCLUDED.ends_on
     RETURNING id`,
  );
  const { rows } = await c.query<{ id: number }>(
    `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
     VALUES ($1, $2, $3, $4, 36) RETURNING id`,
    [w.teacher.id, w.subject.id, w.group.id, p.rows[0].id],
  );
  return rows[0].id;
}

async function gradeIn(c: PoolClient, w: World, course: number, student: number, value: number) {
  await c.query(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES ($1, $2, 'current', $3, $4)`,
    [course, student, value, w.adminUserId],
  );
}

let day = 0;
async function lesson(c: PoolClient, w: World): Promise<number> {
  day += 1;
  const { rows } = await c.query(
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
     VALUES ($1, $2, now() + make_interval(days => $3), now() + make_interval(days => $3, hours => 1))
     RETURNING id`,
    [w.course.id, w.classroom.id, day],
  );
  return rows[0].id;
}

async function attend(c: PoolClient, w: World, student: number, statuses: string[]) {
  for (const st of statuses) {
    const l = await lesson(c, w);
    await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, $3)`, [l, student, st]);
  }
}

async function ids(c: PoolClient, view: string, w: World, col = "student_id") {
  const { rows } = await c.query(`SELECT * FROM ${view} WHERE ${col} = ANY($1::int[])`, [
    w.students.map((s) => s.id),
  ]);
  return rows;
}

describe("reporting views", () => {
  test("there are at least 5 views", () =>
    tx(async (c) => {
      const { rows } = await c.query(
        `SELECT count(*)::int AS n FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\\_%'`,
      );
      expect(rows[0].n).toBeGreaterThanOrEqual(5);
      for (const v of [
        "v_student_card", "v_student_performance", "v_student_rating", "v_top10_students",
        "v_academic_debts", "v_attendance_stats", "v_teacher_load", "v_exam_results_summary",
        "v_schedule_full",
      ]) {
        await c.query(`SELECT * FROM ${v} LIMIT 1`);
      }
    }));

  test("student card and schedule view expose joined names", () =>
    tx(async (c, w) => {
      const l = await lesson(c, w);
      const card = await ids(c, "v_student_card", w, "student_id");
      expect(card).toHaveLength(3);
      expect(card[0].is_archived).toBe(false);
      expect(card[0].full_name).toMatch(/^Студентов-\d-\S+ Студент$/);
      const sch = await c.query("SELECT * FROM v_schedule_full WHERE lesson_id = $1", [l]);
      expect(sch.rows).toHaveLength(1);
      expect(sch.rows[0].group_id).toBe(w.group.id);
      expect(sch.rows[0].classroom_id).toBe(w.classroom.id);
    }));

  test("rating ranks by gpa", () =>
    tx(async (c, w) => {
      const [a, b, d] = w.students.map((s) => s.id);
      await grade(c, w, a, 5);
      await grade(c, w, b, 4);
      await grade(c, w, d, 4);
      const rows = (await ids(c, "v_student_rating", w)).sort((x, y) => x.rank - y.rank);
      expect(rows.map((r) => Number(r.rank))).toEqual([1, 2, 2]);
      expect(rows[0].student_id).toBe(a);
      expect(Number(rows[0].gpa)).toBe(5);
    }));

  test("rating includes only students with at least one grade", () =>
    tx(async (c, w) => {
      await grade(c, w, w.students[0].id, 5);
      expect(await ids(c, "v_student_rating", w)).toHaveLength(1);
    }));

  test("top10 has at most 10 rows", () =>
    tx(async (c, w) => {
      for (const s of w.students) await grade(c, w, s.id, 4);
      const { rows } = await c.query("SELECT * FROM v_top10_students");
      expect(rows.length).toBeLessThanOrEqual(10);
      expect(rows.length).toBeGreaterThanOrEqual(3);
    }));

  test("archived student excluded from rating, top10 and debts; restored student returns", () =>
    tx(async (c, w) => {
      const s = w.students[0].id;
      await grade(c, w, s, 2); // low_grade debt
      const seen = async () => ({
        rating: (await ids(c, "v_student_rating", w)).length,
        top: (await c.query("SELECT 1 FROM v_top10_students WHERE student_id = $1", [s])).rowCount,
        debts: (await ids(c, "v_academic_debts", w)).length,
      });
      expect(await seen()).toEqual({ rating: 1, top: 1, debts: 1 });

      await c.query("SET LOCAL ROLE su_app");
      await c.query("CALL sp_archive_student($1)", [s]);
      await c.query("RESET ROLE");
      expect(await seen()).toEqual({ rating: 0, top: 0, debts: 0 });

      await c.query("SET LOCAL ROLE su_app");
      await c.query("CALL sp_restore_student($1)", [s]);
      await c.query("RESET ROLE");
      expect(await seen()).toEqual({ rating: 1, top: 1, debts: 1 });
    }));

  test("expelled non-archived student is not in rating", () =>
    tx(async (c, w) => {
      const s = w.students[0].id;
      await grade(c, w, s, 5);
      await grade(c, w, w.students[1].id, 4);
      await c.query("UPDATE students SET status = 'expelled' WHERE id = $1", [s]);
      const rating = (await ids(c, "v_student_rating", w)).map((r) => r.student_id);
      expect(rating).toEqual([w.students[1].id]);
      const top = await c.query("SELECT 1 FROM v_top10_students WHERE student_id = $1", [s]);
      expect(top.rowCount).toBe(0);
    }));

  test("graduated student has no debts", () =>
    tx(async (c, w) => {
      const s = w.students[0].id;
      // An ended-period course keeps its active enrollment after the status change.
      const past = await pastCourse(c, w);
      await gradeIn(c, w, past, s, 2);
      expect((await ids(c, "v_academic_debts", w)).map((r) => r.student_id)).toEqual([s]);
      await c.query("UPDATE students SET status = 'graduated' WHERE id = $1", [s]);
      expect(await ids(c, "v_academic_debts", w)).toEqual([]);
    }));

  test("academic_leave student keeps debts", () =>
    tx(async (c, w) => {
      const s = w.students[0].id;
      const past = await pastCourse(c, w);
      await gradeIn(c, w, past, s, 2);
      await c.query("UPDATE students SET status = 'academic_leave' WHERE id = $1", [s]);
      const rows = await ids(c, "v_academic_debts", w);
      expect(rows.map((r) => [r.student_id, r.course_id, r.reason])).toEqual([[s, past, "low_grade"]]);
    }));

  test("debts lists low_grade for average below 3", () =>
    tx(async (c, w) => {
      await grade(c, w, w.students[0].id, 2);
      await grade(c, w, w.students[1].id, 3);
      const rows = await ids(c, "v_academic_debts", w);
      expect(rows.map((r) => [r.student_id, r.reason])).toEqual([[w.students[0].id, "low_grade"]]);
      expect(rows[0].course_id).toBe(w.course.id);
    }));

  test("debts lists low_attendance for 40% attendance", () =>
    tx(async (c, w) => {
      const s = w.students[0].id;
      await attend(c, w, s, ["present", "present", "absent", "absent", "absent", "excused"]);
      const rows = await ids(c, "v_academic_debts", w);
      expect(rows.map((r) => r.reason)).toEqual(["low_attendance"]);
      const perf = await ids(c, "v_student_performance", w);
      const mine = perf.find((r) => r.student_id === s);
      expect(Number(mine.attendance_percent)).toBe(40);
    }));

  test("debts lists exam_failed after closes_at", () =>
    tx(async (c, w) => {
      const [failer, passer, never] = w.students.map((s) => s.id);
      const mk = async (kind: string) =>
        (
          await c.query(
            `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                                pass_percent, created_by)
             VALUES ($1, $2, 'Экзамен', now() - interval '3 days', now() + interval '1 day', 30, 3, 50, $3)
             RETURNING id`,
            [w.course.id, kind, w.adminUserId],
          )
        ).rows[0].id as number;
      const exam = await mk("exam");
      const test_ = await mk("test");
      for (const [s, score, ok] of [[failer, 20, false], [passer, 90, true]] as const) {
        await c.query(
          `INSERT INTO exam_results (exam_id, student_id, attempt_no, deadline_at, finished_at, status,
                                     score_percent, passed)
           VALUES ($1, $2, 1, now(), now(), 'finished', $3, $4)`,
          [exam, s, score, ok],
        );
      }
      expect(await ids(c, "v_academic_debts", w)).toHaveLength(0); // not closed yet

      await c.query("UPDATE exams SET opens_at = now() - interval '3 days', closes_at = now() - interval '1 day' WHERE id = ANY($1)", [[exam, test_]]);
      await c.query("SELECT fn_close_expired_attempts()");
      const rows = await ids(c, "v_academic_debts", w);
      expect(rows.map((r) => [r.student_id, r.reason]).sort()).toEqual(
        [[failer, "exam_failed"], [never, "exam_failed"]].sort(),
      );
    }));

  test("teacher load sums hours", () =>
    tx(async (c, w) => {
      const subj = await c.query(
        `INSERT INTO subjects (name, code, credits, hours) VALUES ('Доп ' || $1::text, 'D-' || $1::text, 3, 36) RETURNING id`,
        [w.course.id],
      );
      await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours) VALUES ($1, $2, $3, $4, 30)`,
        [w.teacher.id, subj.rows[0].id, w.otherGroup.id, w.period.id],
      );
      const { rows } = await c.query(
        "SELECT * FROM v_teacher_load WHERE teacher_id = $1 AND period_id = $2",
        [w.teacher.id, w.period.id],
      );
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].hours_total)).toBe(102);
      expect(Number(rows[0].courses_count)).toBe(2);
      expect(Number(rows[0].groups_count)).toBe(2);
    }));

  test("attendance stats and exam summary aggregate", () =>
    tx(async (c, w) => {
      await attend(c, w, w.students[0].id, ["present", "absent"]);
      const st = await c.query("SELECT * FROM v_attendance_stats WHERE course_id = $1", [w.course.id]);
      expect(st.rows).toHaveLength(1);
      expect(Number(st.rows[0].lessons_count)).toBe(2);
      expect(Number(st.rows[0].attendance_percent)).toBe(50);

      const exam = (
        await c.query(
          `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                              pass_percent, created_by)
           VALUES ($1, 'exam', 'Э', now() - interval '1 day', now() + interval '1 day', 30, 3, 50, $2)
           RETURNING id`,
          [w.course.id, w.adminUserId],
        )
      ).rows[0].id;
      const add = (s: number, n: number, score: number, ok: boolean) =>
        c.query(
          `INSERT INTO exam_results (exam_id, student_id, attempt_no, deadline_at, finished_at, status, score_percent, passed)
           VALUES ($1, $2, $3, now(), now(), 'finished', $4, $5)`,
          [exam, s, n, score, ok],
        );
      await add(w.students[0].id, 1, 20, false);
      await add(w.students[0].id, 2, 80, true);
      await add(w.students[1].id, 1, 40, false);
      await c.query(
        `INSERT INTO exam_results (exam_id, student_id, attempt_no, deadline_at) VALUES ($1, $2, 1, now() + interval '1 hour')`,
        [exam, w.students[2].id],
      );
      const { rows } = await c.query("SELECT * FROM v_exam_results_summary WHERE exam_id = $1", [exam]);
      expect(Number(rows[0].students_count)).toBe(2);
      expect(Number(rows[0].attempts_count)).toBe(3);
      expect(Number(rows[0].avg_score)).toBeCloseTo(46.67, 2);
      expect(Number(rows[0].pass_rate)).toBe(50);
    }));

  test("su_reader can select a view", () =>
    tx(async (c) => {
      await c.query("SET LOCAL ROLE su_reader");
      await c.query("SELECT * FROM v_student_rating LIMIT 1");
      await c.query("SELECT * FROM v_academic_debts LIMIT 1");
    }));
});

describe("indexes", () => {
  test("fio search uses trigram index", () =>
    tx(async (c) => {
      await c.query("SET LOCAL enable_seqscan = off");
      const { rows } = await c.query(
        `EXPLAIN (FORMAT JSON) SELECT id FROM students
          WHERE (last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')) ILIKE '%иван%'`,
      );
      expect(JSON.stringify(rows[0]["QUERY PLAN"])).toContain("students_fio_trgm_idx");
    }));

  test("every foreign key column has a leading index", async () => {
    const { rows } = await ownerPool.query(`
      SELECT c.conrelid::regclass::text AS tbl, c.conname
        FROM pg_constraint c
       WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
         AND NOT EXISTS (
           SELECT 1 FROM pg_index i
            WHERE i.indrelid = c.conrelid AND i.indpred IS NULL
              AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey)`);
    expect(rows).toEqual([]);
  });
});
