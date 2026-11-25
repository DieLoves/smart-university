import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Plain `npx vitest` does not load .env; existing variables win over the file.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    fileParallelism: false,
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/db/setup.ts"],
    // Before every test file: the app's DATABASE_URL points at the test database.
    setupFiles: ["tests/setup-test-env.ts"],
  },
});
