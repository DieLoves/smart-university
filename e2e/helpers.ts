import { expect, type Page } from "@playwright/test";

/** Пароль всех демо-пользователей из prisma/seed.ts. */
export const DEMO_PASSWORD = "demo12345";

/** Заполняет форму входа и отправляет её; куда попадёт пользователь, проверяет сам тест. */
export async function login(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти" }).click();
}

/** Входит демо-администратором и ждёт кабинет /admin. */
export async function loginAsAdmin(page: Page) {
  await login(page, "admin@smartuni.local");
  await expect(page).toHaveURL(/\/admin$/);
}
