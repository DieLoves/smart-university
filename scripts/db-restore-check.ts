/**
 * Restore check: restores a dump into a scratch database smartuni_restore and compares row counts
 * of every public table (plus the number of indexes, triggers, views, routines, constraints) with
 * the source database. Prints OK or FAIL; exit code 1 on FAIL.
 * Connects with MIGRATE_DATABASE_URL (su_owner, superuser: it creates and drops databases).
 *
 * Usage: bun run db:restore:check [backups/file.dump] [--keep]
 *   no file → the newest backups/*.dump; --keep leaves smartuni_restore in place for inspection.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "./db-admin";
import {
  FINGERPRINT_SQL, compareFingerprints, detectMode, parseFingerprint, parseTarget, runPsql,
  runTool, withDatabase,
} from "./lib/pg-tools";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const RESTORE_DB = "smartuni_restore";

export function newestDump(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir)
    .filter((f) => f.endsWith(".dump"))
    .map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

function main(): boolean {
  loadDotEnv();
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("db-restore-check: MIGRATE_DATABASE_URL is not set");
  const source = parseTarget(url);
  if (source.database === RESTORE_DB) throw new Error(`db-restore-check: источник не может быть ${RESTORE_DB}`);
  const keep = process.argv.includes("--keep");
  const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const dump = arg ? resolve(arg) : newestDump(join(root, "backups"));
  if (!dump || !existsSync(dump)) throw new Error("db-restore-check: нет файла бэкапа (сначала bun run db:backup)");

  const mode = detectMode();
  const admin = withDatabase(source, "postgres");
  const restored = withDatabase(source, RESTORE_DB);
  console.log(`db-restore-check: ${dump} → ${RESTORE_DB} (${mode})`);

  runPsql(mode, admin, ["-c", `DROP DATABASE IF EXISTS ${RESTORE_DB} WITH (FORCE)`]);
  runPsql(mode, admin, ["-c", `CREATE DATABASE ${RESTORE_DB} OWNER ${source.user} ENCODING 'UTF8' TEMPLATE template0`]);
  try {
    const r = runTool(mode, "pg_restore", ["--exit-on-error", "-d", RESTORE_DB], restored, { stdinFile: dump });
    if (r.code !== 0) throw new Error(`pg_restore завершился с кодом ${r.code}: ${r.stderr.trim()}`);

    const a = parseFingerprint(runPsql(mode, source, ["-At", "-F", "|", "-c", FINGERPRINT_SQL]));
    const b = parseFingerprint(runPsql(mode, restored, ["-At", "-F", "|", "-c", FINGERPRINT_SQL]));
    const diffs = compareFingerprints(a, b);

    console.log(`${"таблица".padEnd(28)}${"исходная".padStart(10)}${"восстановленная".padStart(17)}`);
    for (const [key, n] of a) {
      console.log(`${key.padEnd(28)}${String(n).padStart(10)}${String(b.get(key) ?? "нет").padStart(17)}`);
    }
    for (const d of diffs) console.log(`  расхождение — ${d}`);
    console.log(diffs.length === 0 ? "db-restore-check: OK" : "db-restore-check: FAIL");
    return diffs.length === 0;
  } finally {
    if (!keep) runPsql(mode, admin, ["-c", `DROP DATABASE IF EXISTS ${RESTORE_DB} WITH (FORCE)`]);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(main() ? 0 : 1);
  } catch (e) {
    console.error((e as Error).message);
    console.log("db-restore-check: FAIL");
    process.exit(1);
  }
}
