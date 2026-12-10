import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// Real su_app login with an actor (0012): lessons are created and deleted by an administrator,
// the course teacher may only change the topic, a lesson with marks is not deleted, attendance is
// audited, repeated writes of the same grade leave no history and send no low-GPA notification.

type Stmt = [sql: string, params: unknown[]];

async function refused(c: PoolClient, match: RegExp | object, [sql, params]: Stmt) {
  await c.query("SAVEPOINT r");
  const p = c.query(sql, params);
  if (match instanceof RegExp) await expect(p).rejects.toThrow(match);
  else await expect(p).rejects.toMatchObject(match);
  await c.query("ROLLBACK TO r");
}

let day = 300;

// Each lesson gets its own day: lessons of one course must not overlap (trg_schedule_conflict).
const insertLesson = (w: World, course = w.course.id): Stmt => {
  const d = day++;
  return [
    `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at, topic)
     VALUES ($1, $2, now() + make_interval(days => $3), now() + make_interval(days => $3, hours => 1),
             'Тема')
     RETURNING id`,
    [course, w.classroom.id, d],
  ];
};

/** Inserts a lesson of the world's course as its administrator and restores no actor. */
async function addLesson(c: PoolClient, w: World): Promise<number> {
  await asActor(c, w.adminUserId);
  const { rows } = await c.query<{ id: number }>(...insertLesson(w));
  return rows[0].id;
}

const count = async (c: PoolClient, sql: string, params: unknown[]) =>
  Number((await c.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, params)).rows[0].n);

describe("schedule write guard (0012)", () => {
  test("admin inserts and deletes a lesson", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const { rows } = await c.query<{ id: number }>(...insertLesson(w));
      expect((await c.query("UPDATE schedule SET classroom_id = $2 WHERE id = $1", [rows[0].id, w.otherClassroom.id])).rowCount).toBe(1);
      expect((await c.query("DELETE FROM schedule WHERE id = $1", [rows[0].id])).rowCount).toBe(1);
    }));

  test("teacher cannot insert a lesson", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, insertLesson(w));
    }));

  test("teacher insert gets the schedule-specific message", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(
        c,
        /SU_FORBIDDEN: расписание \(добавлять и удалять занятия\) меняет только администратор/,
        insertLesson(w),
      );
    }));

  test("su_app without an actor cannot insert a lesson", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await refused(c, /SU_NO_ACTOR/, insertLesson(w));
    }));

  test("teacher of the course updates topic", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      await c.query("UPDATE schedule SET topic = 'Новая тема' WHERE id = $1", [lesson]);
      const { rows } = await c.query("SELECT topic FROM schedule WHERE id = $1", [lesson]);
      expect(rows[0].topic).toBe("Новая тема");
    }));

  test("teacher cannot move own lesson (starts_at)", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN: преподаватель может менять только тему занятия/, [
        `UPDATE schedule SET starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day'
          WHERE id = $1`,
        [lesson],
      ]);
      await refused(c, /SU_FORBIDDEN: преподаватель может менять только тему занятия/, [
        "UPDATE schedule SET classroom_id = $2, topic = 'Тема 2' WHERE id = $1",
        [lesson, w.otherClassroom.id],
      ]);
    }));

  test("teacher moving own lesson into an occupied slot gets SU_FORBIDDEN, not SU_SCHEDULE_*", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      const busy = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      const move: Stmt = [
        `UPDATE schedule l SET starts_at = b.starts_at, ends_at = b.ends_at
           FROM schedule b WHERE l.id = $1 AND b.id = $2`,
        [lesson, busy],
      ];
      await refused(c, /SU_FORBIDDEN: преподаватель может менять только тему занятия/, move);
      // The slot really is occupied: the administrator gets the conflict.
      await asActor(c, w.adminUserId);
      await refused(c, /SU_SCHEDULE_/, move);
    }));

  test("teacher of another course cannot update topic", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      // otherTeacher really teaches a course of their own (another group).
      await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 36)`,
        [w.otherTeacher.id, w.subject.id, w.otherGroup.id, w.period.id],
      );
      await asActor(c, w.otherTeacher.userId);
      await refused(c, /SU_FORBIDDEN/, ["UPDATE schedule SET topic = 'Чужая тема' WHERE id = $1", [lesson]]);
      await asActor(c, w.students[0].userId);
      await refused(c, /SU_FORBIDDEN/, ["UPDATE schedule SET topic = 'Тема студента' WHERE id = $1", [lesson]]);
    }));

  test("teacher cannot delete own lesson", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, ["DELETE FROM schedule WHERE id = $1", [lesson]]);
    }));

  test("lesson with attendance cannot be deleted", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await c.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'absent')`, [
        lesson,
        w.students[0].id,
      ]);
      await refused(c, /SU_FORBIDDEN: у занятия есть отметки посещаемости или оценки — удалить его нельзя, перенесите его/, [
        "DELETE FROM schedule WHERE id = $1",
        [lesson],
      ]);
      expect(await count(c, "attendance WHERE lesson_id = $1", [lesson])).toBe(1);
    }));

  test("lesson with a grade cannot be deleted", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await c.query(
        `INSERT INTO grades (course_id, student_id, lesson_id, kind, value, created_by)
         VALUES ($1, $2, $3, 'current', 4, $4)`,
        [w.course.id, w.students[0].id, lesson, w.adminUserId],
      );
      await refused(c, /SU_FORBIDDEN: у занятия есть отметки/, ["DELETE FROM schedule WHERE id = $1", [lesson]]);
    }));

  test("lesson without marks is deleted", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      expect((await c.query("DELETE FROM schedule WHERE id = $1", [lesson])).rowCount).toBe(1);
    }));
});

describe("attendance audit (0012)", () => {
  test("attendance insert/update/delete writes audit_log rows", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present') RETURNING id`,
        [lesson, w.students[0].id],
      );
      const id = rows[0].id;
      await c.query("UPDATE attendance SET status = 'late' WHERE id = $1", [id]);
      await c.query("DELETE FROM attendance WHERE id = $1", [id]);
      const log = await c.query<{ operation: string; actor_user_id: number; old_status: string | null; new_status: string | null }>(
        `SELECT operation, actor_user_id, old_data ->> 'status' AS old_status, new_data ->> 'status' AS new_status
           FROM audit_logs WHERE table_name = 'attendance' AND record_id = $1 ORDER BY id`,
        [id],
      );
      expect(log.rows).toEqual([
        { operation: "INSERT", actor_user_id: w.teacher.userId, old_status: null, new_status: "present" },
        { operation: "UPDATE", actor_user_id: w.teacher.userId, old_status: "present", new_status: "late" },
        { operation: "DELETE", actor_user_id: w.teacher.userId, old_status: "late", new_status: null },
      ]);
    }));
});

describe("quieter grade triggers (0012)", () => {
  async function addGrade(c: PoolClient, w: World, value: number) {
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO grades (course_id, student_id, kind, value, comment, created_by)
       VALUES ($1, $2, 'current', $3, 'было', $4) RETURNING id`,
      [w.course.id, w.students[0].id, value, w.teacher.userId],
    );
    return rows[0].id;
  }
  const lowGpa = (c: PoolClient, w: World) =>
    count(c, "notifications WHERE recipient_user_id = $1 AND kind = 'low_gpa'", [w.students[0].userId]);

  test("comment-only update sends no low_gpa notification", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const id = await addGrade(c, w, 3);
      expect(await lowGpa(c, w)).toBe(0);
      await c.query("UPDATE grades SET value = 2 WHERE id = $1", [id]);
      expect(await lowGpa(c, w)).toBe(1);
      // Past the 24-hour window: only a changed value may notify again.
      await asActor(c, w.adminUserId);
      await c.query(
        "UPDATE notifications SET created_at = now() - interval '25 hours' WHERE recipient_user_id = $1",
        [w.students[0].userId],
      );
      await asActor(c, w.teacher.userId);
      await c.query("UPDATE grades SET comment = 'стало' WHERE id = $1", [id]);
      await c.query("UPDATE grades SET value = 2 WHERE id = $1", [id]);
      expect(await lowGpa(c, w)).toBe(1);
      await c.query("UPDATE grades SET value = 3 WHERE id = $1", [id]);
      await c.query("UPDATE grades SET value = 2 WHERE id = $1", [id]);
      expect(await lowGpa(c, w)).toBe(2);
    }));

  test("same-value update writes no grade_history row", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      const id = await addGrade(c, w, 4);
      const history = () => count(c, "grade_history WHERE grade_id = $1", [id]);
      expect(await history()).toBe(1);
      await c.query("UPDATE grades SET value = 4, comment = 'было' WHERE id = $1", [id]);
      expect(await history()).toBe(1);
      await c.query("UPDATE grades SET comment = 'стало' WHERE id = $1", [id]);
      expect(await history()).toBe(2);
      await c.query("UPDATE grades SET value = 5 WHERE id = $1", [id]);
      expect(await history()).toBe(3);
    }));

  test("second current grade for the same lesson and student violates grades_lesson_current_unique", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const lesson = await addLesson(c, w);
      await asActor(c, w.teacher.userId);
      const insert = (student: number, kind: string): Stmt => [
        `INSERT INTO grades (course_id, student_id, lesson_id, kind, value, created_by)
         VALUES ($1, $2, $3, $4, 5, $5)`,
        [w.course.id, student, lesson, kind, w.teacher.userId],
      ];
      await c.query(...insert(w.students[0].id, "current"));
      await refused(c, { constraint: "grades_lesson_current_unique" }, insert(w.students[0].id, "current"));
      // Another student of the same lesson and a control grade on the lesson are fine.
      await c.query(...insert(w.students[1].id, "current"));
      await c.query(...insert(w.students[0].id, "control"));
    }));
});
