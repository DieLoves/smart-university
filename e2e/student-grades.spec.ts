import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// Демо-студент: на «Оценки и посещаемость» есть хотя бы один курс с оценками, а в кабинете —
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
  const course = page.getByRole("group").filter({ has: page.getByRole("list", { name: /^Оценки:/ }) }).first();
  await expect(course).toBeVisible();
  await expect(course.getByRole("listitem").first()).toBeVisible();
  await expect(course.getByText("Пропуски:")).toBeVisible();
});
