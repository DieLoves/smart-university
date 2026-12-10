/**
 * Runs the DBMS administration demos db/demo/NN_*.sql with psql on the development database and
 * saves each run to docs/db/demo-output/NN_*.txt (SQL echoed, passwords masked).
 * Every demo is self-cleaning (BEGIN … ROLLBACK or temporary data), so the database is unchanged.
 * Connects with MIGRATE_DATABASE_URL (su_owner); roles are switched with SET SESSION AUTHORIZATION,
 * so no role passwords are needed.
 *
 * Usage: bun run db:demo [01 02 …]    (no arguments → all demos)
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "./db-admin";
import { detectMode, maskSecrets, parseTarget, runTool } from "./lib/pg-tools";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const demoDir = join(root, "db", "demo");
const outDir = join(root, "docs", "db", "demo-output");

function main() {
  loadDotEnv();
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error("db-demo: MIGRATE_DATABASE_URL is not set");
  const target = parseTarget(url);
  const mode = detectMode();
  const wanted = process.argv.slice(2);
  const files = readdirSync(demoDir)
    .filter((f) => f.endsWith(".sql") && (wanted.length === 0 || wanted.some((w) => f.startsWith(w))))
    .sort();
  mkdirSync(outDir, { recursive: true });
  const secrets = Object.entries(process.env)
    .filter(([k]) => /PASSWORD/.test(k))
    .map(([, v]) => v)
    .concat(target.password);

  for (const file of files) {
    const r = runTool(mode, "psql", ["-X", "-e", "-d", target.database, "-f", "-"], target, {
      stdinFile: join(demoDir, file),
      mergeStderr: true,
    });
    const text = maskSecrets(r.stdout.toString("utf8"), secrets);
    writeFileSync(join(outDir, file.replace(/\.sql$/, ".txt")), text);
    console.log(`db-demo: ${file} → docs/db/demo-output/${file.replace(/\.sql$/, ".txt")} (код ${r.code})`);
    if (r.code !== 0) process.exitCode = 1;
  }
}

try {
  main();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
