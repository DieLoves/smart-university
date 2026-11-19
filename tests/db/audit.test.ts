import { describe, expect, test } from "vitest";
import { appPool, asActor, withTx } from "./client";
import { makeWorld } from "./factory";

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
      const { rows } = await c.query(
        `SELECT db_user, actor_user_id FROM audit_logs
          WHERE table_name = 'users' AND operation = 'INSERT' AND record_id = $1`,
        [w.adminUserId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].db_user).toBe("su_app");
      expect(rows[0].actor_user_id).toBeNull();
    });
  });

  test("fn_current_actor is null without app.user_id", async () => {
    await withTx(appPool, async (c) => {
      const { rows } = await c.query(`SELECT fn_current_actor() AS a`);
      expect(rows[0].a).toBeNull();
      await expect(c.query(`SAVEPOINT s`).then(() => c.query(`SELECT fn_require_actor()`))).rejects.toThrow(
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
    });
  });

  test("new student in group is auto-enrolled", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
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
});
