import { expect, test, type Page } from "@playwright/test";

// /admin/structure, block «Факультеты» (the reference CRUD page). The first test creates and then
// deletes its own faculty, the second only tries to delete a demo faculty, so the demo data stays.
// Specialties and groups are assignment F04: e2e/admin-specialties-groups.spec.ts.

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin creates, renames and deletes a faculty; a duplicate code is shown under «Код»", async ({ page }) => {
  await loginAsAdmin(page);
  // The menu item is a live link now (no «скоро»); goto instead of a click: the first dev compile of
  // the route can take longer than a client navigation is worth waiting for.
  await expect(page.getByRole("link", { name: /Структура/ })).toHaveAttribute("href", "/admin/structure");
  await page.goto("/admin/structure");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Структура");

  // Create.
  await page.getByRole("button", { name: "Добавить факультет" }).click();
  let dialog = page.getByRole("dialog", { name: "Новый факультет" });
  await dialog.getByLabel("Название").fill("E2E Факультет");
  await dialog.getByLabel("Код").fill("E2E");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Факультет добавлен")).toBeVisible();
  const row = page.getByRole("row", { name: /E2E Факультет/ });
  await expect(row).toBeVisible();

  // Rename.
  await row.getByRole("button", { name: "Изменить факультет «E2E Факультет»" }).click();
  dialog = page.getByRole("dialog", { name: "Изменить факультет" });
  await expect(dialog.getByLabel("Код")).toHaveValue("E2E");
  await dialog.getByLabel("Название").fill("E2E Факультет переименованный");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Факультет сохранён")).toBeVisible();
  const renamed = page.getByRole("row", { name: /E2E Факультет переименованный/ });
  await expect(renamed).toBeVisible();

  // The same code again (lower case is upper-cased by the server) → error under «Код», input stays.
  await page.getByRole("button", { name: "Добавить факультет" }).click();
  dialog = page.getByRole("dialog", { name: "Новый факультет" });
  await dialog.getByLabel("Название").fill("E2E Второй факультет");
  await dialog.getByLabel("Код").fill("e2e");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  const code = dialog.getByLabel("Код");
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.locator("#faculty-code-error")).toHaveText("Факультет с таким кодом уже есть");
  await expect(code).toBeFocused();
  await expect(dialog.getByLabel("Название")).toHaveValue("E2E Второй факультет");
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toBeHidden();

  // Delete.
  await renamed.getByRole("button", { name: "Удалить факультет «E2E Факультет переименованный»" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить факультет?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Факультет удалён")).toBeVisible();
  await expect(page.getByRole("row", { name: /E2E Факультет/ })).toHaveCount(0);
});

test("a demo faculty with specialties cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/structure");
  const name = "Факультет информационных технологий";
  await page.getByRole("button", { name: `Удалить факультет «${name}»` }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить факультет?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
});
