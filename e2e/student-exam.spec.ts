import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

// Smoke «студент — сдать экзамен»: демо-студент проходит демо-тест «Входной тест» (без окна и без лимита
// попыток, вопросы QUESTION_BANKS[0] из src/server/seed-data.ts). Ответы сохраняются на каждое изменение,
// перезагрузка не теряет ни ответов, ни времени; «Завершить» с пустым вопросом спрашивает подтверждение;
// результат: 4 балла из 5 = 80 % («Сдано», проходной 60 %); строка в «Истории попыток».

/** Секунды по тексту таймера «19:52» / «1:02:05». */
async function timerSeconds(page: Page): Promise<number> {
  const text = (await page.getByRole("timer").textContent()) ?? "";
  return text
    .trim()
    .split(":")
    .reduce((acc, part) => acc * 60 + Number(part), 0);
}

const question = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

test("student takes a demo test: answers survive a reload, the timer keeps running, finish shows the result and history", async ({ page }) => {
  await login(page, "student@smartuni.local");
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole("link", { name: "Экзамены", exact: true }).first()).toHaveAttribute("href", "/student/exams");

  await page.goto("/student/exams");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Экзамены");
  const available = page.getByRole("table", { name: "Доступны сейчас" });
  const row = available.getByRole("row").filter({ hasText: "Входной тест" });
  await expect(row).toContainText("20 мин");
  await row.getByRole("button", { name: /^Начать/ }).click();

  await expect(page).toHaveURL(/\/student\/exams\/attempt\/\d+$/);
  const attemptUrl = page.url();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Входной тест");
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByText("Отвечено 0 из 4")).toBeVisible();

  // Один ответ — радиокнопки, несколько — флажки; после каждого изменения — «Сохранено».
  const q1 = question(page, "Какой оператор SQL выбирает строки из таблицы?");
  await q1.getByRole("radio", { name: "INSERT" }).click();
  await expect(q1.getByText("Сохранено")).toBeVisible();
  await q1.getByRole("radio", { name: "SELECT" }).click(); // замена выбора
  await expect(q1.getByRole("radio", { name: "SELECT" })).toBeChecked();
  await expect(q1.getByText("Сохранено")).toBeVisible();

  const q2 = question(page, "Какие из перечисленных — ограничения целостности?");
  for (const name of ["PRIMARY KEY", "FOREIGN KEY", "CHECK", "ORDER BY"]) {
    await q2.getByRole("checkbox", { name }).click();
    await expect(q2.getByRole("checkbox", { name })).toBeChecked();
  }
  await q2.getByRole("checkbox", { name: "ORDER BY" }).click(); // снять лишний
  await expect(q2.getByRole("checkbox", { name: "ORDER BY" })).not.toBeChecked();
  await expect(q2.getByText("Сохранено")).toBeVisible();

  const q3 = question(page, "Что делает ROLLBACK?");
  await q3.getByRole("radio", { name: "Отменяет транзакцию" }).click();
  await expect(q3.getByText("Сохранено")).toBeVisible();
  await expect(page.getByText("Отвечено 3 из 4")).toBeVisible();

  // Уход со страницы и «Назад»: Next показывает скрытую страницу попытки с прежними данными, а таймер
  // должен продолжать от настоящего дедлайна, а не от значения первой отрисовки.
  const beforeLeave = await timerSeconds(page);
  await page.getByRole("link", { name: "← Все экзамены" }).click();
  await expect(page).toHaveURL(/\/student\/exams$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Экзамены");
  await page.waitForTimeout(2500);
  await page.goBack();
  await expect(page).toHaveURL(attemptUrl);
  await expect(page.getByRole("timer")).toBeVisible();
  await page.waitForTimeout(1000); // один-два тика таймера; без poll: сброшенный таймер со временем тоже опустился бы
  expect(await timerSeconds(page)).toBeLessThan(beforeLeave - 1);
  await expect(question(page, "Что делает ROLLBACK?").getByRole("radio", { name: "Отменяет транзакцию" })).toBeChecked();

  // Перезагрузка: ответы на месте, таймер продолжает с серверного дедлайна, а не с 20:00.
  const before = await timerSeconds(page);
  expect(before).toBeLessThan(20 * 60);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(question(page, "Какой оператор SQL").getByRole("radio", { name: "SELECT" })).toBeChecked();
  await expect(question(page, "Какой оператор SQL").getByRole("radio", { name: "INSERT" })).not.toBeChecked();
  for (const name of ["PRIMARY KEY", "FOREIGN KEY", "CHECK"]) {
    await expect(question(page, "ограничения целостности").getByRole("checkbox", { name })).toBeChecked();
  }
  await expect(question(page, "ограничения целостности").getByRole("checkbox", { name: "ORDER BY" })).not.toBeChecked();
  await expect(question(page, "Что делает ROLLBACK?").getByRole("radio", { name: "Отменяет транзакцию" })).toBeChecked();
  const after = await timerSeconds(page);
  expect(after).toBeLessThan(before);
  expect(page.url()).toBe(attemptUrl);

  // Четвёртый вопрос без ответа: «Завершить» спрашивает подтверждение; «Вернуться» ничего не завершает.
  await page.getByRole("button", { name: "Завершить" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Без ответа 1 вопрос.");
  await confirm.getByRole("button", { name: "Вернуться к ответам" }).click();
  await expect(confirm).toBeHidden();
  await page.getByRole("button", { name: "Завершить" }).click();
  await confirm.getByRole("button", { name: "Завершить" }).click();

  // Результат: 1 + 2 + 1 из 5 баллов.
  await expect(page.getByRole("heading", { name: "Результат" })).toBeVisible();
  await expect(page.getByText("80 %", { exact: true })).toBeVisible();
  await expect(page.getByText("Сдано", { exact: true })).toBeVisible();
  await expect(page.locator("[data-slot=badge]", { hasText: "Завершена" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);

  // История попыток: свежая попытка — первой строкой.
  // Ссылка есть и в карточке результата, и в меню: обе ведут в историю.
  await page.getByRole("link", { name: "История попыток" }).locator("visible=true").last().click();
  await expect(page).toHaveURL(/\/student\/attempts$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("История попыток");
  const first = page.getByRole("table", { name: "История попыток" }).getByRole("row").nth(1);
  await expect(first).toContainText("Входной тест");
  await expect(first).toContainText("Завершена");
  await expect(first).toContainText("80");
  await expect(first).toContainText("Сдано");
  await expect(first.getByRole("cell").nth(2)).toHaveText("2"); // № попытки: первую сделал сид

  // Повторный заход на завершённую попытку — снова результат; чужая или несуществующая — «не найдена».
  await page.goto(attemptUrl);
  await expect(page.getByRole("heading", { name: "Результат" })).toBeVisible();
  await page.goto("/student/exams/attempt/999999");
  await expect(page.getByText("Попытка не найдена")).toBeVisible();
});
