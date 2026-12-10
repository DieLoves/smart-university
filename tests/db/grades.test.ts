import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

async function addGrade(
  c: PoolClient,
  w: World,
  opts: { student?: number; value?: number; kind?: string; createdBy?: number; course?: number } = {},
) {
  const { rows } = await c.query(
    `INSERT INTO grades (course_id, student_id, kind, value, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      opts.course ?? w.course.id,
      opts.student ?? w.students[0].id,
      opts.kind ?? "current",
      opts.value ?? 5,
      opts.createdBy ?? w.adminUserId,
    ],
  );
  return rows[0].id as number;
}

let lessonSeq = 0;

// Lessons of one course must not overlap (Task 6), so each gets its own day and a one-hour slot.
// Only an administrator creates lessons (schedule write guard, 0012): the lesson is inserted as
// the world's administrator and the caller's actor is restored afterwards.
async function addLesson(c: PoolClient, w: World) {
  const day = 100 + lessonSeq++;
  const prev = await c.query<{ v: string | null }>("SELECT current_setting('app.user_id', true) AS v");
  await asActor(c, w.adminUserId);
  const { rows } = await c.query(
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
     VALUES ($1, $2, now() + make_interval(days => $3), now() + make_interval(days => $3, hours => 1))
     RETURNING id`,
    [w.course.id, w.classroom.id, day],
  );
  await c.query("SELECT set_config('app.user_id', $1, true)", [prev.rows[0].v ?? ""]);
  return rows[0].id as number;
}

describe("grades, attendance, gpa, notifications", () => {
  test("teacher grades own course", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const id = await addGrade(c, w, { createdBy: w.teacher.userId });
      expect(id).toBeGreaterThan(0);
    });
  });

  test("teacher cannot grade other teacher course", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.otherTeacher.userId);
      await expect(addGrade(c, w, { createdBy: w.otherTeacher.userId })).rejects.toThrow(
        /SU_NOT_COURSE_TEACHER/,
      );
    });
  });

  test("cannot grade non-enrolled student", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2`, [
        w.students[0].id,
        w.course.id,
      ]);
      await asActor(c, w.teacher.userId);
      await expect(addGrade(c, w, { createdBy: w.teacher.userId })).rejects.toThrow(/SU_NOT_ENROLLED/);
    });
  });

  test("student actor cannot grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.students[0].userId);
      await expect(addGrade(c, w, { createdBy: w.students[0].userId })).rejects.toThrow(
        /SU_NOT_COURSE_TEACHER/,
      );
    });
  });

  test("no actor cannot grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await expect(addGrade(c, w)).rejects.toThrow(/SU_NO_ACTOR/);
    });
  });

  test("admin can grade any course", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      expect(await addGrade(c, w)).toBeGreaterThan(0);
    });
  });

  test("attendance follows the same rule", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      const ins = () =>
        c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`, [
          lesson,
          w.students[0].id,
        ]);
      await asActor(c, w.otherTeacher.userId);
      await c.query("SAVEPOINT s");
      await expect(ins()).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
      await c.query("ROLLBACK TO s");
      await asActor(c, w.teacher.userId);
      await ins();
    });
  });

  test("grade update writes history with old/new and changed_by", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const id = await addGrade(c, w, { value: 3, createdBy: w.teacher.userId });
      await c.query(`UPDATE grades SET value = 5, comment = 'пересдал' WHERE id = $1`, [id]);
      const { rows } = await c.query(
        `SELECT operation, old_value, new_value, old_comment, new_comment, changed_by
           FROM grade_history WHERE grade_id = $1 ORDER BY id`,
        [id],
      );
      expect(rows.map((r) => r.operation)).toEqual(["INSERT", "UPDATE"]);
      expect(rows[1]).toMatchObject({
        old_value: 3,
        new_value: 5,
        old_comment: null,
        new_comment: "пересдал",
        changed_by: w.teacher.userId,
      });
    });
  });

  test("grade delete writes history", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const id = await addGrade(c, w, { value: 4 });
      await c.query(`DELETE FROM grades WHERE id = $1`, [id]);
      const { rows } = await c.query(
        `SELECT old_value, new_value FROM grade_history WHERE grade_id = $1 AND operation = 'DELETE'`,
        [id],
      );
      expect(rows).toEqual([{ old_value: 4, new_value: null }]);
    });
  });

  test("gpa of 5,4,3 is 4.00", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      for (const v of [5, 4, 3]) await addGrade(c, w, { value: v });
      const { rows } = await c.query(
        `SELECT fn_student_gpa($1)::text AS gpa, fn_course_avg($1, $2)::text AS avg,
                fn_student_gpa($3) AS none`,
        [w.students[0].id, w.course.id, w.students[1].id],
      );
      expect(rows[0].gpa).toBe("4.00");
      expect(rows[0].avg).toBe("4.00");
      expect(rows[0].none).toBeNull();
    });
  });

  test("attendance: present, late, absent, excused -> 66.67", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      for (const st of ["present", "late", "absent", "excused"]) {
        const lesson = await addLesson(c, w);
        await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, $3)`, [
          lesson,
          w.students[0].id,
          st,
        ]);
      }
      const { rows } = await c.query(
        `SELECT fn_attendance_percent($1)::text AS a, fn_attendance_percent($1, $2)::text AS b,
                fn_attendance_percent($3) AS none`,
        [w.students[0].id, w.course.id, w.students[1].id],
      );
      expect(rows[0].a).toBe("66.67");
      expect(rows[0].b).toBe("66.67");
      expect(rows[0].none).toBeNull();
    });
  });

  test("low gpa creates one notification, second low grade within 24h does not duplicate", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await addGrade(c, w, { value: 2, createdBy: w.teacher.userId });
      await addGrade(c, w, { value: 2, createdBy: w.teacher.userId });
      const { rows } = await c.query(
        `SELECT title, body FROM notifications WHERE recipient_user_id = $1 AND kind = 'low_gpa'`,
        [w.students[0].userId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toMatch(/[а-я]/i);
      // a good student gets nothing
      await addGrade(c, w, { student: w.students[1].id, value: 5, createdBy: w.teacher.userId });
      const none = await c.query(`SELECT 1 FROM notifications WHERE recipient_user_id = $1`, [
        w.students[1].userId,
      ]);
      expect(none.rows).toHaveLength(0);
    });
  });

  test("low gpa notifies again after 24h", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addGrade(c, w, { value: 2 });
      await c.query(`UPDATE notifications SET created_at = now() - interval '25 hours' WHERE kind = 'low_gpa'`);
      await addGrade(c, w, { value: 2 });
      const { rows } = await c.query(
        `SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND kind = 'low_gpa'`,
        [w.students[0].userId],
      );
      expect(rows).toHaveLength(2);
    });
  });

  test("fn_teacher_can_grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const { rows } = await c.query(
        `SELECT fn_teacher_can_grade($1, $3) AS own, fn_teacher_can_grade($2, $3) AS other`,
        [w.teacher.userId, w.otherTeacher.userId, w.course.id],
      );
      expect(rows[0]).toEqual({ own: true, other: false });
    });
  });

  test("update cannot re-home a grade (course, student)", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const id = await addGrade(c, w);
      const sub = await c.query(
        `INSERT INTO subjects (name, code, credits, hours) VALUES ('Другая ' || $1::text, 'X-' || $1::text, 3, 36)
         RETURNING id`,
        [Date.now().toString(36)],
      );
      const { rows } = await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 72) RETURNING id`,
        [w.otherTeacher.id, sub.rows[0].id, w.group.id, w.period.id],
      );
      await asActor(c, w.otherTeacher.userId);
      await c.query("SAVEPOINT s");
      await expect(
        c.query(`UPDATE grades SET course_id = $2 WHERE id = $1`, [id, rows[0].id]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
      await c.query("ROLLBACK TO s");
      await expect(
        c.query(`UPDATE grades SET student_id = $2 WHERE id = $1`, [id, w.students[1].id]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("other teacher cannot update value of this course grade", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const id = await addGrade(c, w, { createdBy: w.teacher.userId });
      await asActor(c, w.otherTeacher.userId);
      await expect(c.query(`UPDATE grades SET value = 2 WHERE id = $1`, [id])).rejects.toThrow(
        /SU_NOT_COURSE_TEACHER/,
      );
    });
  });

  test("exam path rejects an in-progress result", async () => {
    // exam_results is written only by the exam engine (Task 7), so the attempt is planted by the
    // owner; the rest runs as su_app.
    await withTx(ownerPool, async (c) => {
      const w = await makeWorld(c);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.teacher.userId); // exams are authored by the course teacher (Task 7)
      const e = await c.query(
        `INSERT INTO exams (course_id, kind, title, opens_at, closes_at, duration_min, max_attempts,
                            pass_percent, created_by)
         VALUES ($1, 'exam', 'Экзамен', now(), now() + interval '1 day', 30, 1, 50, $2) RETURNING id`,
        [w.course.id, w.teacher.userId],
      );
      await c.query("RESET ROLE");
      const r = await c.query(
        `INSERT INTO exam_results (exam_id, student_id, attempt_no, deadline_at)
         VALUES ($1, $2, 1, now() + interval '1 hour') RETURNING id`,
        [e.rows[0].id, w.students[0].id],
      );
      await c.query("SET LOCAL ROLE su_app");
      await expect(
        c.query(
          `INSERT INTO grades (course_id, student_id, kind, value, exam_result_id, created_by)
           VALUES ($1, $2, 'final', 5, $3, $4)`,
          [w.course.id, w.students[0].id, r.rows[0].id, w.adminUserId],
        ),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("attendance: moving to another lesson is rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const l1 = await addLesson(c, w);
      const l2 = await addLesson(c, w);
      const { rows } = await c.query(
        `INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present') RETURNING id`,
        [l1, w.students[0].id],
      );
      await expect(
        c.query(`UPDATE attendance SET lesson_id = $2 WHERE id = $1`, [rows[0].id, l2]),
      ).rejects.toThrow(/SU_FORBIDDEN/);
    });
  });

  test("attendance: student actor rejected, non-enrolled rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      const ins = () =>
        c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`, [
          lesson,
          w.students[0].id,
        ]);
      await asActor(c, w.students[0].userId);
      await c.query("SAVEPOINT s");
      await expect(ins()).rejects.toThrow(/SU_NOT_COURSE_TEACHER/);
      await c.query("ROLLBACK TO s");
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1`, [w.students[0].id]);
      await asActor(c, w.teacher.userId);
      await expect(ins()).rejects.toThrow(/SU_NOT_ENROLLED/);
    });
  });
});

// ---------------------------------------------------------------- final review fix wave (B)
/** Runs a statement that must fail, inside a savepoint so the transaction goes on. */
async function refused(c: PoolClient, re: RegExp, sql: string, params: unknown[]) {
  await c.query("SAVEPOINT r");
  await expect(c.query(sql, params)).rejects.toThrow(re);
  await c.query("ROLLBACK TO r");
}

const noActor = (c: PoolClient) => c.query("SELECT set_config('app.user_id', '', true)");

describe("deleting grades and attendance (final review I2)", () => {
  test("student actor and no actor cannot delete grades; course teacher and admin can", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const g1 = await addGrade(c, w, { createdBy: w.teacher.userId });
      const g2 = await addGrade(c, w, { createdBy: w.teacher.userId, value: 4 });
      const del = "DELETE FROM grades WHERE id = $1";

      await asActor(c, w.students[0].userId);
      await refused(c, /SU_NOT_COURSE_TEACHER/, del, [g1]);
      await asActor(c, w.otherTeacher.userId);
      await refused(c, /SU_NOT_COURSE_TEACHER/, del, [g1]);
      await noActor(c);
      await refused(c, /SU_NO_ACTOR/, del, [g1]);

      await asActor(c, w.teacher.userId);
      expect((await c.query(del, [g1])).rowCount).toBe(1);
      await asActor(c, w.adminUserId);
      expect((await c.query(del, [g2])).rowCount).toBe(1);
    });
  });

  test("student actor and no actor cannot delete attendance; course teacher and admin can", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO attendance (lesson_id, student_id, status)
         VALUES ($1, $2, 'absent'), ($1, $3, 'absent') RETURNING id`,
        [lesson, w.students[0].id, w.students[1].id],
      );
      const del = "DELETE FROM attendance WHERE id = $1";

      await asActor(c, w.students[0].userId);
      await refused(c, /SU_NOT_COURSE_TEACHER/, del, [rows[0].id]);
      await noActor(c);
      await refused(c, /SU_NO_ACTOR/, del, [rows[0].id]);

      await asActor(c, w.teacher.userId);
      expect((await c.query(del, [rows[0].id])).rowCount).toBe(1);
      await asActor(c, w.adminUserId);
      expect((await c.query(del, [rows[1].id])).rowCount).toBe(1);
    });
  });

  // Since 0012 a lesson with marks is not deleted at all (schedule write guard), so its
  // attendance never disappears through the FK cascade — not for a student, not for an admin.
  test("a lesson with attendance is not deleted, its attendance stays", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'absent')`, [
        lesson,
        w.students[0].id,
      ]);
      await asActor(c, w.students[0].userId);
      await refused(c, /SU_FORBIDDEN/, "DELETE FROM schedule WHERE id = $1", [lesson]);
      await asActor(c, w.adminUserId);
      await refused(c, /SU_FORBIDDEN: у занятия есть отметки/, "DELETE FROM schedule WHERE id = $1", [lesson]);
      const { rows } = await c.query("SELECT 1 FROM attendance WHERE lesson_id = $1", [lesson]);
      expect(rows).toHaveLength(1);
    });
  });
});

describe("teacher permissions need the teacher role (final review X3)", () => {
  test("a teacher demoted to student can no longer grade or mark attendance", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.adminUserId);
      await c.query(`UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'student') WHERE id = $1`, [
        w.teacher.userId,
      ]);
      const { rows } = await c.query(`SELECT fn_teacher_can_grade($1, $2) AS can`, [
        w.teacher.userId,
        w.course.id,
      ]);
      expect(rows[0].can).toBe(false);
      await asActor(c, w.teacher.userId);
      await refused(
        c,
        /SU_NOT_COURSE_TEACHER/,
        `INSERT INTO grades (course_id, student_id, kind, value, created_by) VALUES ($1, $2, 'current', 5, $3)`,
        [w.course.id, w.students[0].id, w.teacher.userId],
      );
      await refused(
        c,
        /SU_NOT_COURSE_TEACHER/,
        `INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`,
        [lesson, w.students[0].id],
      );
    });
  });
});
