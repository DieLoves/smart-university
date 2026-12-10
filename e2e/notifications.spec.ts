import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { login } from "./helpers";

// A teacher notifies his group from /teacher/notifications; a student of that group sees it in the
// bell and in the inbox and marks it as read. The notification is removed at the end.

const TITLE = `E2E: консультация ${Date.now()}`;
const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("teacher notifies his group, the student reads it", async ({ page, browser, baseURL }) => {
  const db = new Pool({ connectionString: process.env.TEST_MIGRATE_DATABASE_URL });
  try {
    await login(page, "teacher@smartuni.local");
    await expect(page).toHaveURL(/\/teacher$/);
    await page.getByRole("link", { name: "Уведомления", exact: true }).first().click();
    await expect(page).toHaveURL(/\/teacher\/notifications$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Уведомления");

    // Without a group: error under the field, nothing sent.
    await page.getByLabel("Тема", { exact: true }).fill(TITLE);
    await page.getByLabel("Текст", { exact: true }).fill("Консультация перед экзаменом в четверг, ауд. 101.");
    await page.getByRole("button", { name: "Отправить" }).click();
    await expect(page.locator("#groupId-error")).toHaveText("Выберите группу");

    await page.getByRole("combobox", { name: "Группа" }).click();
    await page.getByRole("option", { name: "ИВТ-261" }).click();
    await page.getByRole("button", { name: "Отправить" }).click();
    await expect(toast(page, "Отправлено:")).toBeVisible();

    const student = await browser.newContext({ baseURL, locale: "ru-RU", timezoneId: "Asia/Almaty" });
    try {
      const s = await student.newPage();
      await login(s, "student@smartuni.local");
      await expect(s).toHaveURL(/\/student$/);
      await s.getByRole("link", { name: /^Уведомления: \d+ непрочитанн/ }).click();
      await expect(s).toHaveURL(/\/student\/notifications$/);

      const item = s.getByRole("listitem", { name: `Новое: ${TITLE}` });
      await expect(item).toContainText("Консультация перед экзаменом");
      await item.getByRole("button", { name: `Отметить прочитанным: ${TITLE}` }).click();
      await expect(s.getByRole("listitem", { name: TITLE, exact: true })).toBeVisible();
      await expect(s.getByRole("listitem", { name: TITLE, exact: true }).getByText("Новое")).toHaveCount(0);
    } finally {
      await student.close();
    }
  } finally {
    await db.query("DELETE FROM notifications WHERE title = $1", [TITLE]);
    await db.end();
  }
});
