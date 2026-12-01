import { defineConfig, devices } from "@playwright/test";

import { existsSync } from "node:fs";

// e2e пишет только в smartuni_test; не запускать вместе с `bun run test` (оба пересоздают эту БД).
// globalSetup пересоздаёт smartuni_test и заливает демо-сид; dev-сервер на порту 3100 смотрит в неё же.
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
  // next dev компилирует каждый маршрут при первом заходе (до ~40 с на тяжёлых страницах админки),
  // поэтому первый тест маршрута медленнее остальных: запас по времени, а не повторы.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `bun run dev --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      APP_URL: baseURL,
    },
    timeout: 180_000,
  },
});
