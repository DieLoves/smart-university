import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

async function makeCourse(
  c: PoolClient,
  w: World,
  opts: { teacherId?: number; groupId?: number; subjectId?: number } = {},
) {
  const { rows } = await c.query(
    `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
     VALUES ($1, $2, $3, $4, 72) RETURNING id`,
    [
      opts.teacherId ?? w.teacher.id,
      opts.subjectId ?? w.subject.id,
      opts.groupId ?? w.group.id,
      w.period.id,
    ],
  );
  return rows[0].id as number;
}

async function otherSubject(c: PoolClient) {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await c.query(
    `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $2, 3, 48) RETURNING id`,
    [`Другая дисциплина ${tag}`, `OS-${tag}`],
  );
  return rows[0].id as number;
}

async function addLesson(c: PoolClient, course: number, room: number, from: string, to: string) {
  const { rows } = await c.query(
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
     VALUES ($1, $2, $3::timestamptz, $4::timestamptz) RETURNING id`,
    [course, room, from, to],
  );
  return rows[0].id as number;
}

const T1 = "2031-03-10T10:00:00+05:00";
const T2 = "2031-03-10T11:20:00+05:00";
const T1b = "2031-03-10T10:30:00+05:00";
const T2b = "2031-03-10T11:50:00+05:00";

describe("schedule conflicts", () => {
  test("teacher double-booked rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T2);
      const course2 = await makeCourse(c, w, { groupId: w.otherGroup.id, subjectId: await otherSubject(c) });
      await expect(addLesson(c, course2, w.otherClassroom.id, T1b, T2b)).rejects.toThrow(
        /SU_SCHEDULE_TEACHER_BUSY/,
      );
    });
  });

  test("classroom double-booked rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T2);
      const course2 = await makeCourse(c, w, {
        teacherId: w.otherTeacher.id,
        groupId: w.otherGroup.id,
      });
      await expect(addLesson(c, course2, w.classroom.id, T1b, T2b)).rejects.toThrow(
        /SU_SCHEDULE_ROOM_BUSY/,
      );
    });
  });

  test("group double-booked rejected", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T2);
      const course2 = await makeCourse(c, w, {
        teacherId: w.otherTeacher.id,
        subjectId: await otherSubject(c),
      });
      await expect(addLesson(c, course2, w.otherClassroom.id, T1b, T2b)).rejects.toThrow(
        /SU_SCHEDULE_GROUP_BUSY/,
      );
    });
  });

  test("message names the conflicting subject and time", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T2);
      const course2 = await makeCourse(c, w, {
        teacherId: w.otherTeacher.id,
        groupId: w.otherGroup.id,
      });
      const { rows } = await c.query(`SELECT name FROM subjects WHERE id = $1`, [w.subject.id]);
      await expect(addLesson(c, course2, w.classroom.id, T1b, T2b)).rejects.toThrow(
        new RegExp(`${rows[0].name}.*10\\.03\\.2031 10:00–11:20`),
      );
    });
  });

  test("back-to-back lessons allowed", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T1b);
      const id = await addLesson(c, w.course.id, w.classroom.id, T1b, T2b);
      expect(id).toBeGreaterThan(0);
    });
  });

  test("moving lesson does not conflict with itself", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const id = await addLesson(c, w.course.id, w.classroom.id, T1, T2);
      const r = await c.query(
        `UPDATE schedule SET starts_at = starts_at + interval '15 minutes',
                             ends_at = ends_at + interval '15 minutes' WHERE id = $1`,
        [id],
      );
      expect(r.rowCount).toBe(1);
    });
  });

  test("fn_schedule_conflicts returns empty on clean data", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await addLesson(c, w.course.id, w.classroom.id, T1, T1b);
      await addLesson(c, w.course.id, w.classroom.id, T1b, T2b);
      const { rows } = await c.query(
        `SELECT * FROM fn_schedule_conflicts($1::timestamptz, $2::timestamptz)`,
        ["2031-03-10T00:00:00+05:00", "2031-03-11T00:00:00+05:00"],
      );
      expect(rows).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------- final review fix wave (B)
async function refused(c: PoolClient, re: RegExp, sql: string, params: unknown[]) {
  await c.query("SAVEPOINT r");
  await expect(c.query(sql, params)).rejects.toThrow(re);
  await c.query("ROLLBACK TO r");
}

/** Lesson of w.course and, at the same time, a lesson of another teacher × group × room. */
async function parallelLessons(c: PoolClient, w: World) {
  const mine = await addLesson(c, w.course.id, w.classroom.id, T1, T2);
  const course2 = await makeCourse(c, w, { teacherId: w.otherTeacher.id, groupId: w.otherGroup.id });
  const theirs = await addLesson(c, course2, w.otherClassroom.id, T1b, T2b);
  return { mine, course2, theirs };
}

const range = ["2031-03-10T00:00:00+05:00", "2031-03-11T00:00:00+05:00"];

describe("course assignment changes (final review I3, X6)", () => {
  test("group, subject and period of a course cannot change", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const sql = (col: string) => `UPDATE teacher_subjects SET ${col} = $2 WHERE id = $1`;
      await refused(c, /SU_FORBIDDEN/, sql("group_id"), [w.course.id, w.otherGroup.id]);
      await refused(c, /SU_FORBIDDEN/, sql("subject_id"), [w.course.id, await otherSubject(c)]);
      const p = await c.query<{ id: number }>(
        `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
         VALUES (2091, 'spring', DATE '2092-02-01', DATE '2092-06-30') RETURNING id`,
      );
      await refused(c, /SU_FORBIDDEN/, sql("period_id"), [w.course.id, p.rows[0].id]);
      // hours and a same-value SET are fine
      await c.query("UPDATE teacher_subjects SET hours = 36, group_id = group_id WHERE id = $1", [w.course.id]);
    });
  });

  test("reassigning a course to a busy teacher is rejected, to a free one allowed", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const { course2 } = await parallelLessons(c, w);
      await refused(c, /SU_SCHEDULE_TEACHER_BUSY: преподаватель занят/, "UPDATE teacher_subjects SET teacher_id = $2 WHERE id = $1", [
        course2,
        w.teacher.id,
      ]);
      // otherTeacher teaches course2 at that time and nothing else: taking over w.course clashes too
      await refused(c, /SU_SCHEDULE_TEACHER_BUSY/, "UPDATE teacher_subjects SET teacher_id = $2 WHERE id = $1", [
        w.course.id,
        w.otherTeacher.id,
      ]);
      await c.query("UPDATE schedule SET starts_at = $2, ends_at = $3 WHERE course_id = $1", [
        course2,
        "2031-03-10T12:00:00+05:00",
        "2031-03-10T13:20:00+05:00",
      ]);
      const r = await c.query("UPDATE teacher_subjects SET teacher_id = $2 WHERE id = $1", [course2, w.teacher.id]);
      expect(r.rowCount).toBe(1);
    });
  });

  test("fn_schedule_conflicts reports a double booking made behind the trigger (owner)", async () => {
    await withTx(ownerPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const { mine, course2, theirs } = await parallelLessons(c, w);
      // The owner is not checked by trg_course_assignment (maintenance), so it can create the clash.
      await c.query("UPDATE teacher_subjects SET teacher_id = $2 WHERE id = $1", [course2, w.teacher.id]);
      const { rows } = await c.query(
        `SELECT * FROM fn_schedule_conflicts($1::timestamptz, $2::timestamptz)
          WHERE lesson_id = ANY($3) OR other_lesson_id = ANY($3)`,
        [...range, [mine, theirs]],
      );
      expect(rows).toEqual([
        { lesson_id: Math.min(mine, theirs), other_lesson_id: Math.max(mine, theirs), kind: "teacher" },
      ]);
    });
  });

  test("a lesson with attendance or lesson grades cannot move to another course", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const course2 = await makeCourse(c, w, { teacherId: w.otherTeacher.id, groupId: w.otherGroup.id });
      const day = (d: number) => [`2031-03-${d}T10:00:00+05:00`, `2031-03-${d}T11:20:00+05:00`] as const;
      const attended = await addLesson(c, w.course.id, w.classroom.id, ...day(11));
      const graded = await addLesson(c, w.course.id, w.classroom.id, ...day(12));
      const free = await addLesson(c, w.course.id, w.classroom.id, ...day(13));
      const move = "UPDATE schedule SET course_id = $2 WHERE id = $1";

      await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`, [
        attended,
        w.students[0].id,
      ]);
      await c.query(
        `INSERT INTO grades (course_id, student_id, lesson_id, kind, value, created_by)
         VALUES ($1, $2, $3, 'current', 5, $4)`,
        [w.course.id, w.students[0].id, graded, w.adminUserId],
      );
      await refused(c, /SU_FORBIDDEN/, move, [attended, course2]);
      await refused(c, /SU_FORBIDDEN/, move, [graded, course2]);
      expect((await c.query(move, [free, course2])).rowCount).toBe(1);
      // other columns of a lesson with journal entries still change
      await c.query("UPDATE schedule SET classroom_id = $2 WHERE id = $1", [attended, w.otherClassroom.id]);
    });
  });
});
