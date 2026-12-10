import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers";

// /admin/reports: every tab opens with rows; «Скачать CSV» gives a UTF-8 file with a BOM and the
// report heading; a filter narrows the table.

const TABS = [
  ["Студенты", "Студенты"],
  ["Рейтинг и неуспевающие", "Студенты с низкой успеваемостью и задолженностями"],
  ["Посещаемость", "Посещаемость по курсам"],
  ["Успеваемость", "По факультетам"],
  ["Результаты экзаменов", "Тесты и экзамены"],
  ["Нагрузка преподавателей", "Нагрузка по семестрам"],
] as const;

test("admin opens every report and downloads a CSV", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("link", { name: "Отчёты" }).first().click();
  await expect(page).toHaveURL(/\/admin\/reports$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Отчёты");
  const tabs = page.getByRole("navigation", { name: "Отчёты" });

  for (const [tab, table] of TABS) {
    await tabs.getByRole("link", { name: tab, exact: true }).click();
    await expect(tabs.getByRole("link", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
    const rows = page.getByRole("table", { name: table, exact: true }).locator("tbody tr");
    await expect(rows.first()).toBeVisible();
  }

  // The rating tab also shows the top-10 table.
  await tabs.getByRole("link", { name: "Рейтинг и неуспевающие" }).click();
  await expect(page.getByRole("table", { name: "Топ-10 студентов" }).locator("tbody tr")).toHaveCount(10);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Скачать CSV (Excel)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^report-rating-\d{4}-\d{2}-\d{2}\.csv$/);
  const bytes = await readFile((await download.path())!);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.subarray(3).toString("utf8");
  expect(text.startsWith("Топ-10 студентов\r\nМесто;ФИО;Группа;Средний балл\r\n")).toBe(true);
  expect(text).toContain("Рейтинг лучших студентов и список студентов с низкой успеваемостью");
});

test("a filter narrows the students report", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/reports");
  const rows = page.getByRole("table", { name: "Студенты", exact: true }).locator("tbody tr");
  await expect(rows).toHaveCount(25);

  await page.getByRole("combobox", { name: "Группа" }).click();
  await page.getByRole("option", { name: "ИВТ-261" }).click();
  await expect(page).toHaveURL(/group=\d+/);
  await expect(rows.first()).toContainText("ИВТ-261");
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(25);
});
