import { expect, test, type Page } from "@playwright/test";

// /admin/students: demo list -> search by card number -> group filter in the URL (and «Back») -> create «E2E Студент».

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin searches a demo student and filters by group", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("link", { name: "Студенты" }).first().click();
  // The first visit compiles the route in the dev server, hence the longer wait.
  await expect(page).toHaveURL(/\/admin\/students$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Студенты", { timeout: 60_000 });

  const rows = page.getByRole("row");
  // 60 demo students: the first page holds 25 (+ header row).
  await expect(rows).toHaveCount(26);

  // Demo student number 1 has card SU-2026-10001.
  await page.getByRole("searchbox", { name: "Поиск" }).fill("10001");
  await expect(page).toHaveURL(/\?q=10001$/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("SU-2026-10001");

  // Clear the search, then pick a group: the URL and the table change.
  await page.getByRole("searchbox", { name: "Поиск" }).fill("");
  await expect(page).toHaveURL(/\/admin\/students$/);
  await expect(rows).toHaveCount(26);

  await page.getByRole("combobox", { name: "Группа" }).click();
  await page.getByRole("option", { name: /^ИВТ/ }).first().click();
  await expect(page).toHaveURL(/\?group=\d+$/);
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  expect(count).toBeLessThan(26);
  for (const cell of await rows.locator("td:nth-child(3)").allTextContents()) expect(cell).toMatch(/^ИВТ/);

  // «Back» in the browser returns the previous (unfiltered) list; «Forward» the filter.
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/students$/);
  await expect(rows).toHaveCount(26);
  await page.goForward();
  await expect(page).toHaveURL(/\?group=\d+$/);
  await expect(rows).toHaveCount(count);
});

test("admin creates a student", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/students");

  await page.getByRole("button", { name: "Добавить студента" }).click();
  const dialog = page.getByRole("dialog", { name: "Новый студент" });
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.locator("#student-lastName-error")).toHaveText("Укажите фамилию");
  await expect(dialog.locator("#student-groupId-error")).toHaveText("Выберите группу");

  await dialog.getByLabel("Фамилия").fill("E2E");
  await dialog.getByLabel("Имя", { exact: true }).fill("Студент");
  await dialog.getByLabel("Дата рождения").fill("2006-03-04");
  await dialog.getByLabel("Телефон").fill("+77020000001");
  await dialog.getByLabel("E-mail").fill("e2e.student@students.smartuni.local");
  await dialog.getByLabel("Номер студбилета").fill("SU-2026-10001");
  await dialog.getByLabel("Год поступления").fill("2026");
  await dialog.getByLabel("Группа").click();
  await page.getByRole("option").first().click();
  // Card number of a demo student: the error appears under the field.
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.locator("#student-cardNo-error")).toHaveText("Студент с таким номером студбилета уже есть");

  await dialog.getByLabel("Номер студбилета").fill("E2E-0001");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Студент добавлен")).toBeVisible();

  await page.getByRole("searchbox", { name: "Поиск" }).fill("E2E-0001");
  const row = page.getByRole("row", { name: /E2E Студент/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Учится");
});

test("a row link opens the student card page", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/students");
  await page.getByRole("searchbox", { name: "Поиск" }).fill("SU-2026-10001");
  const row = page.getByRole("row").nth(1);
  await expect(row).toContainText("SU-2026-10001");
  await row.getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/students\/\d+$/, { timeout: 60_000 });
  // The card is the assignment F02: until it is done the page shows the stub.
  await expect(page.getByText("Задание F02", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "← Все студенты" })).toBeVisible();

  await page.goto("/admin/students/999999");
  await expect(page.getByText("Студент не найден")).toBeVisible({ timeout: 60_000 });
});
