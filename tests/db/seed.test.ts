import { describe, expect, it } from "vitest";
import { seedDemo } from "../../prisma/seed";
import { ownerPool, withTx } from "./client";

const count = async (c: { query: (s: string) => Promise<{ rows: { n: string }[] }> }, sql: string) =>
  Number((await c.query(`SELECT count(*) AS n FROM ${sql}`)).rows[0].n);

// Seeding takes several seconds (every row goes through the triggers).
const SEED_TIMEOUT = 60_000;

describe("demo seed", () => {
  it("fills the database with the minimums of the brief and consistent data", async () => {
    await withTx(ownerPool, async (c) => {
      await seedDemo(c);

      expect(await count(c, "faculties")).toBeGreaterThanOrEqual(5);
      expect(await count(c, "specialties")).toBeGreaterThanOrEqual(10);
      expect(await count(c, "groups")).toBeGreaterThanOrEqual(8);
      expect(await count(c, "students")).toBeGreaterThanOrEqual(60);
      expect(await count(c, "teachers")).toBeGreaterThanOrEqual(12);
      expect(await count(c, "subjects")).toBeGreaterThanOrEqual(12);
      expect(await count(c, "classrooms")).toBeGreaterThanOrEqual(12);
      expect(await count(c, "academic_periods")).toBe(1);
      expect(await count(c, "exams")).toBeGreaterThanOrEqual(3);
      expect(await count(c, "exam_results WHERE status = 'finished'")).toBeGreaterThanOrEqual(3);
      // 4–5 courses per group
      const perGroup = await c.query<{ n: string }>(
        "SELECT count(*) AS n FROM teacher_subjects GROUP BY group_id",
      );
      for (const r of perGroup.rows) expect([4, 5]).toContain(Number(r.n));

      // every student has an active student account, except the two cards waiting for the pending accounts
      expect(await count(c, "students s JOIN users u ON u.id = s.user_id WHERE u.status = 'active'")).toBe(
        (await count(c, "students")) - 2,
      );
      expect(await count(c, "users WHERE status = 'pending'")).toBe(2);
      expect(
        await count(c, "users u JOIN students s ON s.card_no = u.pending_card_no WHERE u.status = 'pending' AND s.user_id IS NULL"),
      ).toBe(2);
    });
  }, SEED_TIMEOUT);

  it("creates the three demo accounts, active, with an argon2id hash", async () => {
    await withTx(ownerPool, async (c) => {
      await seedDemo(c);
      const { rows } = await c.query<{ email: string; code: string; status: string; hash: string }>(
        `SELECT u.email, r.code, u.status, u.password_hash AS hash
           FROM users u JOIN roles r ON r.id = u.role_id
          WHERE u.email IN ('admin@smartuni.local', 'teacher@smartuni.local', 'student@smartuni.local')
          ORDER BY u.email`,
      );
      expect(rows.map((r) => [r.email, r.code, r.status])).toEqual([
        ["admin@smartuni.local", "admin", "active"],
        ["student@smartuni.local", "student", "active"],
        ["teacher@smartuni.local", "teacher", "active"],
      ]);
      for (const r of rows) expect(r.hash).toMatch(/^\$argon2id\$/);

      // the first teacher and the first student own a card; two teachers have DBMS logins
      expect(await count(c, "teachers t JOIN users u ON u.id = t.user_id WHERE u.email = 'teacher@smartuni.local'")).toBe(1);
      expect(await count(c, "students s JOIN users u ON u.id = s.user_id WHERE u.email = 'student@smartuni.local'")).toBe(1);
      const logins = await c.query<{ db_login: string }>(
        "SELECT db_login FROM teachers WHERE db_login IS NOT NULL ORDER BY db_login",
      );
      expect(logins.rows.map((r) => r.db_login)).toEqual(["t_demo1", "t_demo2"]);
    });
  }, SEED_TIMEOUT);

  it("has a conflict-free schedule, debts and low-GPA notifications", async () => {
    await withTx(ownerPool, async (c) => {
      await seedDemo(c);
      expect(await count(c, "schedule")).toBeGreaterThan(500);
      expect(await count(c, "fn_schedule_conflicts('2020-01-01', '2100-01-01')")).toBe(0);
      expect(await count(c, "v_academic_debts")).toBeGreaterThanOrEqual(1);
      expect(await count(c, "notifications WHERE kind = 'low_gpa'")).toBeGreaterThanOrEqual(1);
      expect(await count(c, "grades")).toBeGreaterThan(500);
      expect(await count(c, "attendance")).toBeGreaterThan(500);
    });
  }, SEED_TIMEOUT);

  it("seed has no duplicate current grades per lesson", async () => {
    await withTx(ownerPool, async (c) => {
      await seedDemo(c);
      expect(await count(c, "grades WHERE kind = 'current' AND lesson_id IS NOT NULL")).toBeGreaterThan(0);
      expect(
        await count(
          c,
          `(SELECT 1 FROM grades WHERE kind = 'current' AND lesson_id IS NOT NULL
             GROUP BY lesson_id, student_id HAVING count(*) > 1) d`,
        ),
      ).toBe(0);
    });
  }, SEED_TIMEOUT);

  it("refuses to run on a non-empty database", async () => {
    await withTx(ownerPool, async (c) => {
      await seedDemo(c);
      await expect(seedDemo(c)).rejects.toThrow("база уже заполнена, используйте bun run db:reset");
    });
  }, SEED_TIMEOUT);
});
