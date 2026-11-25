import type { PoolClient } from "pg";
import { describe, expect, test } from "vitest";
import { appPool, asActor, ownerPool, withTx } from "./client";
import { makeWorld } from "./factory";

// Real su_app login: role and status of an account change only by an administrator (users guard,
// final review I1); self-registration stays possible without an actor.

type Stmt = [sql: string, params: unknown[]];

const run = (c: PoolClient, [sql, params]: Stmt) => c.query(sql, params);

async function refused(c: PoolClient, re: RegExp, stmt: Stmt) {
  await c.query("SAVEPOINT r");
  await expect(run(c, stmt)).rejects.toThrow(re);
  await c.query("ROLLBACK TO r");
}

const noActor = (c: PoolClient) => c.query("SELECT set_config('app.user_id', '', true)");

let seq = 0;
const newEmail = () => `guard-${Date.now().toString(36)}-${seq++}@users.test`;

const insertUser = (role: string, status: string): Stmt => [
  `INSERT INTO users (email, password_hash, role_id, status, display_name)
   VALUES ($1, 'x', (SELECT id FROM roles WHERE code = $2), $3, 'Новый') RETURNING id`,
  [newEmail(), role, status],
];

describe("users: role and status (final review I1)", () => {
  test("only an administrator changes status or role", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const target = w.students[0].userId;
      const block: Stmt = ["UPDATE users SET status = 'blocked' WHERE id = $1", [target]];
      const promote: Stmt = [
        "UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'admin') WHERE id = $1",
        [target],
      ];

      await noActor(c);
      await refused(c, /SU_FORBIDDEN/, block);
      await refused(c, /SU_FORBIDDEN/, promote);
      for (const who of [target, w.teacher.userId]) {
        await asActor(c, who);
        await refused(c, /SU_FORBIDDEN/, block);
        await refused(c, /SU_FORBIDDEN/, promote);
      }

      await asActor(c, w.adminUserId);
      expect((await run(c, block)).rowCount).toBe(1);
      expect((await run(c, promote)).rowCount).toBe(1);
    });
  });

  test("other columns and a same-value SET need no administrator", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      const target = w.students[0].userId;
      await noActor(c);
      // the password-reset path: no actor, only the hash changes
      await c.query("UPDATE users SET password_hash = 'new-hash' WHERE id = $1", [target]);
      await asActor(c, target);
      await c.query("UPDATE users SET display_name = 'Сам', status = status WHERE id = $1", [target]);
    });
  });

  test("self-registration: no actor may insert only a pending student or teacher", async () => {
    await withTx(appPool, async (c) => {
      await noActor(c);
      for (const role of ["student", "teacher"]) {
        const r = await run(c, insertUser(role, "pending"));
        expect(r.rowCount).toBe(1);
      }
      await refused(c, /SU_FORBIDDEN/, insertUser("student", "active"));
      await refused(c, /SU_FORBIDDEN/, insertUser("teacher", "blocked"));
      await refused(c, /SU_FORBIDDEN/, insertUser("admin", "pending"));
    });
  });

  test("a non-admin actor cannot create accounts, an administrator can create any", async () => {
    await withTx(appPool, async (c) => {
      const w = await makeWorld(c);
      await asActor(c, w.teacher.userId);
      await refused(c, /SU_FORBIDDEN/, insertUser("student", "pending"));
      await asActor(c, w.adminUserId);
      expect((await run(c, insertUser("admin", "active"))).rowCount).toBe(1);
    });
  });

  test("the owner is not checked (seed, maintenance)", async () => {
    await withTx(ownerPool, async (c) => {
      expect((await run(c, insertUser("admin", "active"))).rowCount).toBe(1);
    });
  });
});
