import { expect, test, type Page } from "@playwright/test";

// /admin/curricula, tab «Учебные планы»: open a demo specialty, add a subject to an empty semester
// and delete it again (the demo data stays as it was).

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin adds a subject to an empty semester of a demo curriculum and removes it", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/curricula");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Дисциплины и планы");
  await expect(page).toHaveURL(/\/admin\/curricula$/);

  // Tabs live in the URL; Back returns to the previous tab.
  await page.getByRole("tab", { name: "Учебные планы" }).click();
  await expect(page).toHaveURL(/tab=plans/);
  await expect(page.getByText("Выберите специальность")).toBeVisible();

  await page.getByRole("combobox", { name: "Специальность" }).click();
  await page.getByRole("option", { name: "Информатика и вычислительная техника" }).click();
  await expect(page).toHaveURL(/tab=plans&specialty=\d+/);

  const semester2 = page.getByRole("group", { name: "Семестр 2" });
  await expect(semester2.getByText("Дисциплин пока нет.")).toBeVisible();

  await semester2.getByRole("button", { name: "Добавить дисциплину в семестр 2" }).click();
  const dialog = page.getByRole("dialog", { name: "Дисциплина в семестр 2" });
  // Empty form: errors under the fields.
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.getByLabel("Дисциплина")).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.locator("#cs-subject-error")).toHaveText("Выберите дисциплину");
  await expect(dialog.locator("#cs-hours-error")).toHaveText("Укажите часы");

  await dialog.getByLabel("Дисциплина").click();
  await page.getByRole("option").first().click();
  await dialog.getByLabel("Часы").fill("72");
  await dialog.getByLabel("Зачётные единицы").fill("3");
  await dialog.getByLabel("Форма контроля").click();
  await page.getByRole("option", { name: "зачёт", exact: true }).click();
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Дисциплина добавлена в план")).toBeVisible();
  await expect(semester2.getByText("72 ч · 3 з.е.").first()).toBeVisible();
  await expect(semester2.getByText("Итого за семестр")).toBeVisible();

  // Delete it.
  await semester2.getByRole("button", { name: /^Убрать «.+» из семестра 2$/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Убрать дисциплину из плана?" });
  await confirm.getByRole("button", { name: "Убрать" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Дисциплина удалена из плана")).toBeVisible();
  await expect(semester2.getByText("Дисциплин пока нет.")).toBeVisible();

  // Back steps through history: specialty → tab «Учебные планы» without a specialty → «Дисциплины».
  await page.goBack();
  await expect(page.getByText("Выберите специальность")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/curricula$/);
  await expect(page.getByRole("tab", { name: "Дисциплины" })).toHaveAttribute("aria-selected", "true");
});
