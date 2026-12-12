import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

// Teacher tests & exams: create a test in a demo course, build a question with three answers, publish it.
// An empty test must be refused by the database with its own text. The published test is copied into another
// group (0019): the copy is listed published. Self-cleaning: the test and its copies have no attempts, so they
// are deleted at the end (also when the scenario fails half-way).

const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("teacher creates a test, adds a single-choice question, publishes it; an empty test is refused", async ({ page }) => {
  const title = `E2E тест ${Date.now()}`;
  await login(page, "teacher@smartuni.local");
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(page.getByRole("link", { name: /Тесты и экзамены/ }).first()).toHaveAttribute("href", "/teacher/exams");

  let examUrl: string | undefined;
  try {
    // List → «Создать тест».
    await page.goto("/teacher/exams");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тесты и экзамены");
    await page.getByRole("button", { name: "Создать тест" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: "Курс" }).click();
    await page.getByRole("option").first().click();

    // An exam is strict: the window and the attempts become required.
    await dialog.getByRole("radio", { name: "Экзамен" }).click();
    await expect(dialog.getByText("Начало *")).toBeVisible();
    await expect(dialog.getByText("Попыток *")).toBeVisible();
    await dialog.getByRole("radio", { name: "Тест", exact: true }).click();
    await expect(dialog.getByText("Начало *")).toBeHidden();

    await dialog.getByLabel("Название").fill(title);
    await dialog.getByRole("button", { name: "Создать" }).click();

    // The builder of the new test.
    await expect(page).toHaveURL(/\/teacher\/exams\/\d+$/);
    examUrl = page.url();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText("Черновик: студенты тест не видят.")).toBeVisible();
    await expect(page.getByText("Вопросов пока нет")).toBeVisible();

    // Publishing an empty test: the database text appears in an alert, the status does not change.
    await page.getByRole("button", { name: "Опубликовать" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "нужен хотя бы один вопрос" })).toBeVisible();
    await expect(page.getByText("Черновик: студенты тест не видят.")).toBeVisible();

    // A single-choice question with three answers (the fourth blank row is dropped).
    await page.getByRole("button", { name: "Добавить вопрос" }).click();
    await dialog.getByLabel("Вопрос", { exact: true }).fill("Сколько будет 2 + 2?");
    await dialog.getByLabel("Вариант 1", { exact: true }).fill("3");
    await dialog.getByLabel("Вариант 2", { exact: true }).fill("4");
    await dialog.getByLabel("Вариант 3", { exact: true }).fill("5");
    await dialog.getByRole("radio", { name: "Верный ответ: вариант 2" }).click();
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Вопрос сохранён")).toBeVisible();

    const card = page.getByRole("listitem").filter({ hasText: "Сколько будет 2 + 2?" });
    await expect(card).toContainText("Один верный ответ");
    await expect(card.getByRole("listitem")).toHaveCount(3);
    await expect(card.getByRole("listitem").filter({ hasText: "Верный ответ: 4" })).toHaveCount(1);

    // Type «multiple» switches the marks to checkboxes.
    await card.getByRole("button", { name: "Изменить" }).click();
    await dialog.getByRole("radio", { name: "Несколько верных ответов" }).click();
    await expect(dialog.getByRole("checkbox", { name: "Верный ответ: вариант 2" })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Publish: badge «Опубликован».
    await page.getByRole("button", { name: "Опубликовать" }).click();
    await expect(toast(page, "Тест опубликован")).toBeVisible();
    // :visible — the cached list page may still sit hidden in the DOM with its own badges.
    await expect(page.locator("[data-slot=badge]:visible", { hasText: "Опубликован" })).toBeVisible();
    await expect(page.getByText("Тест виден студентам группы.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Снять с публикации" })).toBeEnabled();

    // A published test's questions are frozen (0015): read-only with a hint; unpublishing unlocks them.
    const frozenHint = page.getByText("Тест опубликован — чтобы изменить вопросы, снимите его с публикации");
    await expect(frozenHint).toBeVisible();
    await expect(page.getByRole("button", { name: "Добавить вопрос" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Изменить" })).toHaveCount(0);
    await page.getByRole("button", { name: "Снять с публикации" }).click();
    await expect(toast(page, "Публикация снята")).toBeVisible();
    await expect(frozenHint).toBeHidden();
    await expect(card.getByRole("button", { name: "Изменить" })).toBeVisible();
    await page.getByRole("button", { name: "Опубликовать" }).click();
    await expect(page.getByText("Тест виден студентам группы.")).toBeVisible();
    await expect(frozenHint).toBeVisible();

    // Copy into another group (0019): nothing chosen → a hint under the list; one course → one published copy.
    await page.getByRole("button", { name: "Копировать в группы" }).click();
    await dialog.getByRole("button", { name: "Копировать" }).click();
    await expect(dialog.getByText("Выберите хотя бы одну группу")).toBeVisible();
    await dialog.getByRole("checkbox").first().click();
    await dialog.getByRole("button", { name: "Копировать" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Создана 1 копия")).toBeVisible();

    // The list shows the test and its copy, both published; the results tab opens with a summary.
    await page.goto("/teacher/exams");
    const rows = page.getByRole("row").filter({ hasText: title }).locator("visible=true");
    await expect(rows).toHaveCount(2);
    for (const r of await rows.all()) await expect(r).toContainText("Опубликован");
    const row = rows.first();
    await expect(row).toContainText("Опубликован");
    await expect(row).toContainText("Тест");
    await page.goto(`${examUrl}?tab=results`);
    await expect(page.getByText("Доля сдавших")).toBeVisible();
    await expect(page.getByRole("table", { name: `Результаты: ${title}` })).toBeVisible();

    // Someone else's test.
    await page.goto("/teacher/exams/999999");
    await expect(page.getByText("Тест не найден")).toBeVisible();
  } finally {
    if (examUrl) {
      // The test and every copy of it: open each by its link in the list and delete it.
      for (let left = 3; left > 0; left--) {
        await page.goto("/teacher/exams");
        const link = page.getByRole("link", { name: title }).locator("visible=true").first();
        if ((await link.count()) === 0) break;
        await link.click();
        await expect(page).toHaveURL(/\/teacher\/exams\/\d+$/);
        if ((await page.getByRole("button", { name: "Удалить тест" }).count()) === 0) break;
        await page.getByRole("button", { name: "Удалить тест" }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
        await expect(page).toHaveURL(/\/teacher\/exams$/);
      }
      await expect(page.getByRole("link", { name: title }).locator("visible=true")).toHaveCount(0);
    }
  }
});
