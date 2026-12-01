import { expect, test, type Page } from "@playwright/test";

// /admin/structure, block «Специальности и группы» (assignment F04). The first test creates its own
// specialty and group, edits, hits a duplicate and deletes both; the others only look at / try to delete
// demo data, so the demo seed stays untouched.

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("demo specialties show their groups with student counts; empty ones say so", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/structure");
  await expect(page.getByRole("heading", { level: 2, name: "Специальности и группы" })).toBeVisible();

  const it = page.getByRole("listitem").filter({ hasText: "Информатика и вычислительная техника" });
  await expect(it.getByText("09.03.01")).toBeVisible();
  await expect(it.getByText(/^ИВТ-\d+ · \d+$/)).toBeVisible();

  // A demo specialty without groups.
  const chemistry = page.getByRole("listitem").filter({ hasText: "Химия" });
  await expect(chemistry.getByText("В этой специальности пока нет групп.")).toBeVisible();
});

test("admin creates, edits and deletes a specialty and a group; a duplicate group name is shown under «Название»", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/structure");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Структура");

  // Create a specialty in the first faculty card (the dialog preselects that faculty).
  const faculty = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { level: 3, name: "Факультет информационных технологий" }) });
  await expect(faculty).toBeVisible();
  await faculty.getByRole("button", { name: "Добавить специальность" }).click();
  let dialog = page.getByRole("dialog", { name: "Новая специальность" });
  await expect(dialog.getByRole("combobox", { name: "Факультет" })).toContainText("Факультет информационных технологий");
  await dialog.getByLabel("Название").fill("E2E Специальность");
  await dialog.getByLabel("Код").fill("e2e-01");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Специальность добавлена")).toBeVisible();
  let specialty = page.getByRole("listitem").filter({ hasText: "E2E Специальность" });
  await expect(specialty).toBeVisible();
  await expect(specialty.getByText("E2E-01")).toBeVisible();
  await expect(specialty.getByText("В этой специальности пока нет групп.")).toBeVisible();

  // The same code again → error under «Код», input stays.
  await faculty.getByRole("button", { name: "Добавить специальность" }).click();
  dialog = page.getByRole("dialog", { name: "Новая специальность" });
  await dialog.getByLabel("Название").fill("E2E Вторая");
  await dialog.getByLabel("Код").fill("E2E-01");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  const code = dialog.getByLabel("Код");
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(code).toHaveAttribute("aria-describedby", /specialty-code-error/);
  await expect(dialog.locator("#specialty-code-error")).toHaveText("Специальность с таким кодом уже есть");
  await expect(dialog.getByLabel("Название")).toHaveValue("E2E Вторая");
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toBeHidden();

  // Rename the specialty.
  await specialty.getByRole("button", { name: "Изменить специальность «E2E Специальность»" }).click();
  dialog = page.getByRole("dialog", { name: "Изменить специальность" });
  await expect(dialog.getByLabel("Код")).toHaveValue("E2E-01");
  await dialog.getByLabel("Название").fill("E2E Специальность 2");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Специальность сохранена")).toBeVisible();
  specialty = page.getByRole("listitem").filter({ hasText: "E2E Специальность 2" });
  await expect(specialty).toBeVisible();

  // Add a group.
  await specialty.getByRole("button", { name: "Добавить группу" }).click();
  dialog = page.getByRole("dialog", { name: "Новая группа" });
  await expect(dialog.getByRole("combobox", { name: "Специальность" })).toContainText("E2E Специальность 2");
  await dialog.getByLabel("Название").fill("E2E-26-1");
  await dialog.getByLabel("Год поступления").fill("2026");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Группа добавлена")).toBeVisible();
  await expect(specialty.getByText("E2E-26-1 · 0")).toBeVisible();

  // The same group name again → error under «Название», input stays.
  await specialty.getByRole("button", { name: "Добавить группу" }).click();
  dialog = page.getByRole("dialog", { name: "Новая группа" });
  await dialog.getByLabel("Название").fill("E2E-26-1");
  await dialog.getByLabel("Год поступления").fill("2025");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  const name = dialog.getByLabel("Название");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAttribute("aria-describedby", /group-name-error/);
  await expect(dialog.locator("#group-name-error")).toHaveText("Группа с таким названием уже есть");
  await expect(name).toBeFocused();
  await expect(dialog.getByLabel("Год поступления")).toHaveValue("2025");
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toBeHidden();

  // Edit the group.
  await specialty.getByRole("button", { name: "Изменить группу «E2E-26-1»" }).click();
  dialog = page.getByRole("dialog", { name: "Изменить группу" });
  await expect(dialog.getByLabel("Год поступления")).toHaveValue("2026");
  await dialog.getByLabel("Название").fill("E2E-26-2");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Группа сохранена")).toBeVisible();
  await expect(specialty.getByText("E2E-26-2 · 0")).toBeVisible();

  // A specialty with a group cannot be deleted; nothing disappears.
  await specialty.getByRole("button", { name: "Удалить специальность «E2E Специальность 2»" }).click();
  let confirm = page.getByRole("alertdialog", { name: "Удалить специальность?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(specialty).toBeVisible();

  // Delete the group, then the specialty.
  await specialty.getByRole("button", { name: "Удалить группу «E2E-26-2»" }).click();
  confirm = page.getByRole("alertdialog", { name: "Удалить группу?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Группа удалена")).toBeVisible();
  await expect(page.getByText("E2E-26-2")).toHaveCount(0);

  await specialty.getByRole("button", { name: "Удалить специальность «E2E Специальность 2»" }).click();
  confirm = page.getByRole("alertdialog", { name: "Удалить специальность?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm).toBeHidden();
  await expect(toast(page, "Специальность удалена")).toBeVisible();
  await expect(page.getByText("E2E Специальность")).toHaveCount(0);
});

test("a demo specialty with groups and a demo group with students cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/structure");

  const name = "Информатика и вычислительная техника";
  await page.getByRole("button", { name: `Удалить специальность «${name}»` }).click();
  let confirm = page.getByRole("alertdialog", { name: "Удалить специальность?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();

  const group = page.getByRole("listitem").filter({ hasText: name }).getByText(/^ИВТ-\d+ · \d+$/);
  const groupName = (await group.innerText()).split(" · ")[0];
  await page.getByRole("button", { name: `Удалить группу «${groupName}»` }).click();
  confirm = page.getByRole("alertdialog", { name: "Удалить группу?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(group).toBeVisible();
});
