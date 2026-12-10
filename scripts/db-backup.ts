/**
 * Backup of the development database: pg_dump -Fc → backups/smartuni-YYYYMMDD.dump.
 * Connects with MIGRATE_DATABASE_URL (su_owner). Passwords are never printed.
 *
 * Usage: bun run db:backup
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "./db-admin";
import { backupFileName, detectMode, parseTarget, runTool } from "./lib/pg-tools";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function main() {
  loadDotEnv();
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("db-backup: MIGRATE_DATABASE_URL is not set");
  const target = parseTarget(url);
  const mode = detectMode();

  const dir = join(root, "backups");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, backupFileName(target.database));
  const tmp = `${file}.part`;

  console.log(`db-backup: ${target.database} (${mode}) → ${file}`);
  const r = runTool(mode, "pg_dump", ["-Fc", "--no-password", "-d", target.database], target);
  if (r.code !== 0) throw new Error(`db-backup: pg_dump завершился с кодом ${r.code}: ${r.stderr.trim()}`);
  writeFileSync(tmp, r.stdout);

  // Sanity check: pg_restore must be able to read the table of contents.
  const list = runTool(mode, "pg_restore", ["--list"], target, { stdinFile: tmp });
  if (list.code !== 0) throw new Error(`db-backup: файл не читается pg_restore: ${list.stderr.trim()}`);
  renameSync(tmp, file);

  const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
  const kb = (statSync(file).size / 1024).toFixed(0);
  console.log(`db-backup: готово, ${kb} КБ, sha256 ${sha.slice(0, 16)}…`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
