import type { PoolClient } from "pg";
import { afterAll, describe, expect, test } from "vitest";
import { appPool, asActor, loginPool, ownerPool, withTx } from "./client";
import { makeWorld } from "./factory";

// Real su_app login: reference tables (faculties … students) are written only by an
// administrator (admin-only guard, 0010). The owner (seed, sp_* SECURITY DEFINER) is not checked.

type Stmt = [sql: string, params: unknown[]];

const run = (c: PoolClient, [sql, params]: Stmt) => c.query(sql, params);

async function refused(c: PoolClient, match: RegExp | object, stmt: Stmt) {
  await c.query("SAVEPOINT r");
  const p = run(c, stmt);
  if (match instanceof RegExp) await expect(p).rejects.toThrow(match);
  else await expect(p).rejects.toMatchObject(match);
  await c.query("ROLLBACK TO r");
}

const noActor = (c: PoolClient) => c.query("SELECT set_config('app.user_id', '', true)");

let seq = 0;
const tag = () => `${Date.now().toString(36)}g${seq++}`;

const insertFaculty = (): Stmt => {
  const t = tag();
  return ["INSERT INTO faculties (name, code) VALUES ($1, $2) RETURNING id", [`Факультет ${t}`, `GF-${t}`]];
};

const adminPool = loginPool("su_admin", "SU_ADMIN_PASSWORD");
afterAll(() => adminPool.end());

describe("admin-only guard on reference tables (0010)", () => {
  test("teacher actor cannot insert faculty", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, insertFaculty());
    }));

  test("student actor cannot update group name", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.students[0].userId);
      await refused(c, /SU_FORBIDDEN/, ["UPDATE groups SET name = name || '-x' WHERE id = $1", [w.group.id]]);
    }));

  test("teacher actor cannot delete classroom", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, ["DELETE FROM classrooms WHERE id = $1", [w.otherClassroom.id]]);
    }));

  test("teacher actor cannot insert teacher_subjects", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, [
        `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id, period_id, hours)
         VALUES ($1, $2, $3, $4, 36)`,
        [w.teacher.id, w.subject.id, w.otherGroup.id, w.period.id],
      ]);
    }));

  test("admin actor can insert, update and delete a faculty", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const id = (await run(c, insertFaculty())).rows[0].id as number;
      expect((await c.query("UPDATE faculties SET name = name || ' (изм.)' WHERE id = $1", [id])).rowCount).toBe(1);
      expect((await c.query("DELETE FROM faculties WHERE id = $1", [id])).rowCount).toBe(1);
    }));

  test("actor-less su_app write to subjects", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await noActor(c);
      const t = tag();
      await refused(c, /SU_FORBIDDEN/, [
        "INSERT INTO subjects (name, code, credits, hours) VALUES ($1, $1, 3, 36)",
        [`GS-${t}`],
      ]);
      await refused(c, /SU_FORBIDDEN/, ["UPDATE subjects SET hours = 40 WHERE id = $1", [w.subject.id]]);
    }));

  test("owner writes without actor", () =>
    withTx(ownerPool, async (c) => {
      await noActor(c);
      const id = (await run(c, insertFaculty())).rows[0].id as number;
      await c.query("UPDATE faculties SET name = name || ' (изм.)' WHERE id = $1", [id]);
      await c.query("DELETE FROM faculties WHERE id = $1", [id]);
    }));

  test("su_admin login writes without an actor", () =>
    withTx(adminPool, async (c) => {
      const id = (await run(c, insertFaculty())).rows[0].id as number;
      await c.query("DELETE FROM faculties WHERE id = $1", [id]);
    }));

  test("control_form outside the list rejected", () =>
    withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.adminUserId);
      const sp = await c.query<{ specialty_id: number }>("SELECT specialty_id FROM groups WHERE id = $1", [w.group.id]);
      const cur = await c.query<{ id: number }>(
        "INSERT INTO curricula (specialty_id, semester_no) VALUES ($1, 1) RETURNING id",
        [sp.rows[0].specialty_id],
      );
      const cs = (form: string): Stmt => [
        `INSERT INTO curriculum_subjects (curriculum_id, subject_id, hours, credits, control_form)
         VALUES ($1, $2, 72, 5, $3)`,
        [cur.rows[0].id, w.subject.id, form],
      ];
      await refused(c, { constraint: "curriculum_subjects_control_form_check" }, cs("курсовая"));
      for (const form of ["экзамен", "зачёт", "дифференцированный зачёт"]) {
        await c.query("SAVEPOINT f");
        await run(c, cs(form));
        await c.query("ROLLBACK TO f");
      }
    }));
});
