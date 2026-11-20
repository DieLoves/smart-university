import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "demo12345";

async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти" }).click();
}

test("admin logs in and lands on /admin", async ({ page }) => {
  await login(page, "admin@smartuni.local");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Обзор");
  await expect(page.getByText("Ожидают активации").first()).toBeVisible();
});

test("teacher lands on /teacher", async ({ page }) => {
  await login(page, "teacher@smartuni.local");
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Обзор");
  await expect(page.getByText("Мои курсы").first()).toBeVisible();
});

test("student lands on /student", async ({ page }) => {
  await login(page, "student@smartuni.local");
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Кабинет");
  await expect(page.getByText("Средний балл").first()).toBeVisible();
});

test("student opening /admin is redirected to /student", async ({ page }) => {
  await login(page, "student@smartuni.local");
  await expect(page).toHaveURL(/\/student$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Кабинет");
});

test("wrong password shows русское сообщение «Неверный e-mail или пароль»", async ({ page }) => {
  await login(page, "admin@smartuni.local", "wrong-password");
  await expect(page.getByText("Неверный e-mail или пароль")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("logout returns to /login", async ({ page }) => {
  await login(page, "teacher@smartuni.local");
  await expect(page).toHaveURL(/\/teacher$/);
  await page.getByRole("button", { name: "Меню пользователя" }).click();
  await page.getByRole("menuitem", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // The session is gone: a protected page sends us back to the login form.
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/login$/);
});

test("pending account sees «Учётная запись ожидает активации администратором»", async ({ page }) => {
  await login(page, "new.student1@smartuni.local");
  await expect(page.getByText("Учётная запись ожидает активации администратором")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});
