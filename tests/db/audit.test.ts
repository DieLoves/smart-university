import { describe, expect, test } from "vitest";
import { appPool, asActor, ownerPool, withTx } from "./client";
import { FACTORY_ADMIN_EMAIL, makeWorld } from "./factory";

describe("actor, audit, history, auto-enrollment", () => {
  test("audit row has actor and no password hash", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      await c.query(`UPDATE users SET display_name = 'Новое имя' WHERE id = $1`, [w.teacher.userId]);
      const { rows } = await c.query(
        `SELECT actor_user_id, new_data ? 'password_hash' AS has_hash, old_data ? 'password_hash' AS old_hash
           FROM audit_logs
          WHERE table_name = 'users' AND operation = 'UPDATE' AND record_id = $1`,
        [w.teacher.userId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].actor_user_id).toBe(w.adminUserId);
      expect(rows[0].has_hash).toBe(false);
      expect(rows[0].old_hash).toBe(false);
    });
  });

  test("audit records db_user", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      // The factory writes as its administrator: accounts (users guard) and reference tables,
      // student cards included (admin-only guard, 0010).
      const { rows } = await c.query(
        `SELECT db_user, actor_user_id,
                (SELECT id FROM users WHERE email = $2) AS factory_admin
           FROM audit_logs
          WHERE table_name = 'students' AND operation = 'INSERT' AND record_id = $1`,
        [w.students[0].id, FACTORY_ADMIN_EMAIL],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].db_user).toBe("su_app");
      expect(rows[0].actor_user_id).toBe(rows[0].factory_admin);
    });
  });

  test("fn_current_actor is null without app.user_id", async () => {
    await withTx(appPool, async (c) => {
      const { rows } = await c.query(`SELECT fn_current_actor() AS a`);
      expect(rows[0].a).toBeNull();
      await expect(c.query(`SELECT fn_require_actor()`)).rejects.toThrow(
        /SU_NO_ACTOR/,
      );
    });
  });

  test("fn_current_actor and fn_actor_role follow app.user_id", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const { rows } = await c.query(`SELECT fn_current_actor() AS a, fn_actor_role() AS r`);
      expect(rows[0].a).toBe(w.adminUserId);
      expect(rows[0].r).toBe("admin");
    });
  });

  test("status change writes history", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const s = w.students[0];
      await c.query(`UPDATE students SET status = 'academic_leave' WHERE id = $1`, [s.id]);
      const { rows } = await c.query(
        `SELECT old_status, new_status, changed_by FROM student_status_history WHERE student_id = $1`,
        [s.id],
      );
      expect(rows).toEqual([
        { old_status: "studying", new_status: "academic_leave", changed_by: w.adminUserId },
      ]);
    });
  });

  test("new course auto-enrolls group students", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId); // reference tables are admin-only (0010)
      const sub = await c.query(
        `INSERT INTO subjects (name, code, credits, hours) VALUES ('Доп', 'X-' || $1::text, 3, 36) RETURNING id`,
        [Date.now()],
      );
      const ts = await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 36) RETURNING id`,
        [w.teacher.id, sub.rows[0].id, w.group.id, w.period.id],
      );
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM enrollments WHERE course_id = $1`, [
        ts.rows[0].id,
      ]);
      expect(rows[0].n).toBe(3);
      const st = await c.query(`SELECT DISTINCT status FROM enrollments WHERE course_id = $1`, [ts.rows[0].id]);
      expect(st.rows).toEqual([{ status: "active" }]);
    });
  });

  test("new student in group is auto-enrolled", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId); // reference tables are admin-only (0010)
      const st = await c.query(
        `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
         VALUES ($1, 'Новый', 'Студент', DATE '2005-01-01', '+77030000000', 'new.' || $2::text || '@s.test',
                 'N-' || $2::text, extract(year FROM CURRENT_DATE)::int) RETURNING id`,
        [w.group.id, Date.now()],
      );
      const { rows } = await c.query(
        `SELECT status FROM enrollments WHERE student_id = $1 AND course_id = $2`,
        [st.rows[0].id, w.course.id],
      );
      expect(rows).toEqual([{ status: "active" }]);
    });
  });
  const newStudent = (c: import("pg").PoolClient, groupId: number, extra = "", tag = "") =>
    c.query<{ id: number }>(
      `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year ${extra ? ", " + extra.split("=")[0] : ""})
       VALUES ($1, 'Т', 'Т', DATE '2005-01-01', '+77030000000', 'x.' || $2::text || '@s.test', 'X-' || $2::text,
               extract(year FROM CURRENT_DATE)::int ${extra ? ", " + extra.split("=")[1] : ""}) RETURNING id`,
      [groupId, `${Date.now()}${tag}${Math.random()}`],
    );

  const enrollStatus = async (c: import("pg").PoolClient, studentId: number, courseId: number) =>
    (
      await c.query(`SELECT status FROM enrollments WHERE student_id = $1 AND course_id = $2`, [
        studentId,
        courseId,
      ])
    ).rows.map((r) => r.status);

  // group_id is changed directly here (the auto-enrollment trigger is under test), which only the
  // owner may do: su_app has to go through sp_transfer_student (see privileges.test.ts).
  test("dropped enrollment is re-activated when student returns to the group", async () => {
    await withTx(ownerPool, async (c) => {
      const w = await makeWorld(c);
      const s = w.students[0];
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1`, [s.id]);
      await c.query(`UPDATE students SET group_id = $2 WHERE id = $1`, [s.id, w.otherGroup.id]);
      expect(await enrollStatus(c, s.id, w.course.id)).toEqual(["dropped"]);
      await c.query(`UPDATE students SET group_id = $2 WHERE id = $1`, [s.id, w.group.id]);
      expect(await enrollStatus(c, s.id, w.course.id)).toEqual(["active"]);
    });
  });

  test("same group_id update does not re-activate dropped enrollment", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId); // reference tables are admin-only (0010)
      const s = w.students[0];
      await c.query(`UPDATE enrollments SET status = 'dropped' WHERE student_id = $1`, [s.id]);
      await c.query(`UPDATE students SET group_id = group_id, last_name = 'Другая' WHERE id = $1`, [s.id]);
      expect(await enrollStatus(c, s.id, w.course.id)).toEqual(["dropped"]);
    });
  });

  // Inserts an already archived student directly, which only the owner may do (privileges.test.ts).
  test("archived and non-studying students are not auto-enrolled", async () => {
    await withTx(ownerPool, async (c) => {
      const w = await makeWorld(c);
      const a = await newStudent(c, w.group.id, "archived_at=now()", "a");
      const l = await newStudent(c, w.group.id, "status='academic_leave'", "l");
      expect(await enrollStatus(c, a.rows[0].id, w.course.id)).toEqual([]);
      expect(await enrollStatus(c, l.rows[0].id, w.course.id)).toEqual([]);
      // a new course skips them too
      const sub = await c.query(
        `INSERT INTO subjects (name, code, credits, hours) VALUES ('Доп2', 'Y-' || $1::text, 3, 36) RETURNING id`,
        [Date.now()],
      );
      const ts = await c.query(
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 36) RETURNING id`,
        [w.teacher.id, sub.rows[0].id, w.group.id, w.period.id],
      );
      const { rows } = await c.query(
        `SELECT student_id FROM enrollments WHERE course_id = $1 AND student_id = ANY($2::int[])`,
        [ts.rows[0].id, [a.rows[0].id, l.rows[0].id]],
      );
      expect(rows).toEqual([]);
    });
  });

  test("group change enrolls only into current-period courses of the new group", async () => {
    await withTx(ownerPool, async (c) => {
      const w = await makeWorld(c);
      const mkSubject = async (code: string) =>
        (
          await c.query(
            `INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $1 || $2::text, 3, 36) RETURNING id`,
            [code, Date.now()],
          )
        ).rows[0].id as number;
      const oldPeriod = await c.query(
        `INSERT INTO academic_periods (year_start, term, starts_on, ends_on)
         VALUES (1990, 'fall', DATE '1990-09-01', DATE '1991-01-20') RETURNING id`,
      );
      const mkCourse = async (code: string, periodId: number) =>
        (
          await c.query(
            `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
             VALUES ($1, $2, $3, $4, 36) RETURNING id`,
            [w.teacher.id, await mkSubject(code), w.otherGroup.id, periodId],
          )
        ).rows[0].id as number;
      const current = await mkCourse("CUR", w.period.id);
      const past = await mkCourse("PAST", oldPeriod.rows[0].id);
      const s = w.students[0];
      await c.query(`UPDATE students SET group_id = $2 WHERE id = $1`, [s.id, w.otherGroup.id]);
      expect(await enrollStatus(c, s.id, current)).toEqual(["active"]);
      expect(await enrollStatus(c, s.id, past)).toEqual([]);
    });
  });
});
