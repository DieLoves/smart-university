import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, withTx } from "./client";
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

async function addLesson(c: PoolClient, w: World) {
  const { rows } = await c.query(
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
     VALUES ($1, $2, now() + (random() * 1000 || ' days')::interval, now() + interval '3000 days')
     RETURNING id`,
    [w.course.id, w.classroom.id],
  );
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
});
