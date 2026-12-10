import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

// Teacher pages: courses, a course roster and the gradebook (smoke scenario of the spec «препод — оценка в
// журнале»). The demo seed marks attendance for every started lesson, so a truly empty cell exists only for
// lessons later today; when there is none, the test takes a cell without a grade and gives its attendance
// back at the end. Self-cleaning.

const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const grid = (page: Page) => page.getByRole("table", { name: /^Журнал:/ });

async function loginAsTeacher(page: Page) {
  await login(page, "teacher@smartuni.local");
  await expect(page).toHaveURL(/\/teacher$/);
}

test("teacher opens courses, a roster and the gradebook; the name column stays put on a phone", async ({ page }) => {
  await loginAsTeacher(page);
  await expect(page.getByRole("link", { name: /Курсы и студенты/ }).first()).toHaveAttribute("href", "/teacher/courses");
  await expect(page.getByRole("link", { name: /^Журнал$/ }).first()).toHaveAttribute("href", "/teacher/gradebook");

  // Dashboard course → its gradebook.
  await page.getByRole("link", { name: /^Журнал: / }).first().click();
  await expect(page).toHaveURL(/\/teacher\/gradebook\?course=\d+$/);
  await expect(grid(page)).toBeVisible();

  // Courses: table with links to the gradebook and the roster.
  await page.goto("/teacher/courses");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Курсы и студенты");
  const courses = page.getByRole("table", { name: "Мои курсы" });
  await expect(courses.getByRole("row").nth(1)).toBeVisible();
  await courses.getByRole("link", { name: /^Студенты: / }).first().click();
  await expect(page).toHaveURL(/\/teacher\/courses\/\d+$/);
  await expect(page.getByRole("table", { name: /^Студенты: / }).getByRole("row").nth(1)).toBeVisible();
  await page.getByRole("link", { name: "Открыть журнал" }).click();
  await expect(page).toHaveURL(/\/teacher\/gradebook\?course=\d+$/);
  await expect(grid(page)).toBeVisible();

  // A course that is not the teacher's.
  await page.goto("/teacher/courses/999999");
  await expect(page.getByText("Курс не найден")).toBeVisible();
  await page.goto("/teacher/gradebook?course=999999");
  await expect(page.getByText("Курс не найден")).toBeVisible();

  // 390 px: the table scrolls sideways inside its box, the page does not; the name column is sticky.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/teacher/gradebook");
  const scroller = grid(page).locator("xpath=..");
  await expect(grid(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const firstName = grid(page).locator("tbody tr").first().getByRole("rowheader");
  const before = (await firstName.boundingBox())!.x;
  await scroller.evaluate((el) => el.scrollBy({ left: 600 }));
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(Math.abs((await firstName.boundingBox())!.x - before)).toBeLessThan(1);
});

/** What the cell label says about attendance → the radio that sets it. */
const ATTENDANCE_RADIO: Record<string, string> = {
  "не отмечено": "Не отмечено",
  был: "Был",
  "не был": "Нет (н)",
  опоздал: "Опоздал (оп)",
  "уважительная причина": "Уважит. (у)",
};

test("teacher puts 4 and «оп» into a cell: toast, the cell and the average update, history shows it", async ({ page }) => {
  await loginAsTeacher(page);
  await page.goto("/teacher/gradebook");
  await expect(grid(page)).toBeVisible();
  const url = page.url();

  // Pick a student whose average is far from 4 (so a new 4 must move it) and a cell of theirs without a
  // grade and comment, empty if possible.
  const rows = await grid(page)
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => ({
        avg: tr.querySelector("[data-slot=student-avg]")?.textContent?.trim() ?? "",
        cells: [...tr.querySelectorAll("td button")]
          .map((b) => b.getAttribute("aria-label") ?? "")
          .filter((label) => label.includes(": без оценки, ") && !label.endsWith("есть комментарий")),
      })),
    );
  const distance = (avg: string) => (avg === "—" ? 5 : Math.abs(Number(avg.replace(",", ".")) - 4));
  const candidates = rows
    .filter((r) => r.cells.length > 0 && distance(r.avg) >= 0.3)
    .map((r) => ({ ...r, empty: r.cells.find((l) => l.endsWith("не отмечено")) }))
    .sort((a, b) => Number(!!b.empty) - Number(!!a.empty) || distance(b.avg) - distance(a.avg));
  expect(candidates.length, "a student with an average far from 4 and a cell without a grade").toBeGreaterThan(0);
  const target = candidates[0];
  const originalLabel = target.empty ?? target.cells[0];
  const [prefix, originalAttendance] = originalLabel.split(": без оценки, ");
  const filledLabel = `${prefix}: оценка 4, опоздал`;
  const shortName = prefix.split(", ")[0];
  const escaped = shortName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const row = grid(page).getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${escaped}`) }) });
  const avg = row.locator("[data-slot=student-avg]");
  await expect(avg).toHaveText(target.avg);

  const cell = (label: string) => grid(page).getByRole("button", { name: label, exact: true });

  async function setCell(from: string, attendance: string, grade: RegExp | string) {
    await cell(from).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: attendance, exact: true }).click();
    await dialog.getByRole("radio", { name: grade, exact: typeof grade === "string" }).click();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Сохранено").last()).toBeVisible();
  }

  try {
    await cell(originalLabel).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: ATTENDANCE_RADIO[originalAttendance], exact: true })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: /без оценки/ })).toBeChecked();
    // With neither a grade nor attendance the comment has nowhere to be stored: the field is off.
    await dialog.getByRole("radio", { name: "Не отмечено", exact: true }).click();
    await expect(dialog.getByLabel("Комментарий")).toBeDisabled();
    await expect(dialog).toContainText("без них комментарий не сохраняется");
    await dialog.getByRole("radio", { name: "Опоздал (оп)", exact: true }).click();
    await dialog.getByRole("radio", { name: "4", exact: true }).click();
    await expect(dialog.getByLabel("Комментарий")).toBeEnabled();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Сохранено")).toBeVisible();

    // The cell shows 4 and «оп»; the student's average is recalculated.
    await expect(cell(filledLabel)).toBeVisible();
    await expect(cell(filledLabel)).toContainText("4");
    await expect(cell(filledLabel)).toContainText("оп");
    await expect(avg).not.toHaveText(target.avg);

    // History tab of the same cell.
    await cell(filledLabel).click();
    await dialog.getByRole("tab", { name: "История" }).click();
    const history = dialog.getByRole("list", { name: "История изменений" });
    await expect(history).toContainText("Оценка выставлена: 4");
    await expect(history).toContainText(/Посещаемость( отмечена: оп|: .+ → оп)/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Back to how it was: «—» and the original attendance («Не отмечено» for an empty cell).
    await setCell(filledLabel, ATTENDANCE_RADIO[originalAttendance], /без оценки/);
    await expect(cell(originalLabel)).toBeVisible();
    await expect(avg).toHaveText(target.avg);
  } finally {
    // A failure in the middle must not leave the 4 behind.
    await page.goto(url);
    await expect(grid(page)).toBeVisible();
    if ((await cell(filledLabel).count()) > 0) {
      await setCell(filledLabel, ATTENDANCE_RADIO[originalAttendance], /без оценки/);
      await expect(cell(originalLabel)).toBeVisible();
    }
  }
});
