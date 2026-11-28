import { spawnSync } from "node:child_process";

function run(script: string, env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync("bun", [script], { stdio: "inherit", env });
  if (result.status !== 0) throw new Error(`e2e: ${script} failed (exit ${result.status})`);
}

/**
 * Rebuilds `smartuni_test` (migrations + admin scripts, i.e. resetTestDatabase()) and loads the demo seed.
 * Both run as bun child processes: Playwright loads this file as CommonJS, and the scripts use import.meta.
 */
export default function globalSetup(): void {
  run("scripts/db-test-reset.ts");
  run("prisma/seed.ts", {
    ...process.env,
    MIGRATE_DATABASE_URL: process.env.TEST_MIGRATE_DATABASE_URL,
    DATABASE_URL: process.env.TEST_DATABASE_URL,
  });
}
