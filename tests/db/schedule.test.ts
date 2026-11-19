import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, withTx } from "./client";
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
