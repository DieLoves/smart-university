import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { loginAsAdmin } from "./helpers";

// 0020: the administrator removes an account (/admin/users) and a student card for good
// (/admin/students/[id]). Each test makes its own row as the owner, so the demo data is untouched.

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const tag = Date.now().toString(36);

test("admin deletes a pending registration", async ({ page }) => {
  const db = new Pool({ connectionString: process.env.TEST_MIGRATE_DATABASE_URL });
  const email = `delete.me.${tag}@smartuni.local`;
  try {
    await db.query(
      `INSERT INTO users (email, password_hash, role_id, status, display_name, pending_card_no)
       VALUES ($1, 'x', (SELECT id FROM roles WHERE code = 'student'), 'pending', 'Удаляемый', 'NO-SUCH-CARD')`,
      [email],
    );

    await loginAsAdmin(page);
    await page.goto("/admin/users");
    await page.getByRole("searchbox", { name: "Поиск" }).fill(email);
    const row = page.getByRole("row", { name: new RegExp(email.replace(/\./g, "\\.")) });
    await expect(row).toHaveCount(1);

    await row.getByRole("button", { name: `Удалить ${email}` }).click();
    const dialog = page.getByRole("alertdialog", { name: "Удалить пользователя?" });
    await dialog.getByRole("button", { name: "Удалить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Пользователь удалён")).toBeVisible();
    await expect(row).toHaveCount(0);
    expect((await db.query("SELECT 1 FROM users WHERE email = $1", [email])).rowCount).toBe(0);
  } finally {
    await db.query("DELETE FROM users WHERE email = $1", [email]);
    await db.end();
  }
});

test("admin deletes a student card for good and returns to the list", async ({ page }) => {
  const db = new Pool({ connectionString: process.env.TEST_MIGRATE_DATABASE_URL });
  const card = `DEL-${tag}`;
  try {
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
       VALUES ((SELECT id FROM groups ORDER BY id LIMIT 1), 'Удалов', 'Тест', DATE '2005-05-05', '+77020000002',
               $1, $2, 2026) RETURNING id`,
      [`del.${tag}@students.test`, card],
    );
    const id = rows[0].id;

    await loginAsAdmin(page);
    await page.goto(`/admin/students/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Удалов");
    await page.getByRole("button", { name: "Удалить", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Удалить студента навсегда?" });
    await dialog.getByRole("button", { name: "Удалить навсегда" }).click();

    await expect(page).toHaveURL(/\/admin\/students$/);
    expect((await db.query("SELECT 1 FROM students WHERE id = $1", [id])).rowCount).toBe(0);
    expect((await db.query("SELECT 1 FROM enrollments WHERE student_id = $1", [id])).rowCount).toBe(0);
  } finally {
    const c = await db.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("DELETE FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE card_no = $1)", [card]);
      await c.query("DELETE FROM students WHERE card_no = $1", [card]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    await db.end();
  }
});
