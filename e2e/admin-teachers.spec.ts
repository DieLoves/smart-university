import { expect, test, type Page } from "@playwright/test";

// /admin/teachers: demo list -> search -> card with load; create and delete «E2E Преподаватель».

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("admin searches demo teachers and opens a card with load", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("link", { name: "Преподаватели" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Преподаватели");
  await expect(page).toHaveURL(/\/admin\/teachers$/);

  const rows = page.getByRole("row");
  // 12 demo teachers + header row.
  await expect(rows).toHaveCount(13);

  await page.getByRole("searchbox", { name: "Поиск" }).fill("teacher3@");
  await expect(page).toHaveURL(/\?q=teacher3%40/);
  await expect(rows).toHaveCount(2);

  await rows.nth(1).getByRole("link").click();
  // The first visit compiles the card route in the dev server, hence the longer wait.
  await expect(page).toHaveURL(/\/admin\/teachers\/\d+$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Преподаватели");
  await expect(page.getByRole("heading", { name: /^Нагрузка: / })).toBeVisible();
  await expect(page.locator("p", { hasText: /^Часов$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Курсы" })).toBeVisible();

  // Unknown or malformed id: the not-found page.
  await page.goto("/admin/teachers/999999");
  await expect(page.getByText("Преподаватель не найден")).toBeVisible();
  await page.goto("/admin/teachers/abc");
  await expect(page.getByText("Преподаватель не найден")).toBeVisible();
});

test("admin creates a teacher and deletes it", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/teachers");

  await page.getByRole("button", { name: "Добавить преподавателя" }).click();
  const dialog = page.getByRole("dialog", { name: "Новый преподаватель" });
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.locator("#teacher-lastName-error")).toHaveText("Укажите фамилию");
  await expect(dialog.getByLabel("Фамилия")).toHaveAttribute("aria-invalid", "true");

  await dialog.getByLabel("Фамилия").fill("E2E");
  await dialog.getByLabel("Имя", { exact: true }).fill("Преподаватель");
  await dialog.getByLabel("E-mail").fill("teacher1@university.smartuni.local");
  await dialog.getByLabel("Телефон").fill("+77010000001");
  await dialog.getByLabel("Кафедра").fill("Кафедра E2E");
  await dialog.getByLabel("Должность").fill("ассистент");
  // Duplicate e-mail of a demo teacher: error under the field.
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.locator("#teacher-email-error")).toHaveText("Преподаватель с таким e-mail уже есть");

  await dialog.getByLabel("E-mail").fill("e2e.teacher@university.smartuni.local");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Преподаватель добавлен")).toBeVisible();

  await page.getByRole("searchbox", { name: "Поиск" }).fill("E2E");
  const row = page.getByRole("row", { name: /E2E Преподаватель/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Кафедра E2E");

  await row.getByRole("button", { name: /^Удалить преподавателя/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить преподавателя?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Преподаватель удалён")).toBeVisible();
  await expect(page.getByText("Никого не нашли")).toBeVisible();
});

test("a teacher with courses cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/teachers?q=teacher1%40");
  await page.getByRole("button", { name: /^Удалить преподавателя/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить преподавателя?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
});
