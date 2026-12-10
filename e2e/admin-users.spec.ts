import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { DEMO_PASSWORD, login, loginAsAdmin } from "./helpers";

// /admin/users: the demo pending account new.student1 (card number SU-2026-90001 given at registration)
// is activated with a card, blocked, unblocked; then a user changes his password and returns it.

const PENDING_EMAIL = "new.student1@smartuni.local";
const PENDING_CARD = "SU-2026-90001";

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin activates a pending account with a card, blocks and unblocks it", async ({ page }) => {
  // No student card carries the registration number in the demo data: the test creates it
  // (as the owner, like the seed) and removes it with the account state restored in finally.
  const db = new Pool({ connectionString: process.env.TEST_MIGRATE_DATABASE_URL });
  const cleanup = async () => {
    const c = await db.connect();
    try {
      await c.query("BEGIN");
      await c.query("DELETE FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE card_no = $1)", [PENDING_CARD]);
      await c.query("DELETE FROM students WHERE card_no = $1", [PENDING_CARD]);
      await c.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [PENDING_EMAIL]);
      await c.query("UPDATE users SET status = 'pending', pending_card_no = $2 WHERE email = $1", [PENDING_EMAIL, PENDING_CARD]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  };

  try {
    await cleanup();
    await db.query(
      `INSERT INTO students (group_id, last_name, first_name, birth_date, phone, email, card_no, admission_year)
       SELECT id, 'E2E', 'Привязка', '2005-01-01', '+77010000009', 'e2e.link@students.smartuni.local', $1, admission_year
         FROM groups ORDER BY id LIMIT 1`,
      [PENDING_CARD],
    );

    await loginAsAdmin(page);
    await page.getByRole("link", { name: "Пользователи" }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Пользователи");
    await expect(page).toHaveURL(/\/admin\/users$/);

    await page.getByRole("searchbox", { name: "Поиск" }).fill("new.student");
    const row = page.getByRole("row", { name: new RegExp(PENDING_EMAIL) });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Ждёт активации");

    // Wrong number: error under the field, the account stays pending.
    await row.getByRole("button", { name: /^Активировать/ }).click();
    const dialog = page.getByRole("dialog", { name: "Активировать учётную запись" });
    await expect(dialog.getByLabel("Номер студенческого билета")).toHaveValue(PENDING_CARD);
    await dialog.getByLabel("Номер студенческого билета").fill("SU-0000-00000");
    await dialog.getByRole("button", { name: "Активировать" }).click();
    await expect(dialog.getByText("Студента с таким номером билета нет")).toBeVisible();

    await dialog.getByLabel("Номер студенческого билета").fill(PENDING_CARD);
    await dialog.getByRole("button", { name: "Активировать" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Учётная запись активирована")).toBeVisible();
    await expect(row).toContainText("Активна");
    await expect(row).toContainText(`E2E Привязка · ${PENDING_CARD}`);

    // Block, then unblock.
    await row.getByRole("button", { name: /^Заблокировать/ }).click();
    const blockDialog = page.getByRole("alertdialog", { name: "Заблокировать пользователя?" });
    await blockDialog.getByRole("button", { name: "Заблокировать" }).click();
    await expect(blockDialog).toBeHidden();
    await expect(row).toContainText("Заблокирована");

    await row.getByRole("button", { name: /^Разблокировать/ }).click();
    const unblockDialog = page.getByRole("alertdialog", { name: "Разблокировать пользователя?" });
    await unblockDialog.getByRole("button", { name: "Разблокировать" }).click();
    await expect(unblockDialog).toBeHidden();
    await expect(row).toContainText("Активна");

    // The administrator's own row has no «Заблокировать».
    await page.getByRole("searchbox", { name: "Поиск" }).fill("admin@smartuni");
    const own = page.getByRole("row", { name: /admin@smartuni\.local/ });
    await expect(own).toHaveCount(1);
    await expect(own.getByRole("button", { name: /^Заблокировать/ })).toHaveCount(0);
  } finally {
    await cleanup();
    await db.end();
  }
});

test("user changes his password and returns it; the profile is in the user menu", async ({ page }) => {
  const email = "student3@smartuni.local";
  const NEW_PASSWORD = "changed-e2e-77";
  await login(page, email);
  await expect(page).toHaveURL(/\/student$/);

  const changePassword = async (current: string, next: string) => {
    await page.getByRole("button", { name: /^Меню пользователя/ }).click();
    await page.getByRole("menuitem", { name: "Профиль" }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Профиль");
    await page.getByLabel("Текущий пароль").fill(current);
    await page.getByLabel("Новый пароль", { exact: true }).fill(next);
    await page.getByLabel("Повторите новый пароль").fill(next);
    await page.getByRole("button", { name: "Сменить пароль" }).click();
  };

  // Wrong current password: error under the field.
  await changePassword("wrong-password", NEW_PASSWORD);
  await expect(page.locator("#oldPassword-error")).toHaveText("Неверный текущий пароль");

  await page.getByLabel("Текущий пароль").fill(DEMO_PASSWORD);
  await page.getByLabel("Новый пароль", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Повторите новый пароль").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Сменить пароль" }).click();
  await expect(toast(page, "Пароль изменён")).toBeVisible();

  // The current session stays; the old password no longer works for a new sign-in.
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Профиль");
  const other = await page.context().browser()!.newContext();
  const otherPage = await other.newPage();
  await login(otherPage, email, DEMO_PASSWORD);
  await expect(otherPage.getByText("Неверный e-mail или пароль")).toBeVisible();
  await other.close();

  // Give the demo password back.
  await page.getByLabel("Текущий пароль").fill(NEW_PASSWORD);
  await page.getByLabel("Новый пароль", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByLabel("Повторите новый пароль").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Сменить пароль" }).click();
  await expect(toast(page, "Пароль изменён").first()).toBeVisible();
});
