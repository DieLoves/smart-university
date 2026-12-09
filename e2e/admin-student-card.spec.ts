import { expect, test, type Page } from "@playwright/test";

// /admin/students/[id] (assignment F02): tabs, transfer, status, archive and restore of the demo student
// SU-2026-10001. The test leaves him as it found him: same group, same status, not archived
// (the finally block puts everything back even when an assertion fails halfway).

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@smartuni.local");
  await page.getByLabel("Пароль").fill("demo12345");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

const CARD_NO = "SU-2026-10001";

async function openCard(page: Page) {
  await page.goto(`/admin/students?q=${CARD_NO}`);
  const row = page.getByRole("row").nth(1);
  await expect(row).toContainText(CARD_NO);
  await row.getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/students\/\d+$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
}

// Next keeps the previous route (the list) hidden in the DOM, so scope to the card's own header.
const cardHeader = (page: Page) => page.locator("main header").filter({ hasText: "Группа " });

/** «Группа ИВТ-21» in the header → «ИВТ-21». */
async function headerGroup(page: Page) {
  const text = await cardHeader(page).getByText(/^Группа /).first().textContent();
  return (text ?? "").replace(/^Группа /, "");
}

async function transferTo(page: Page, groupName: string) {
  await page.getByRole("button", { name: "Перевести в группу" }).click();
  const dialog = page.getByRole("dialog", { name: "Перевести в группу" });
  await dialog.getByRole("combobox", { name: "Новая группа" }).click();
  await page.getByRole("option", { name: groupName, exact: true }).click();
  await dialog.getByRole("button", { name: "Перевести" }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
}

test("admin walks the student card: tabs, transfer there and back, status, archive and restore", async ({ page }) => {
  await loginAsAdmin(page);
  await openCard(page);
  const cardUrl = page.url();
  const originalGroup = await headerGroup(page);
  const fullName = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  expect(originalGroup).not.toBe("");

  try {
    // Header: name, group, status badge; a student in the archive gets «В архиве», this one does not.
    await expect(cardHeader(page).getByText("Учится", { exact: true })).toBeVisible();
    await expect(cardHeader(page).getByText("В архиве", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Восстановить" })).toHaveCount(0);

    // Tabs: «Данные» first, arrow keys switch, the other two show their sections.
    const dataTab = page.getByRole("tab", { name: "Данные" });
    await expect(dataTab).toHaveAttribute("aria-selected", "true");
    const dataPanel = page.getByRole("tabpanel", { name: "Данные" });
    await expect(dataPanel.getByText(CARD_NO, { exact: true })).toBeVisible();
    await expect(dataPanel.getByText("Специальность", { exact: true })).toBeVisible();
    await dataTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Успеваемость" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Успеваемость" }).locator("p").getByText("Средний балл", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Долги" })).toBeVisible();
    await page.getByRole("tab", { name: "История" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "История изменений" })).toBeVisible();
    const transfers = page.getByRole("listitem").filter({ hasText: "Перевод:" });
    const before = await transfers.count();

    // Transfer without a group: the error is under the field; the current group is not in the list.
    await page.getByRole("button", { name: "Перевести в группу" }).click();
    let dialog = page.getByRole("dialog", { name: "Перевести в группу" });
    await dialog.getByRole("button", { name: "Перевести" }).click();
    await expect(dialog.locator("#transfer-groupId-error")).toHaveText("Выберите группу");
    await dialog.getByRole("combobox", { name: "Новая группа" }).click();
    const options = page.getByRole("option");
    await expect(options.first()).toBeVisible();
    const names = await options.allTextContents();
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain(originalGroup);
    const otherGroup = names[0];
    await options.first().click();
    await dialog.getByRole("button", { name: "Перевести" }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(toast(page, "Студент переведён")).toBeVisible({ timeout: 60_000 });
    await expect(cardHeader(page).getByText(`Группа ${otherGroup}`, { exact: true })).toBeVisible();

    // ...and back.
    await transferTo(page, originalGroup);
    await expect(cardHeader(page).getByText(`Группа ${originalGroup}`, { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "История" }).click();
    await expect(transfers).toHaveCount(before + 2);

    // Status: change and change back.
    await page.getByRole("button", { name: "Изменить статус" }).click();
    dialog = page.getByRole("dialog", { name: "Изменить статус" });
    await dialog.getByRole("combobox", { name: "Статус" }).click();
    await page.getByRole("option", { name: "Академ. отпуск", exact: true }).click();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(toast(page, "Статус изменён")).toBeVisible({ timeout: 60_000 });
    await expect(cardHeader(page).getByText("Академ. отпуск", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Изменить статус" }).click();
    dialog = page.getByRole("dialog", { name: "Изменить статус" });
    await dialog.getByRole("combobox", { name: "Статус" }).click();
    await page.getByRole("option", { name: "Учится", exact: true }).click();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(cardHeader(page).getByText("Учится", { exact: true })).toBeVisible();

    // Archive: the first archive revalidates routes that are not compiled yet in dev, hence the longer wait. Asks for confirmation; Cancel changes nothing; then only «Восстановить» remains.
    await page.getByRole("button", { name: "В архив" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Отправить в архив?" });
    await confirm.getByRole("button", { name: "Отмена" }).click();
    await expect(confirm).toBeHidden({ timeout: 60_000 });
    await expect(cardHeader(page).getByText("В архиве", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "В архив" }).click();
    await page.getByRole("alertdialog", { name: "Отправить в архив?" }).getByRole("button", { name: "В архив" }).click();
    await expect(toast(page, "Студент отправлен в архив")).toBeVisible({ timeout: 60_000 });
    await expect(cardHeader(page).getByText("В архиве", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Восстановить" })).toBeVisible();
    for (const name of ["Перевести в группу", "Изменить статус", "В архив"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    }

    // The list without the «Архив» filter does not show him.
    await page.goto(`/admin/students?q=${CARD_NO}`);
    await expect(page.getByRole("heading", { level: 1, name: "Студенты" })).toBeVisible();
    await expect(page.getByRole("cell", { name: CARD_NO, exact: true })).toHaveCount(0);

    // Restore.
    await page.goto(cardUrl);
    await expect(page.getByRole("heading", { level: 1, name: fullName })).toBeVisible();
    await page.getByRole("button", { name: "Восстановить" }).click();
    await page.getByRole("alertdialog", { name: "Восстановить студента?" }).getByRole("button", { name: "Восстановить" }).click();
    await expect(toast(page, "Студент восстановлен")).toBeVisible({ timeout: 60_000 });
    await expect(cardHeader(page).getByText("В архиве", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "В архив" })).toBeVisible();
  } finally {
    // Put the demo student back: restore, original group, «Учится».
    await page.goto(cardUrl);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (await page.getByRole("button", { name: "Восстановить" }).isVisible()) {
      await page.getByRole("button", { name: "Восстановить" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Восстановить" }).click();
      await expect(page.getByRole("button", { name: "В архив" })).toBeVisible();
    }
    if ((await headerGroup(page)) !== originalGroup) await transferTo(page, originalGroup);
    if (!(await cardHeader(page).getByText("Учится", { exact: true }).isVisible())) {
      await page.getByRole("button", { name: "Изменить статус" }).click();
      const dialog = page.getByRole("dialog", { name: "Изменить статус" });
      await dialog.getByRole("combobox", { name: "Статус" }).click();
      await page.getByRole("option", { name: "Учится", exact: true }).click();
      await dialog.getByRole("button", { name: "Сохранить" }).click();
      await expect(dialog).toBeHidden({ timeout: 60_000 });
    }
  }
});

test("the card edit dialog is the student dialog with the data filled in", async ({ page }) => {
  await loginAsAdmin(page);
  await openCard(page);
  await page.getByRole("button", { name: "Изменить", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Изменить студента" });
  await expect(dialog.getByLabel("Номер студбилета")).toHaveValue(CARD_NO);
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
});
