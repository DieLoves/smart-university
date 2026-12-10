import { expect, test, type Page } from "@playwright/test";
import { loginAsAdmin } from "./helpers";

// /admin/schedule (assignment F05): the week grid of a group / teacher / room, all in the URL; add a lesson
// into a slot where the teacher is busy (the database refuses, the form keeps the input), then into a free
// slot, move it to the next pair and delete it. Self-cleaning. The demo seed has lessons on weekdays of
// the current semester only, so the Saturday of the shown week is free for everyone.

const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const grid = (page: Page) => page.getByRole("table", { name: /^Расписание на неделю/ });
const cards = (page: Page) => grid(page).locator("[data-slot=lesson-card]");
const weekLabel = (page: Page) => page.getByRole("navigation", { name: "Неделя" }).locator("[data-slot=week-label]");
const pairRow = (page: Page, n: number) =>
  grid(page)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${n} пара`) }) });

/** Saturday of the week of a YYYY-MM-DD date (weeks start on Monday). */
function saturdayOf(date: string): string {
  const ms = Date.parse(`${date}T00:00:00Z`);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7;
  return new Date(ms + (5 - weekday) * 86_400_000).toISOString().slice(0, 10);
}

test("admin switches the schedule between group, teacher and room and pages through weeks", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page.getByRole("link", { name: /Расписание/ }).first()).toHaveAttribute("href", "/admin/schedule");
  await page.goto("/admin/schedule");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Расписание");

  // No id: the first group, its lessons of the current week.
  await expect(page.getByRole("tab", { name: "Группа" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("combobox", { name: "Группа" })).not.toBeEmpty();
  await expect(cards(page).first()).toBeVisible();
  const currentWeek = await weekLabel(page).innerText();

  // ?week=garbage → the current week.
  await page.goto("/admin/schedule?week=abc");
  await expect(weekLabel(page)).toHaveText(currentWeek);

  // Teacher view, then another teacher: both in the URL; the week survives.
  await page.getByRole("link", { name: "Следующая неделя" }).click();
  await expect(page).toHaveURL(/\?week=\d{4}-\d{2}-\d{2}$/);
  await expect(weekLabel(page)).not.toHaveText(currentWeek);
  await page.getByRole("tab", { name: "Преподаватель" }).click();
  await expect(page).toHaveURL(/\?week=[\d-]+&view=teacher$/);
  await page.getByRole("combobox", { name: "Преподаватель" }).click();
  await expect(page.getByRole("option").nth(1)).toBeVisible();
  await page.getByRole("option").nth(1).click();
  await expect(page).toHaveURL(/view=teacher&id=\d+/);
  await expect(page).toHaveURL(/week=/);

  // «Сегодня» drops the week, keeps the view and the teacher.
  await page.getByRole("link", { name: "Сегодня" }).click();
  await expect(page).toHaveURL(/\/admin\/schedule\?view=teacher&id=\d+$/);
  await expect(weekLabel(page)).toHaveText(currentWeek);

  // Room view: the card names the group and the teacher.
  await page.getByRole("tab", { name: "Аудитория" }).click();
  await expect(page).toHaveURL(/\?view=room$/);
  await expect(page.getByRole("combobox", { name: "Аудитория" })).not.toBeEmpty();
});

test("admin adds a lesson into a busy slot, then a free one, moves it and deletes it", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/schedule");

  // Pick a demo group (not the default first one) of the current week.
  await page.getByRole("combobox", { name: "Группа" }).click();
  await expect(page.getByRole("option").nth(1)).toBeVisible();
  await page.getByRole("option").nth(1).click();
  await expect(page).toHaveURL(/\?id=\d+$/);
  const scheduleUrl = page.url();
  const groupName = (await page.getByRole("combobox", { name: "Группа" }).innerText()).trim();
  await expect(cards(page).first()).toBeVisible();

  // An existing lesson of the group: subject and teacher from its card, date and pair from its edit form.
  const busy = cards(page).first();
  const subject = (await busy.locator("p").nth(0).innerText()).trim();
  const teacher = (await busy.locator("p").nth(1).innerText()).split(" · ")[0].trim();
  await busy.getByRole("button", { name: /^Изменить занятие/ }).click();
  const editBusy = page.getByRole("dialog", { name: "Изменить занятие" });
  const busyDate = await editBusy.getByLabel("Дата").inputValue();
  const busyPair = (await editBusy.getByRole("combobox", { name: "Пара" }).innerText()).trim();
  await editBusy.getByRole("button", { name: "Отмена" }).click();
  await expect(editBusy).toBeHidden();

  const topic = `E2E занятие ${Date.now()}`;
  const saturday = saturdayOf(busyDate);
  const created = () => cards(page).filter({ hasText: topic });

  try {
    await page.getByRole("button", { name: "Добавить занятие" }).click();
    const dialog = page.getByRole("dialog", { name: "Новое занятие" });
    await dialog.getByRole("combobox", { name: "Курс" }).click();
    await page.getByRole("option", { name: `${subject} · ${groupName} · ${teacher}`, exact: true }).click();
    await dialog.getByRole("combobox", { name: "Аудитория" }).click();
    await expect(page.getByRole("option").first()).toBeVisible();
    await page.getByRole("option").first().click();
    await dialog.getByLabel("Дата").fill(busyDate);
    await dialog.getByRole("combobox", { name: "Пара" }).click();
    await page.getByRole("option", { name: busyPair, exact: true }).click();
    await dialog.getByLabel("Тема").fill(topic);

    // The teacher already has this very lesson then: the database refuses, the input stays.
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("преподаватель занят");
    await expect(dialog.getByLabel("Тема")).toHaveValue(topic);
    await expect(dialog.getByLabel("Дата")).toHaveValue(busyDate);
    await expect(dialog.getByRole("combobox", { name: "Курс" })).toContainText(`${subject} · ${groupName} · ${teacher}`);

    // Saturday, 1st pair: free. The Saturday column appears with the new card.
    await dialog.getByLabel("Дата").fill(saturday);
    await dialog.getByRole("combobox", { name: "Пара" }).click();
    await page.getByRole("option", { name: /^1 пара/ }).click();
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Занятие добавлено")).toBeVisible();
    await expect(created()).toHaveCount(1);
    await expect(grid(page).getByRole("columnheader", { name: /^Сб/ })).toBeVisible();
    await expect(pairRow(page, 1)).toContainText(topic);

    // Move it to the next pair.
    await created().getByRole("button", { name: /^Изменить занятие/ }).click();
    const edit = page.getByRole("dialog", { name: "Изменить занятие" });
    await expect(edit.getByLabel("Дата")).toHaveValue(saturday);
    await expect(edit.getByLabel("Тема")).toHaveValue(topic);
    await edit.getByRole("combobox", { name: "Пара" }).click();
    await page.getByRole("option", { name: /^2 пара/ }).click();
    await edit.getByRole("button", { name: "Сохранить" }).click();
    await expect(edit).toBeHidden();
    await expect(toast(page, "Занятие сохранено")).toBeVisible();
    await expect(pairRow(page, 2)).toContainText(topic);
    await expect(pairRow(page, 1)).not.toContainText(topic);

    // Delete it: the Saturday column goes away with the only Saturday lesson.
    await created().getByRole("button", { name: /^Удалить занятие/ }).click();
    const confirm = page.getByRole("alertdialog", { name: "Удалить занятие?" });
    await confirm.getByRole("button", { name: "Удалить" }).click();
    await expect(confirm).toBeHidden();
    await expect(toast(page, "Занятие удалено")).toBeVisible();
    await expect(created()).toHaveCount(0);
    await expect(grid(page).getByRole("columnheader", { name: /^Сб/ })).toHaveCount(0);
  } finally {
    // A failure in the middle must not leave the created lesson behind.
    await page.goto(scheduleUrl);
    await expect(cards(page).first()).toBeVisible();
    if ((await created().count()) > 0) {
      await created().getByRole("button", { name: /^Удалить занятие/ }).click();
      await page.getByRole("alertdialog", { name: "Удалить занятие?" }).getByRole("button", { name: "Удалить" }).click();
      await expect(created()).toHaveCount(0);
    }
  }
});
