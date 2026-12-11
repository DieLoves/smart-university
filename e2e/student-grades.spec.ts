import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// Демо-студент: в сводной таблице «Оценки и посещаемость» есть курс с оценками, а в кабинете —
// блоки «Сегодня» и «Ближайшие тесты» (с данными или с пустым состоянием).

test("student sees courses with grades and the richer cabinet", async ({ page }) => {
  await login(page, "student@smartuni.local");
  await expect(page).toHaveURL(/\/student$/);

  await expect(page.getByRole("heading", { level: 2, name: "Сегодня" })).toBeVisible();
  const exams = page.getByRole("region", { name: "Ближайшие тесты" });
  await expect(exams).toBeVisible();
  // Либо тест с кнопкой «Перейти», либо пустое состояние.
  await expect(exams.getByRole("link", { name: /^Перейти/ }).first().or(exams.getByText("Тестов пока нет"))).toBeVisible();

  await page.getByRole("link", { name: "Оценки и посещаемость", exact: true }).first().click();
  await expect(page).toHaveURL(/\/student\/grades$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Оценки и посещаемость");
  // Сводная таблица: строка — дисциплина, оценки цветными плашками, пропуски н/оп/у.
  const table = page.getByRole("table", { name: "Оценки и посещаемость" });
  await expect(table.getByRole("columnheader", { name: "Пропуски" })).toBeVisible();
  const row = table.getByRole("row").nth(1);
  await expect(row.getByRole("list", { name: /^Последние оценки/ }).getByRole("listitem").first()).toBeVisible();

  // Клик по дисциплине — вкладка оценок этого курса.
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/student\/courses\/\d+\?tab=grades$/);
  await expect(page.getByRole("tab", { name: "Оценки и посещаемость" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("table", { name: "Оценки и посещаемость" })).toBeVisible();
});
