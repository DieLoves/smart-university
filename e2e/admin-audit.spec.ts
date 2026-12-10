import { expect, test, type Page } from "@playwright/test";
import { login, loginAsAdmin } from "./helpers";

// /admin/audit: the admin's own successful login is in «Входы»; an attendance edit made by the teacher
// in the gradebook shows up in «Действия» with its readable diff. The edit is reverted at the end.

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const grid = (page: Page) => page.getByRole("table", { name: /^Журнал:/ });

const ATTENDANCE_RADIO: Record<string, string> = {
  "не отмечено": "Не отмечено",
  был: "Был",
  "не был": "Нет (н)",
  опоздал: "Опоздал (оп)",
  "уважительная причина": "Уважит. (у)",
};

test("admin sees own login and a teacher's attendance edit with its diff", async ({ page, browser, baseURL }) => {
  await login(page, "teacher@smartuni.local");
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/gradebook");
  await expect(grid(page)).toBeVisible();
  const url = page.url();

  // A marked cell without a grade and a comment (an unmarked one would give an INSERT, not a diff);
  // its attendance goes to another value and back.
  const labels = await grid(page)
    .locator("tbody tr td button")
    .evaluateAll((bs) =>
      bs.map((b) => b.getAttribute("aria-label") ?? "").filter((l) => l.includes(": без оценки, ") && !l.endsWith("есть комментарий") && !l.endsWith(", не отмечено")),
    );
  expect(labels.length, "a cell without a grade").toBeGreaterThan(0);
  const originalLabel = labels[0];
  const [prefix, originalAttendance] = originalLabel.split(": без оценки, ");
  const newRadio = originalAttendance === "опоздал" ? "Был" : "Опоздал (оп)";
  const cell = (label: string) => grid(page).getByRole("button", { name: label, exact: true });

  async function setAttendance(from: string, radio: string) {
    await cell(from).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: radio, exact: true }).click();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Сохранено").last()).toBeVisible();
  }

  const admin = await browser.newContext({ baseURL, locale: "ru-RU", timezoneId: "Asia/Almaty" });
  try {
    await setAttendance(originalLabel, newRadio);

    const a = await admin.newPage();
    await loginAsAdmin(a);
    await a.goto("/admin/audit");
    await expect(a.getByRole("heading", { level: 1 })).toHaveText("Журнал входов и действий");
    const logins = a.getByRole("table", { name: "Журнал входов" });
    await expect(logins.getByRole("row").filter({ hasText: "admin@smartuni.local" }).filter({ hasText: "Успешно" }).first()).toBeVisible();

    await a.goto("/admin/audit?tab=actions&table=attendance");
    const actions = a.getByRole("table", { name: "Журнал действий" });
    const first = actions.getByRole("row").nth(1);
    await expect(first).toContainText("Посещаемость");
    await expect(first).toContainText("teacher@smartuni.local");
    await first.locator("summary").click();
    await expect(first.locator("dl")).toContainText("Статус");
    await expect(first.locator("dl")).toContainText(/→/);
    await expect(first.locator("dl")).not.toContainText(/absent|present|late|excused/);
  } finally {
    await admin.close();
    await page.goto(url);
    await expect(grid(page)).toBeVisible();
    const changed = (await grid(page).getByRole("button", { name: new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: без оценки, `) }).first().getAttribute("aria-label")) ?? "";
    if (changed && changed !== originalLabel) await setAttendance(changed, ATTENDANCE_RADIO[originalAttendance]);
  }
});
