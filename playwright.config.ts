import { defineConfig, devices } from "@playwright/test";

import { existsSync } from "node:fs";

// e2e пишет только в smartuni_test; не запускать вместе с `bun run test` (оба пересоздают эту БД).
// globalSetup пересоздаёт smartuni_test и заливает демо-сид; сервер на порту 3100 смотрит в неё же.
if (existsSync(".env")) process.loadEnvFile(".env");
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  // Сервер — боевая сборка (next build + next start): маршруты уже скомпилированы, поэтому первый заход
  // не медленнее остальных и обычных таймаутов хватает. (next dev компилировал маршрут при первом
  // заходе — до ~40 с — и тесты приходилось растягивать.)
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Сборка идёт с тем же env (БД smartuni_test): страницы читают БД уже при сборке.
    command: `bun run build && bun run start --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      APP_URL: baseURL,
    },
    // Сборка + запуск: холодная сборка занимает минуты.
    timeout: 600_000,
  },
});
