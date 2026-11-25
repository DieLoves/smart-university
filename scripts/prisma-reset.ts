/**
 * The only place that runs `prisma migrate reset --force` for this project.
 *
 * Prisma refuses to reset a database when an AI agent invokes it unless
 * PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION is set. The user allowed agents to reset
 * ONLY the two local databases of this project, so the variable is set here, in the env
 * of the child process, and only for exactly those targets. Any other URL is refused
 * before Prisma starts. Never set the variable globally (.env, package.json, shell).
 *
 * Usage: bun scripts/prisma-reset.ts   → resets the dev database (MIGRATE_DATABASE_URL)
 */
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertOwnerUrl, loadDotEnv } from "./db-admin";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost"]);
// Docker publishes PostgreSQL on 5433 (default). A natively installed PostgreSQL (setup without
// Docker, docs/setup-without-docker.md) usually listens on 5432: SU_DB_PORT in .env says so.
const DEFAULT_PORT = "5433";
const ALLOWED_DATABASES = new Set(["smartuni", "smartuni_test"]);
// libpq/Prisma URL parameters that could redirect the connection elsewhere.
const REDIRECTING_PARAMS = ["host", "hostaddr", "port", "dbname", "service"];

const CONSENT =
  "User decision 2026-11-19 (relayed by the coordinator session): agents may reset only the local " +
  "databases smartuni_test and smartuni at 127.0.0.1 on the project port (SU_DB_PORT, default 5433)";

/** Returns the database name if the URL is one of the two local project databases; throws otherwise. */
export function assertResettable(
  url: string,
  allowedPort: string = process.env.SU_DB_PORT || DEFAULT_PORT,
): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("prisma-reset: refusing to reset: the database URL cannot be parsed");
  }
  const db = decodeURIComponent(u.pathname.slice(1));
  const redirect = REDIRECTING_PARAMS.find((p) => u.searchParams.has(p));
  if (
    !ALLOWED_HOSTS.has(u.hostname) ||
    u.port !== allowedPort ||
    !ALLOWED_DATABASES.has(db) ||
    redirect
  ) {
    throw new Error(
      `prisma-reset: refusing to reset ${u.hostname}:${u.port || "(default)"}/${db}` +
        (redirect ? ` (URL parameter "${redirect}" is not allowed)` : "") +
        ` — only smartuni or smartuni_test on 127.0.0.1/localhost:${allowedPort} may be reset`,
    );
  }
  return db;
}

/** Drops everything in the target database and re-applies all migrations (no seeding). */
export function prismaMigrateReset(url: string, { quiet = false } = {}): void {
  assertResettable(url);
  // The CLI entry point run by the current runtime (bun or node): node_modules/.bin/prisma is a
  // shell script and cannot be spawned directly on Windows.
  const prismaCli = join(root, "node_modules", "prisma", "build", "index.js");
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "reset", "--force"], {
    cwd: root,
    env: {
      ...process.env,
      // prisma.config.ts reads MIGRATE_DATABASE_URL.
      MIGRATE_DATABASE_URL: url,
      PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION: CONSENT,
    },
    encoding: "utf8",
    stdio: quiet ? "pipe" : "inherit",
  });
  if (result.status !== 0) {
    const output = quiet ? `\n${result.stdout ?? ""}${result.stderr ?? ""}` : "";
    throw new Error(`prisma-reset: prisma migrate reset failed${output}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    loadDotEnv();
    const url = process.env.MIGRATE_DATABASE_URL;
    if (!url) throw new Error("prisma-reset: MIGRATE_DATABASE_URL is not set");
    assertOwnerUrl(url);
    prismaMigrateReset(url);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
