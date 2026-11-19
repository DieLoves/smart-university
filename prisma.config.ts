import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 does not read .env itself; variables already set in the environment win
// (scripts/db-test-reset.ts points MIGRATE_DATABASE_URL at the test database).
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations run as the owner (su_owner); the app connects as su_app via DATABASE_URL.
  datasource: { url: process.env.MIGRATE_DATABASE_URL },
});
