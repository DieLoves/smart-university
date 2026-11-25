/**
 * Applies db/admin/*.sql (roles, grants, …) in file-name order through the pg client
 * (psql is not required). The files keep psql-style variables such as :'su_app_password'
 * so they also run in psql; here each :'name' becomes a safely quoted literal taken from
 * the environment variable NAME (su_app_password → SU_APP_PASSWORD).
 *
 * Usage: bun scripts/db-admin.ts          → MIGRATE_DATABASE_URL (dev database)
 *        bun scripts/db-admin.ts --test   → TEST_MIGRATE_DATABASE_URL
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const adminDir = join(root, "db", "admin");

/** :'name' that is not part of a ::cast. */
const PSQL_VARIABLE = /(?<!:):'([A-Za-z_][A-Za-z0-9_]*)'/g;

export function substituteVariables(
  sql: string,
  quote: (value: string) => string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const missing = new Set<string>();
  const out = sql.replace(PSQL_VARIABLE, (_, name: string) => {
    const value = env[name.toUpperCase()];
    if (value === undefined || value === "") {
      missing.add(name.toUpperCase());
      return "NULL";
    }
    return quote(value);
  });
  if (missing.size > 0) {
    throw new Error(`db-admin: environment variables are not set: ${[...missing].join(", ")}`);
  }
  return out;
}

/** Personal teacher logins t_*: SU_T_<LOGIN>_PASSWORD. */
const TEACHER_PASSWORD = /^SU_T_[A-Z0-9_]+_PASSWORD$/;

/**
 * A shared password would let one teacher login connect as another (03_teacher_logins.sql), so
 * every set SU_T_*_PASSWORD must be different.
 */
export function assertDistinctTeacherPasswords(
  env: Record<string, string | undefined> = process.env,
): void {
  const byValue = new Map<string, string[]>();
  for (const [name, value] of Object.entries(env)) {
    if (!TEACHER_PASSWORD.test(name) || !value) continue;
    byValue.set(value, [...(byValue.get(value) ?? []), name]);
  }
  const clash = [...byValue.values()].find((names) => names.length > 1);
  if (clash) {
    throw new Error(
      `db-admin: пароли логинов преподавателей должны различаться: ${clash.sort().join(", ")} совпадают`,
    );
  }
}

/**
 * The SQL rules exempt exactly the owner role su_owner (triggers WHEN current_user <> 'su_owner',
 * SECURITY DEFINER functions run as their owner). Migrations, db/admin scripts and the seed must
 * therefore connect as su_owner: run as another superuser (e.g. postgres on a native install) they
 * create objects owned by that role and the seed then fails on SU_FORBIDDEN / SU_NOT_COURSE_TEACHER.
 */
export const OWNER_ROLE = "su_owner";

export function assertOwnerUrl(url: string, varName = "MIGRATE_DATABASE_URL"): void {
  let user = "";
  try {
    user = decodeURIComponent(new URL(url).username);
  } catch {
    throw new Error(`${varName} не разбирается как адрес базы`);
  }
  if (user !== OWNER_ROLE) {
    throw new Error(
      `${varName} должен подключаться как ${OWNER_ROLE}, а не «${user || "(не указан)"}». ` +
        `Верните пользователя и пароль из .env.example (менять нужно только порт) и выполните bun run db:reset`,
    );
  }
}

/** Objects created by another role (e.g. migrations once run as postgres) break the owner exemptions. */
export async function assertSchemaOwnedByOwner(client: Client): Promise<void> {
  const { rows } = await client.query<{ owner: string }>(
    "SELECT pg_get_userbyid(proowner) AS owner FROM pg_proc WHERE proname = 'sp_finish_attempt'",
  );
  if (rows.length > 0 && rows[0].owner !== OWNER_ROLE) {
    throw new Error(
      `таблицы и функции базы созданы пользователем «${rows[0].owner}», а не ${OWNER_ROLE} ` +
        `(миграции запускались не под тем пользователем). Пересоздайте базу: bun run db:reset`,
    );
  }
}

export async function applyAdminScripts(connectionString: string): Promise<string[]> {
  assertDistinctTeacherPasswords();
  const files = readdirSync(adminDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    for (const file of files) {
      const raw = readFileSync(join(adminDir, file), "utf8");
      const sql = substituteVariables(raw, (v) => client.escapeLiteral(v));
      try {
        await client.query(sql);
      } catch (e) {
        throw new Error(`db-admin: ${file} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
  return files;
}

export function loadDotEnv(): void {
  const envFile = join(root, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

async function main() {
  loadDotEnv();
  const varName = process.argv.includes("--test")
    ? "TEST_MIGRATE_DATABASE_URL"
    : "MIGRATE_DATABASE_URL";
  const url = process.env[varName];
  if (!url) throw new Error(`db-admin: ${varName} is not set`);
  assertOwnerUrl(url, varName);
  // `db:migrate` runs this first with --check-owner, before prisma migrate deploy.
  if (process.argv.includes("--check-owner")) return;
  const files = await applyAdminScripts(url);
  const db = new URL(url).pathname.slice(1);
  console.log(`db-admin: applied ${files.join(", ")} to "${db}"`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}
