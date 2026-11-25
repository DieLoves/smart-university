/**
 * Rebuilds the test database from scratch: creates it if missing, drops everything and
 * re-applies all Prisma migrations as the owner (no seeding), then applies db/admin/*.sql.
 * Used by `bun run db:test:reset` and by the Vitest globalSetup (tests/db/setup.ts).
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, escapeIdentifier } from "pg";
import { applyAdminScripts, assertOwnerUrl, loadDotEnv } from "./db-admin";
import { assertResettable, prismaMigrateReset } from "./prisma-reset";

function testMigrateUrl(): string {
  const url = process.env.TEST_MIGRATE_DATABASE_URL;
  if (!url) throw new Error("db-test-reset: TEST_MIGRATE_DATABASE_URL is not set");
  const db = new URL(url).pathname.slice(1);
  // This script destroys data: never let it touch anything but a *_test database.
  if (!db.endsWith("_test")) {
    throw new Error(`db-test-reset: refusing to reset "${db}" (name must end with _test)`);
  }
  assertResettable(url);
  assertOwnerUrl(url, "TEST_MIGRATE_DATABASE_URL");
  return url;
}

async function ensureDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const db = target.pathname.slice(1);
  const maintenance = new URL(url);
  maintenance.pathname = "/postgres";
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
    if (!rowCount) await client.query(`CREATE DATABASE ${escapeIdentifier(db)}`);
  } finally {
    await client.end();
  }
}

export async function resetTestDatabase({ quiet = false } = {}): Promise<void> {
  loadDotEnv();
  const url = testMigrateUrl();
  await ensureDatabase(url);
  prismaMigrateReset(url, { quiet });
  await applyAdminScripts(url);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  resetTestDatabase()
    .then(() => console.log("db-test-reset: test database is ready"))
    .catch((e: Error) => {
      console.error(e.message);
      process.exit(1);
    });
}
