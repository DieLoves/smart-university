import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { asActor, ownerPool, withTx } from "./client";
import { makeWorld, type World } from "./factory";

// Owner connection builds the world; the admin procedures run under SET LOCAL ROLE su_app
// with app.user_id set (the same path the web application uses).
function appTx(fn: (c: PoolClient, w: World) => Promise<void>) {
  return withTx(ownerPool, async (c) => {
    const w = await makeWorld(c);
    await c.query("SET LOCAL ROLE su_app");
    await fn(c, w);
  });
}

const call = (c: PoolClient, sql: string, params: unknown[] = []) => c.query(sql, params);

async function enrollmentStatuses(c: PoolClient, studentId: number) {
  const { rows } = await c.query<{ course_id: number; status: string }>(
    "SELECT course_id, status FROM enrollments WHERE student_id = $1 ORDER BY course_id",
    [studentId],
  );
  return rows;
}

/** A course of otherGroup in the current period (owner-only insert; triggers auto-enroll). */
async function otherGroupCourse(c: PoolClient, w: World) {
  await c.query("RESET ROLE");
  const { rows } = await c.query<{ id: number }>(
    `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
     VALUES ($1, $2, $3, $4, 72) RETURNING id`,
    [w.teacher.id, w.subject.id, w.otherGroup.id, w.period.id],
  );
  await c.query("SET LOCAL ROLE su_app");
  return rows[0].id;
}

describe("sp_archive_student / sp_restore_student", () => {
  test("archive hides enrollments, restore brings back", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      const st = await c.query("SELECT archived_at FROM students WHERE id = $1", [s]);
      expect(st.rows[0].archived_at).not.toBeNull();
      expect((await enrollmentStatuses(c, s)).map((e) => e.status)).toEqual(["archived"]);

      await call(c, "CALL sp_restore_student($1)", [s]);
      const st2 = await c.query("SELECT archived_at FROM students WHERE id = $1", [s]);
      expect(st2.rows[0].archived_at).toBeNull();
      expect((await enrollmentStatuses(c, s)).map((e) => e.status)).toEqual(["active"]);
    }));

  test("archiving an archived student and restoring a non-archived one raise SU_ errors", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await c.query("SAVEPOINT a");
      await expect(call(c, "CALL sp_restore_student($1)", [s])).rejects.toThrow(
        /SU_NOT_ARCHIVED: студент не в архиве/,
      );
      await c.query("ROLLBACK TO SAVEPOINT a");
      await call(c, "CALL sp_archive_student($1)", [s]);
      await c.query("SAVEPOINT b");
      await expect(call(c, "CALL sp_archive_student($1)", [s])).rejects.toThrow(
        /SU_ALREADY_ARCHIVED: студент уже в архиве/,
      );
      await c.query("ROLLBACK TO SAVEPOINT b");
      // the refused calls changed nothing
      expect((await enrollmentStatuses(c, s)).map((e) => e.status)).toEqual(["archived"]);
    }));

  test("restore re-activates only archived rows, a dropped one stays dropped", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await c.query("RESET ROLE");
      const extra = await c.query<{ id: number }>(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 72) RETURNING id`,
        [w.teacher.id, w.subject.id, w.group.id, (
          await c.query(
            `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
             VALUES (1999, 'fall', DATE '1999-09-01', DATE '1999-12-31') RETURNING id`,
          )
        ).rows[0].id, ],
      );
      await c.query("UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2", [s, extra.rows[0].id]);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.adminUserId);

      await call(c, "CALL sp_archive_student($1)", [s]);
      const mid = Object.fromEntries((await enrollmentStatuses(c, s)).map((e) => [e.course_id, e.status]));
      expect(mid[w.course.id]).toBe("archived");
      expect(mid[extra.rows[0].id]).toBe("dropped");
      await call(c, "CALL sp_restore_student($1)", [s]);
      const after = Object.fromEntries((await enrollmentStatuses(c, s)).map((e) => [e.course_id, e.status]));
      expect(after[w.course.id]).toBe("active");
      expect(after[extra.rows[0].id]).toBe("dropped");
    }));

  test("archived student is skipped by auto-enroll of a new course", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      await c.query("RESET ROLE");
      const sub = await c.query<{ id: number }>(
        `INSERT INTO subjects (name, code, credits, hours) VALUES ('Новая', 'NEW-' || $1::text, 3, 36) RETURNING id`,
        [Date.now()],
      );
      const course = await c.query<{ id: number }>(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 36) RETURNING id`,
        [w.teacher.id, sub.rows[0].id, w.group.id, w.period.id],
      );
      const { rows } = await c.query(
        "SELECT student_id FROM enrollments WHERE course_id = $1",
        [course.rows[0].id],
      );
      const ids = rows.map((r) => r.student_id);
      expect(ids).not.toContain(s);
      expect(ids).toContain(w.students[1].id);
    }));

  test("teacher actor cannot archive, restore or transfer", () =>
    appTx(async (c, w) => {
      await asActor(c, w.teacher.userId);
      const s = w.students[0].id;
      await expect(call(c, "SAVEPOINT a")).resolves.toBeDefined();
      for (const [sql, p] of [
        ["CALL sp_archive_student($1)", [s]],
        ["CALL sp_restore_student($1)", [s]],
        ["CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]],
      ] as const) {
        await expect(call(c, sql, [...p])).rejects.toThrow(/SU_FORBIDDEN/);
        await c.query("ROLLBACK TO SAVEPOINT a");
      }
    }));

  test("no actor raises SU_NO_ACTOR", () =>
    appTx(async (c, w) => {
      await expect(call(c, "CALL sp_archive_student($1)", [w.students[0].id])).rejects.toThrow(/SU_NO_ACTOR/);
    }));

  test("unknown student and group raise SU_FORBIDDEN", () =>
    appTx(async (c, w) => {
      await asActor(c, w.adminUserId);
      await call(c, "SAVEPOINT a");
      await expect(call(c, "CALL sp_archive_student(-1)")).rejects.toThrow(/SU_FORBIDDEN/);
      await c.query("ROLLBACK TO SAVEPOINT a");
      await expect(call(c, "CALL sp_transfer_student($1, -1)", [w.students[0].id])).rejects.toThrow(/SU_FORBIDDEN/);
    }));
});

describe("sp_transfer_student", () => {
  test("transfer moves student and enrolls into new group courses", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const newCourse = await otherGroupCourse(c, w);
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]);
      const st = await c.query("SELECT group_id FROM students WHERE id = $1", [s]);
      expect(st.rows[0].group_id).toBe(w.otherGroup.id);
      const e = Object.fromEntries((await enrollmentStatuses(c, s)).map((r) => [r.course_id, r.status]));
      expect(e[w.course.id]).toBe("dropped");
      expect(e[newCourse]).toBe("active");
    }));

  test("transfer drops old enrollments → grade rejected", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await otherGroupCourse(c, w);
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]);
      await call(c, "SAVEPOINT g");
      await expect(
        call(c, "INSERT INTO grades (student_id, course_id, kind, value) VALUES ($1, $2, 'regular', 5)", [s, w.course.id]),
      ).rejects.toThrow(/SU_NOT_ENROLLED/);
    }));

  test("transfer into same group raises SU_SAME_GROUP and changes nothing", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      const before = await enrollmentStatuses(c, s);
      await call(c, "SAVEPOINT a");
      await expect(call(c, "CALL sp_transfer_student($1, $2)", [s, w.group.id])).rejects.toThrow(/SU_SAME_GROUP/);
      await c.query("ROLLBACK TO SAVEPOINT a");
      expect(await enrollmentStatuses(c, s)).toEqual(before);
      const st = await c.query("SELECT group_id FROM students WHERE id = $1", [s]);
      expect(st.rows[0].group_id).toBe(w.group.id);
    }));

  test("archived student cannot be transferred", () =>
    appTx(async (c, w) => {
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [w.students[0].id]);
      await call(c, "SAVEPOINT a");
      await expect(
        call(c, "CALL sp_transfer_student($1, $2)", [w.students[0].id, w.otherGroup.id]),
      ).rejects.toThrow(/SU_FORBIDDEN.*восстановите/);
    }));

  test("rollback after transfer leaves student in old group", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await otherGroupCourse(c, w);
      await asActor(c, w.adminUserId);
      const before = await enrollmentStatuses(c, s);
      // Nested transaction control: the caller decides, the procedure never commits.
      await call(c, "SAVEPOINT tx");
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]);
      const mid = await c.query("SELECT group_id FROM students WHERE id = $1", [s]);
      expect(mid.rows[0].group_id).toBe(w.otherGroup.id);
      expect(await enrollmentStatuses(c, s)).not.toEqual(before);
      await call(c, "ROLLBACK TO SAVEPOINT tx");
      const after = await c.query("SELECT group_id FROM students WHERE id = $1", [s]);
      expect(after.rows[0].group_id).toBe(w.group.id);
      expect(await enrollmentStatuses(c, s)).toEqual(before);
    }));
});

// ---------------------------------------------------------------- final review fix wave (A)
/** A course of `groupId` in a period of its own (owner-only insert; triggers auto-enroll). */
async function courseIn(c: PoolClient, w: World, groupId: number, period: "past" | "current" | "future") {
  await c.query("RESET ROLE");
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const sub = await c.query<{ id: number }>(
    `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $1, 3, 36) RETURNING id`,
    [`FW-${period}-${tag}`],
  );
  let periodId = w.period.id;
  if (period !== "current") {
    const year = period === "past" ? 1995 : 2090;
    const p = await c.query<{ id: number }>(
      `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
       VALUES ($1, 'fall', make_date($1, 9, 1), make_date($1, 12, 31))
       ON CONFLICT (year_start, term) DO UPDATE SET ends_on = EXCLUDED.ends_on
       RETURNING id`,
      [year],
    );
    periodId = p.rows[0].id;
  }
  const { rows } = await c.query<{ id: number }>(
    `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
     VALUES ($1, $2, $3, $4, 36) RETURNING id`,
    [w.teacher.id, sub.rows[0].id, groupId, periodId],
  );
  await c.query("SET LOCAL ROLE su_app");
  return rows[0].id;
}

async function statusOf(c: PoolClient, studentId: number, courseId: number) {
  const { rows } = await c.query<{ status: string }>(
    "SELECT status FROM enrollments WHERE student_id = $1 AND course_id = $2",
    [studentId, courseId],
  );
  return rows[0]?.status ?? null;
}

describe("enrollment follows restore, transfer and status (final review A)", () => {
  test("a course created while the student was archived is enrolled after restore", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      const current = await courseIn(c, w, w.group.id, "current");
      const future = await courseIn(c, w, w.group.id, "future");
      const past = await courseIn(c, w, w.group.id, "past");
      expect(await statusOf(c, s, current)).toBeNull();
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_restore_student($1)", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("active");
      expect(await statusOf(c, s, current)).toBe("active");
      expect(await statusOf(c, s, future)).toBe("active");
      // A past period is history: restore does not enrol into it.
      expect(await statusOf(c, s, past)).toBeNull();
    }));

  test("restore leaves a past-period enrollment as it was", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const past = await courseIn(c, w, w.group.id, "past");
      await c.query("RESET ROLE");
      await c.query("UPDATE enrollments SET status = 'dropped' WHERE student_id = $1 AND course_id = $2", [s, past]);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      await call(c, "CALL sp_restore_student($1)", [s]);
      expect(await statusOf(c, s, past)).toBe("dropped");
    }));

  test("transfer drops current and future courses of the old group, keeps past ones", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const future = await courseIn(c, w, w.group.id, "future");
      const past = await courseIn(c, w, w.group.id, "past");
      const newFuture = await courseIn(c, w, w.otherGroup.id, "future");
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]);
      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
      expect(await statusOf(c, s, future)).toBe("dropped");
      expect(await statusOf(c, s, past)).toBe("active");
      expect(await statusOf(c, s, newFuture)).toBe("active");
    }));

  test("transfer back re-activates the dropped courses of the group", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await otherGroupCourse(c, w);
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.otherGroup.id]);
      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
      await call(c, "CALL sp_transfer_student($1, $2)", [s, w.group.id]);
      expect(await statusOf(c, s, w.course.id)).toBe("active");
    }));

  test("grading an archived student is rejected", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      await asActor(c, w.teacher.userId);
      await expect(
        call(c, "INSERT INTO grades (student_id, course_id, kind, value, created_by) VALUES ($1, $2, 'current', 5, $3)", [
          s,
          w.course.id,
          w.teacher.userId,
        ]),
      ).rejects.toThrow(/SU_NOT_ENROLLED/);
    }));

  test("academic_leave → studying enrols into the group's current courses", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await asActor(c, w.adminUserId);
      await call(c, "UPDATE students SET status = 'academic_leave' WHERE id = $1", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
      const during = await courseIn(c, w, w.group.id, "current");
      expect(await statusOf(c, s, during)).toBeNull();
      await asActor(c, w.adminUserId);
      await call(c, "UPDATE students SET status = 'studying' WHERE id = $1", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("active");
      expect(await statusOf(c, s, during)).toBe("active");
    }));

  test("studying → expelled drops current and future enrollments, past ones stay", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const future = await courseIn(c, w, w.group.id, "future");
      const past = await courseIn(c, w, w.group.id, "past");
      await asActor(c, w.adminUserId);
      await call(c, "UPDATE students SET status = 'expelled' WHERE id = $1", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
      expect(await statusOf(c, s, future)).toBe("dropped");
      expect(await statusOf(c, s, past)).toBe("active");
      // the other students of the group are untouched
      expect(await statusOf(c, w.students[1].id, w.course.id)).toBe("active");
    }));

  test("a status update that keeps 'studying' changes no enrollment", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      await c.query("RESET ROLE");
      await c.query("UPDATE enrollments SET status = 'dropped' WHERE student_id = $1", [s]);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.adminUserId);
      await call(c, "UPDATE students SET status = 'studying' WHERE id = $1", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
    }));
});

// ---------------------------------------------------------------- wave 2 (0010)
describe("restore follows the student status (0010)", () => {
  test("restore of a student expelled while archived drops current enrollments", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const future = await courseIn(c, w, w.group.id, "future");
      const past = await courseIn(c, w, w.group.id, "past");
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("archived");
      expect(await statusOf(c, s, past)).toBe("archived");

      await c.query("RESET ROLE");
      await c.query("UPDATE students SET status = 'expelled' WHERE id = $1", [s]);
      await c.query("SET LOCAL ROLE su_app");
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_restore_student($1)", [s]);

      expect(await statusOf(c, s, w.course.id)).toBe("dropped");
      expect(await statusOf(c, s, future)).toBe("dropped");
      // An ended period is history: the row goes back to what it was before the archive.
      expect(await statusOf(c, s, past)).toBe("active");
    }));

  test("restore of a studying student re-activates archived rows", () =>
    appTx(async (c, w) => {
      const s = w.students[0].id;
      const future = await courseIn(c, w, w.group.id, "future");
      const past = await courseIn(c, w, w.group.id, "past");
      await asActor(c, w.adminUserId);
      await call(c, "CALL sp_archive_student($1)", [s]);
      await call(c, "CALL sp_restore_student($1)", [s]);
      expect(await statusOf(c, s, w.course.id)).toBe("active");
      expect(await statusOf(c, s, future)).toBe("active");
      expect(await statusOf(c, s, past)).toBe("active");
    }));
});
