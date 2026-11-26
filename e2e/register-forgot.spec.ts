import { expect, test } from "@playwright/test";

// Assignment F01 pages. These tests only read or submit forms that are rejected, so the demo data
// stays as it is. The successful registration and password reset change data; they are covered by
// tests/auth/service.test.ts on the server side and were checked by hand on the test database.

test("register: card number only for students, errors under fields, values survive", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Регистрация");
  await expect(page.getByLabel("№ студенческого билета")).toBeVisible();

  await page.getByRole("radio", { name: "Преподаватель" }).click();
  await expect(page.getByLabel("№ студенческого билета")).toHaveCount(0);
  await page.getByRole("radio", { name: "Студент" }).click();

  await page.getByLabel("Фамилия").fill("Иванов");
  await page.getByLabel("Имя", { exact: true }).fill("Пётр");
  await page.getByLabel("E-mail").fill("student@smartuni.local");
  await page.getByLabel("Пароль", { exact: true }).fill("password1");
  await page.getByLabel("Повторите пароль").fill("password2");
  await page.getByRole("button", { name: "Отправить заявку" }).click();

  const confirm = page.getByLabel("Повторите пароль");
  await expect(confirm).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#passwordConfirm-error")).toHaveText("Пароли не совпадают");
  await expect(confirm).toHaveAttribute("aria-describedby", "passwordConfirm-error");
  await expect(page.locator("#cardNo-error")).toHaveText("Укажите номер студенческого билета");
  await expect(page.getByLabel("Фамилия")).toHaveValue("Иванов");
  await expect(page.getByLabel("E-mail")).toHaveValue("student@smartuni.local");
});

test("register: an existing e-mail is reported under the e-mail field", async ({ page }) => {
  await page.goto("/register");
  await page.getByRole("radio", { name: "Преподаватель" }).click();
  await page.getByLabel("Фамилия").fill("Иванов");
  await page.getByLabel("Имя", { exact: true }).fill("Пётр");
  await page.getByLabel("E-mail").fill("teacher@smartuni.local");
  await page.getByLabel("Пароль", { exact: true }).fill("password1");
  await page.getByLabel("Повторите пароль").fill("password1");
  await page.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.locator("#email-error")).toHaveText("Этот e-mail уже зарегистрирован");
  await expect(page.getByLabel("E-mail")).toBeFocused();
});

test("forgot-password: an unknown e-mail gets the same answer and a way back", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("E-mail").fill("nobody-here@smartuni.local");
  await page.getByRole("button", { name: "Получить ссылку" }).click();
  await expect(
    page.getByText("Если такой e-mail зарегистрирован, ссылка для сброса пароля отправлена."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Ко входу" })).toHaveAttribute("href", "/login");
});

test("reset-password: mismatch under the second field, a bad link offers a new request", async ({ page }) => {
  await page.goto("/reset-password/not-a-real-token");
  await page.getByLabel("Новый пароль").fill("password1");
  await page.getByLabel("Повторите пароль").fill("password2");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect(page.locator("#passwordConfirm-error")).toHaveText("Пароли не совпадают");

  await page.getByLabel("Новый пароль").fill("password1");
  await page.getByLabel("Повторите пароль").fill("password1");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect(page.getByText("Ссылка недействительна или уже использована.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Запросить сброс заново" })).toHaveAttribute(
    "href",
    "/forgot-password",
  );
});
