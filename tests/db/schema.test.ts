import { describe, expect, test } from "vitest";
import { asActor, ownerPool, withTx } from "./client";
import { makeWorld } from "./factory";

describe("schema", () => {
  test("has at least 20 tables", async () => {
    const { rows } = await ownerPool.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
          AND table_name <> '_prisma_migrations'`,
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(20);
  });

  test("rejects grade out of range", async () => {
    await expect(
      withTx(ownerPool, async (c) => {
        const w = await makeWorld(c);
        await asActor(c, w.adminUserId);
        await c.query(
          `INSERT INTO grades (course_id, student_id, kind, value, created_by)
           VALUES ($1, $2, 'current', 6, $3)`,
          [w.course.id, w.students[0].id, w.adminUserId],
        );
      }),
    ).rejects.toThrow(/grades_value_check/);
  });

  test("rejects lesson ending before start", async () => {
    await expect(
      withTx(ownerPool, async (c) => {
        const w = await makeWorld(c);
        await asActor(c, w.adminUserId);
        await c.query(
          `INSERT INTO schedule (course_id, classroom_id, starts_at, ends_at)
           VALUES ($1, $2, '2026-12-01 10:30+05', '2026-12-01 09:00+05')`,
          [w.course.id, w.classroom.id],
        );
      }),
    ).rejects.toThrow(/schedule_ends_after_start/);
  });

  test("rejects duplicate card_no", async () => {
    await expect(
      withTx(ownerPool, async (c) => {
        const w = await makeWorld(c);
        await asActor(c, w.adminUserId);
        await c.query(
          `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email,
                                 card_no, admission_year)
           SELECT group_id, 'Дубль', 'Студент', DATE '2005-01-01', '+77000000000',
                  'dup@example.test', card_no, admission_year
             FROM students WHERE id = $1`,
          [w.students[0].id],
        );
      }),
    ).rejects.toMatchObject({ code: "23505", constraint: "students_card_no_key" });
  });

  test("allows only one final grade per course", async () => {
    await expect(
      withTx(ownerPool, async (c) => {
        const w = await makeWorld(c);
        await asActor(c, w.adminUserId);
        const insertFinal = `INSERT INTO grades (course_id, student_id, kind, value, created_by)
                             VALUES ($1, $2, 'final', $3, $4)`;
        await c.query(insertFinal, [w.course.id, w.students[0].id, 4, w.adminUserId]);
        await c.query(insertFinal, [w.course.id, w.students[0].id, 5, w.adminUserId]);
      }),
    ).rejects.toMatchObject({ code: "23505", constraint: "grades_final_unique" });
  });
});
