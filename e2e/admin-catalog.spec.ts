import { expect, test, type Page } from "@playwright/test";

// /admin/classrooms and the «Дисциплины» tab of /admin/curricula (assignment F09). Tests create their
// own records and remove them in finally; demo records are only tried for deletion (and refused).

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

/** Name of the first table row whose numeric column (0-based cell index) is greater than zero. */
async function firstUsedRowName(page: Page, cellIndex: number): Promise<string> {
  await expect(page.locator("tbody tr").first()).toBeVisible();
  const rows = await page
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => ({
        name: tr.querySelector("td p")?.textContent ?? "",
        cells: Array.from(tr.querySelectorAll("td")).map((td) => td.textContent ?? ""),
      })),
    );
  const hit = rows.find((r) => Number(r.cells[cellIndex]) > 0);
  if (!hit) throw new Error("no demo row with a positive counter");
  return hit.name.trim();
}

async function removeClassroom(page: Page, name: string) {
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
  if ((await row.count()) === 0) return;
  await row.getByRole("button", { name: `Удалить аудиторию «${name}»` }).click();
  await page.getByRole("alertdialog", { name: "Удалить аудиторию?" }).getByRole("button", { name: "Удалить" }).click();
  await expect(toast(page, "Аудитория удалена")).toBeVisible();
}

test("admin creates, edits and deletes a classroom; errors are shown under the fields", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/classrooms");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Аудитории");
  const name = "E2E-101";
  try {
    // Create.
    await page.getByRole("button", { name: "Добавить аудиторию" }).click();
    let dialog = page.getByRole("dialog", { name: "Новая аудитория" });
    await dialog.getByLabel("Название").fill(name);
    await dialog.getByLabel("Корпус").fill("E2E корпус");
    await dialog.getByLabel("Вместимость").fill("0");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    // Range error comes from zod, under the field; input stays.
    await expect(dialog.locator("#classroom-capacity-error")).toHaveText("Вместимость — от 1 до 1000");
    await expect(dialog.getByLabel("Вместимость")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByLabel("Название")).toHaveValue(name);
    await dialog.getByLabel("Вместимость").fill("");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog.locator("#classroom-capacity-error")).toHaveText("Укажите вместимость");
    await dialog.getByLabel("Вместимость").fill("30");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Аудитория добавлена")).toBeVisible();
    const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
    await expect(row.getByRole("cell", { name: "30", exact: true })).toBeVisible();

    // Edit capacity.
    await row.getByRole("button", { name: `Изменить аудиторию «${name}»` }).click();
    dialog = page.getByRole("dialog", { name: "Изменить аудиторию" });
    await expect(dialog.getByLabel("Корпус")).toHaveValue("E2E корпус");
    await expect(dialog.getByLabel("Вместимость")).toHaveValue("30");
    await dialog.getByLabel("Вместимость").fill("45");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Аудитория сохранена")).toBeVisible();
    await expect(row.getByRole("cell", { name: "45", exact: true })).toBeVisible();

    // Duplicate name → error under «Название».
    await page.getByRole("button", { name: "Добавить аудиторию" }).click();
    dialog = page.getByRole("dialog", { name: "Новая аудитория" });
    await dialog.getByLabel("Название").fill(name);
    await dialog.getByLabel("Корпус").fill("Другой");
    await dialog.getByLabel("Вместимость").fill("10");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog.getByLabel("Название")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.locator("#classroom-name-error")).toHaveText("Аудитория с таким названием уже есть");
    await expect(dialog.getByLabel("Корпус")).toHaveValue("Другой");
    await dialog.getByRole("button", { name: "Отмена" }).click();
    await expect(dialog).toBeHidden();

    // Delete.
    await removeClassroom(page, name);
    await expect(page.getByRole("cell", { name, exact: true })).toHaveCount(0);
  } finally {
    await page.goto("/admin/classrooms");
    await removeClassroom(page, name);
  }
});

test("a demo classroom with lessons cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/classrooms");
  const name = await firstUsedRowName(page, 3);
  await page.getByRole("button", { name: `Удалить аудиторию «${name}»` }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить аудиторию?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
});

test("admin creates, edits and deletes a subject; duplicates are shown under the fields", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/curricula");
  await expect(page.getByRole("heading", { level: 2, name: "Дисциплины" })).toBeVisible();
  const name = "E2E Дисциплина";
  const removeSubject = async (title: string) => {
    const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: title, exact: true }) });
    if ((await row.count()) === 0) return;
    await row.getByRole("button", { name: `Удалить дисциплину «${title}»` }).click();
    await page.getByRole("alertdialog", { name: "Удалить дисциплину?" }).getByRole("button", { name: "Удалить" }).click();
    await expect(toast(page, "Дисциплина удалена")).toBeVisible();
  };
  try {
    await page.getByRole("button", { name: "Добавить дисциплину" }).click();
    let dialog = page.getByRole("dialog", { name: "Новая дисциплина" });
    await dialog.getByLabel("Название").fill(name);
    await dialog.getByLabel("Код").fill("e2e-1");
    await dialog.getByLabel("Зачётные единицы").fill("31");
    await dialog.getByLabel("Часы").fill("72");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog.locator("#subject-credits-error")).toHaveText("Зачётных единиц — от 1 до 30");
    await dialog.getByLabel("Зачётные единицы").fill("3");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Дисциплина добавлена")).toBeVisible();
    const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
    await expect(row.getByRole("cell", { name: "E2E-1", exact: true })).toBeVisible();

    // Edit hours.
    await row.getByRole("button", { name: `Изменить дисциплину «${name}»` }).click();
    dialog = page.getByRole("dialog", { name: "Изменить дисциплину" });
    await expect(dialog.getByLabel("Код")).toHaveValue("E2E-1");
    await expect(dialog.getByLabel("Часы")).toHaveValue("72");
    await dialog.getByLabel("Часы").fill("108");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Дисциплина сохранена")).toBeVisible();
    await expect(row.getByRole("cell", { name: "108", exact: true })).toBeVisible();

    // Duplicate name and code → errors under their fields.
    await page.getByRole("button", { name: "Добавить дисциплину" }).click();
    dialog = page.getByRole("dialog", { name: "Новая дисциплина" });
    await dialog.getByLabel("Название").fill(name);
    await dialog.getByLabel("Код").fill("e2e-2");
    await dialog.getByLabel("Зачётные единицы").fill("2");
    await dialog.getByLabel("Часы").fill("36");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog.locator("#subject-name-error")).toHaveText("Дисциплина с таким названием уже есть");
    await expect(dialog.getByLabel("Название")).toHaveAttribute("aria-invalid", "true");
    await dialog.getByLabel("Название").fill("E2E Другая");
    await dialog.getByLabel("Код").fill("e2e-1");
    await dialog.getByRole("button", { name: "Добавить" }).click();
    await expect(dialog.locator("#subject-code-error")).toHaveText("Дисциплина с таким кодом уже есть");
    await expect(dialog.getByLabel("Код")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByLabel("Часы")).toHaveValue("36");
    await dialog.getByRole("button", { name: "Отмена" }).click();
    await expect(dialog).toBeHidden();

    await removeSubject(name);
    await expect(page.getByRole("cell", { name, exact: true })).toHaveCount(0);
  } finally {
    await page.goto("/admin/curricula");
    await removeSubject(name);
  }
});

test("a demo subject used in curricula cannot be deleted", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/curricula");
  const name = await firstUsedRowName(page, 4);
  await page.getByRole("button", { name: `Удалить дисциплину «${name}»` }).click();
  const confirm = page.getByRole("alertdialog", { name: "Удалить дисциплину?" });
  await confirm.getByRole("button", { name: "Удалить" }).click();
  await expect(confirm.getByText("Нельзя удалить: есть связанные записи")).toBeVisible();
  await confirm.getByRole("button", { name: "Отмена" }).click();
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
});
