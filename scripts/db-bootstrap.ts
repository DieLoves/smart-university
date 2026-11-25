/**
 * First-time setup of an already installed PostgreSQL (no Docker), e.g. on a Windows laptop.
 * Does what the Docker image does on a fresh volume:
 *   - creates the owner role su_owner (LOGIN SUPERUSER, password SU_OWNER_PASSWORD);
 *   - creates the databases smartuni and smartuni_test owned by su_owner.
 * Idempotent: an existing role only gets its password refreshed, existing databases are kept.
 *
 * Connects with PG_SUPERUSER_URL from .env — the superuser chosen when PostgreSQL was installed,
 * e.g. postgresql://postgres:<password>@127.0.0.1:5432/postgres. Only local servers are accepted.
 *
 * Usage: bun run db:bootstrap   (then bun run db:migrate && bun run db:seed)
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, escapeIdentifier } from "pg";
import { loadDotEnv } from "./db-admin";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const OWNER = "su_owner";
const DATABASES = ["smartuni", "smartuni_test"];

export function assertLocalSuperuserUrl(url: string | undefined): string {
  if (!url) {
    throw new Error(
      "db-bootstrap: в .env не задан PG_SUPERUSER_URL — строка подключения суперпользователя " +
        "PostgreSQL, например postgresql://postgres:ПАРОЛЬ@127.0.0.1:5432/postgres",
    );
  }
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("db-bootstrap: PG_SUPERUSER_URL не разбирается как адрес базы");
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`db-bootstrap: настраивается только локальный PostgreSQL, а не ${host}`);
  }
  return url;
}

async function main() {
  loadDotEnv();
  const url = assertLocalSuperuserUrl(process.env.PG_SUPERUSER_URL);
  const ownerPassword = process.env.SU_OWNER_PASSWORD;
  if (!ownerPassword) throw new Error("db-bootstrap: в .env не задан SU_OWNER_PASSWORD");

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ server_version: string }>("SHOW server_version");
    console.log(`db-bootstrap: PostgreSQL ${rows[0].server_version}`);

    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [OWNER]);
    const verb = role.rowCount ? "ALTER" : "CREATE";
    await client.query(
      `${verb} ROLE ${escapeIdentifier(OWNER)} WITH LOGIN SUPERUSER PASSWORD ${client.escapeLiteral(ownerPassword)}`,
    );
    console.log(`db-bootstrap: роль ${OWNER} ${role.rowCount ? "обновлена" : "создана"}`);

    for (const db of DATABASES) {
      const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
      if (exists.rowCount) {
        console.log(`db-bootstrap: база ${db} уже есть`);
        continue;
      }
      await client.query(
        `CREATE DATABASE ${escapeIdentifier(db)} OWNER ${escapeIdentifier(OWNER)} ENCODING 'UTF8' TEMPLATE template0`,
      );
      console.log(`db-bootstrap: база ${db} создана`);
    }
  } finally {
    await client.end();
  }
  console.log("db-bootstrap: готово, дальше bun run db:migrate и bun run db:seed");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}
