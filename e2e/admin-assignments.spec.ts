import { expect, test, type Page } from "@playwright/test";

// /admin/assignments: demo list -> filters in the URL -> assign a demo subject to a demo group, see the
// number of enrolled students, then delete the assignment. Self-cleaning. The group UI is assignment F04
// and is not built, so the test picks a demo group and a subject that group does not have yet.

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin sees demo assignments of the current semester and filters them", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page.getByRole("link", { name: /Назначения/ }).first()).toHaveAttribute("href", "/admin/assignments");
  await page.goto("/admin/assignments");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Назначения");
  // The default semester is the current one: no period in the address bar.
  await expect(page).toHaveURL(/\/admin\/assignments$/);
  await expect(page.getByRole("combobox", { name: "Семестр" })).toHaveText(/(Осень|Весна) \d{4}/);

  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  const all = await rows.count();

  await page.getByRole("combobox", { name: "Группа" }).click();
  await page.getByRole("option", { name: /^ИВТ/ }).first().click();
  await expect(page).toHaveURL(/\?group=\d+$/);
  await expect.poll(async () => await rows.count()).toBeLessThan(all);
  await expect(rows.nth(1)).toBeVisible();

  // The teacher card links here with the teacher filter.
  await page.goto("/admin/teachers?q=teacher1%40");
  await page.getByRole("row").nth(1).getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/teachers\/\d+$/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Назначения преподавателя" }).click();
  await expect(page).toHaveURL(/\/admin\/assignments\?teacher=\d+$/, { timeout: 60_000 });
  await expect(page.getByRole("row").nth(1)).toBeVisible();
});

test("admin assigns a subject to a group, sees enrolled students and deletes the assignment", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/assignments");

  // Pick a demo group and read which subjects it already has this semester.
  await page.getByRole("combobox", { name: "Группа" }).click();
  await page.getByRole("option", { name: /^ИВТ/ }).first().click();
  await expect(page).toHaveURL(/\?group=\d+$/);
  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  const existing = await rows.allInnerTexts();

  await page.getByRole("button", { name: "Назначить" }).click();
  const dialog = page.getByRole("dialog", { name: "Новое назначение" });

  // Empty form: errors under the fields.
  await dialog.getByRole("button", { name: "Назначить" }).click();
  await expect(dialog.locator("#assignment-subjectId-error")).toHaveText("Выберите дисциплину");
  await expect(dialog.locator("#assignment-hours-error")).toBeVisible();

  // The first subject the group does not have yet (and, separately, one it already has: duplicate).
  await dialog.getByRole("combobox", { name: "Дисциплина" }).click();
  const names = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press("Escape");
  const taken = names.find((n) => existing.some((row) => row.includes(n)));
  const free = names.find((n) => !existing.some((row) => row.includes(n)));
  expect(taken, "the demo group has assignments").toBeTruthy();
  expect(free, "a subject the demo group does not have").toBeTruthy();

  await dialog.getByRole("combobox", { name: "Преподаватель" }).click();
  await page.getByRole("option").first().click();
  await dialog.getByLabel("Часов").fill("36");

  await dialog.getByRole("combobox", { name: "Дисциплина" }).click();
  await page.getByRole("option", { name: taken!, exact: true }).click();
  await dialog.getByRole("button", { name: "Назначить" }).click();
  await expect(dialog.locator("#assignment-subjectId-error")).toHaveText(
    "Эта дисциплина уже назначена группе в этом семестре",
  );

  await dialog.getByRole("combobox", { name: "Дисциплина" }).click();
  await page.getByRole("option", { name: free!, exact: true }).click();
  await dialog.getByRole("button", { name: "Назначить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, /Назначено, записано студентов: \d+/)).toBeVisible();

  const row = page.getByRole("row", { name: new RegExp(free!) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("36");

  await row.getByRole("button", { name: /^Удалить назначение/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить назначение?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Назначение удалено")).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(free!) })).toHaveCount(0);
});

test("an assignment with lessons cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/assignments");
  await page.getByRole("button", { name: /^Удалить назначение/ }).first().click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить назначение?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
});
