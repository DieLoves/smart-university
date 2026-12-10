import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

// /teacher/schedule and /student/schedule: read-only week grid of the signed-in user. The demo seed covers
// the current semester, so the current week has lessons; the week can be paged back and forth.

const grid = (page: Page) => page.getByRole("table", { name: /^Расписание на неделю/ });
const weekLabel = (page: Page) => page.getByRole("navigation", { name: "Неделя" }).locator("[data-slot=week-label]");

for (const { who, email, path, title, link } of [
  { who: "teacher", email: "teacher@smartuni.local", path: "/teacher/schedule", title: "Моё расписание", link: /Моё расписание/ },
  { who: "student", email: "student@smartuni.local", path: "/student/schedule", title: "Расписание", link: /^Расписание/ },
]) {
  test(`${who} sees own week and pages through weeks, read-only`, async ({ page }) => {
    await login(page, email);
    await expect(page).toHaveURL(new RegExp(`/${who}$`));
    await expect(page.getByRole("link", { name: link }).first()).toHaveAttribute("href", path);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);

    const cards = grid(page).locator("[data-slot=lesson-card]");
    await expect(cards.first()).toBeVisible();
    // Read-only: no lesson actions, no add button.
    await expect(page.getByRole("button", { name: /Добавить|Изменить|Удалить/ })).toHaveCount(0);

    const current = await weekLabel(page).innerText();
    await page.getByRole("link", { name: "Следующая неделя" }).first().click();
    await expect(page).toHaveURL(/\?week=\d{4}-\d{2}-\d{2}$/);
    await expect(weekLabel(page)).not.toHaveText(current);
    await page.getByRole("link", { name: "Предыдущая неделя" }).click();
    await expect(weekLabel(page)).toHaveText(current);
    await expect(cards.first()).toBeVisible();
  });
}
