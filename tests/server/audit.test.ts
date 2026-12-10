import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { listActions, listLogins, parseDay } from "@/server/audit/queries";
import { diffRows } from "@/server/audit/diff";
import { auditValue, formatAuditValue, tableLabel } from "@/server/audit/labels";
import { ownerPool } from "../db/client";
import { FACTORY_ADMIN_EMAIL } from "../db/factory";

vi.mock("server-only", () => ({}));

const tag = Math.random().toString(36).slice(2, 8);
const mail = (n: string) => `${n}.${tag}@audit.test`;
const dbUser = `audit_${tag}`;
let adminId: number;

async function owner<T>(fn: (c: import("pg").PoolClient) => Promise<T>): Promise<T> {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    // Журнал действий защищён триггерами от правок: тесты чистят только свои строки, без триггеров.
    await c.query("SET LOCAL session_replication_role = replica");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  adminId = (await prisma.user.findUniqueOrThrow({ where: { email: FACTORY_ADMIN_EMAIL } })).id;
  await owner(async (c) => {
    // Входы: 2001-03-01 успех, 2001-03-02 неудача (invalid), 2001-03-03 неудача (blocked).
    await c.query(
      `INSERT INTO login_history (email_attempted, success, reason, ip, created_at) VALUES
         ($1, true,  NULL,      '10.0.0.1', '2001-03-01 12:00+00'),
         ($1, false, 'invalid', '10.0.0.2', '2001-03-02 12:00+00'),
         ($2, false, 'blocked', '10.0.0.3', '2001-03-03 12:00+00')`,
      [mail("a"), mail("b")],
    );
    // Действия: 30 правок оценок одним исполнителем + одно удаление студента от имени админа.
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, db_user, table_name, operation, record_id, old_data, new_data, created_at)
       SELECT NULL, $1, 'grades', 'UPDATE', g, '{"value":3,"comment":null}', '{"value":4,"comment":null}',
              timestamptz '2001-04-01 00:00+00' + g * interval '1 minute'
         FROM generate_series(1, 30) g`,
      [dbUser],
    );
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, db_user, table_name, operation, record_id, old_data, new_data, created_at)
       VALUES ($1, $2, 'students', 'DELETE', 7, '{"last_name":"Иванов"}', NULL, '2001-05-10 12:00+00')`,
      [adminId, dbUser],
    );
  });
});

afterAll(async () => {
  await owner(async (c) => {
    await c.query("DELETE FROM login_history WHERE email_attempted LIKE $1", [`%.${tag}@audit.test`]);
    await c.query("DELETE FROM audit_logs WHERE db_user = $1", [dbUser]);
  });
  await prisma.$disconnect();
});

describe("listLogins", () => {
  it("searches by e-mail and orders newest first", async () => {
    const r = await listLogins({ q: `.${tag}@`, page: 1 });
    expect(r.total).toBe(3);
    expect(r.rows.map((x) => x.reason)).toEqual(["blocked", "invalid", null]);
  });

  it("filters by result and by period (inclusive days)", async () => {
    const ok = await listLogins({ q: tag, success: true, page: 1 });
    expect(ok.rows.map((x) => x.emailAttempted)).toEqual([mail("a")]);
    const failed = await listLogins({ q: tag, success: false, page: 1 });
    expect(failed.total).toBe(2);
    const day = await listLogins({ q: tag, from: "2001-03-02", to: "2001-03-02", page: 1 });
    expect(day.rows.map((x) => x.reason)).toEqual(["invalid"]);
  });

  it("treats % and _ in the query literally", async () => {
    expect((await listLogins({ q: "%", page: 1 })).rows.every((x) => x.emailAttempted.includes("%"))).toBe(true);
  });
});

describe("listActions", () => {
  it("paginates in SQL: 25 per page, newest first, page past the end is clamped", async () => {
    const p1 = await listActions({ actor: dbUser, page: 1 });
    expect(p1.total).toBe(31);
    expect(p1.rows).toHaveLength(25);
    expect(p1.rows[0].tableName).toBe("students");
    const p2 = await listActions({ actor: dbUser, page: 2 });
    expect(p2.rows).toHaveLength(6);
    const far = await listActions({ actor: dbUser, page: 99 });
    expect(far.page).toBe(2);
    const times = [...p1.rows, ...p2.rows].map((r) => r.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("filters by table, operation, actor and period", async () => {
    expect((await listActions({ actor: dbUser, table: "grades", page: 1 })).total).toBe(30);
    expect((await listActions({ actor: dbUser, operation: "DELETE", page: 1 })).total).toBe(1);
    const byAdmin = await listActions({ actor: FACTORY_ADMIN_EMAIL, table: "students", operation: "DELETE", page: 1 });
    expect(byAdmin.rows.some((r) => r.recordId === 7 && r.actor?.email === FACTORY_ADMIN_EMAIL)).toBe(true);
    const may = await listActions({ actor: dbUser, from: "2001-05-01", to: "2001-05-31", page: 1 });
    expect(may.total).toBe(1);
    expect((await listActions({ actor: dbUser, to: "2001-04-30", page: 1 })).total).toBe(30);
  });

  it("returns only changed fields for an update", async () => {
    const [row] = (await listActions({ actor: dbUser, table: "grades", page: 1 })).rows;
    expect(row.changes).toEqual([{ field: "value", from: 3, to: 4 }]);
    expect(row.actor).toBeNull();
  });
});

describe("diffRows", () => {
  it("update: changed fields only, ignoring updated_at", () => {
    expect(
      diffRows({ a: 1, b: "x", c: null, updated_at: "1" }, { a: 1, b: "y", c: null, updated_at: "2" }),
    ).toEqual([{ field: "b", from: "x", to: "y" }]);
  });
  it("insert / delete: filled fields of the one side", () => {
    expect(diffRows(null, { a: 1, b: null })).toEqual([{ field: "a", from: undefined, to: 1 }]);
    expect(diffRows({ a: 1, b: null }, null)).toEqual([{ field: "a", from: 1, to: undefined }]);
    expect(diffRows(null, null)).toEqual([]);
  });
});

describe("labels and parsing", () => {
  it("names tables in Russian and keeps unknown ones as is", () => {
    expect(tableLabel("grades")).toBe("Оценки");
    expect(tableLabel("something")).toBe("something");
  });
  it("formats values", () => {
    const f = () => "date";
    expect(formatAuditValue(null, f)).toBe("—");
    expect(formatAuditValue(true, f)).toBe("да");
    expect(formatAuditValue("2026-12-10T10:00:00+00:00", f)).toBe("date");
    expect(formatAuditValue(4, f)).toBe("4");
    expect(auditValue("attendance", "status", "late", f)).toBe("опоздал");
    expect(auditValue("students", "status", "late", f)).toBe("late");
  });
  it("accepts only real calendar days", () => {
    expect(parseDay("2026-12-10")).toBe("2026-12-10");
    expect(parseDay("2026-02-30")).toBeUndefined();
    expect(parseDay("abc")).toBeUndefined();
  });
});
