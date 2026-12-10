/**
 * Runs the PostgreSQL client tools (psql, pg_dump, pg_restore) either from the host or inside the
 * Docker container of docker-compose.yml, so backup and restore work with and without Docker
 * (docs/setup-without-docker.md). Secrets travel only through the PGPASSWORD environment variable
 * and are masked in everything that is printed.
 *
 * PG_TOOLS=local|docker forces the mode; otherwise the host tools win when `pg_dump` is installed.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export type PgTarget = { host: string; port: string; user: string; password: string; database: string };
export type PgTool = "psql" | "pg_dump" | "pg_restore";
export type ToolMode = "local" | "docker";

export function parseTarget(url: string): PgTarget {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port || "5432",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
  };
}

export function withDatabase(target: PgTarget, database: string): PgTarget {
  return { ...target, database };
}

/** smartuni-20261210.dump (local date, so the name matches the day the person ran it). */
export function backupFileName(database: string, date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${database}-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}.dump`;
}

export function maskSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 4) out = out.split(s).join("***");
  }
  return out;
}

export function detectMode(env: NodeJS.ProcessEnv = process.env): ToolMode {
  const forced = env.PG_TOOLS;
  if (forced === "local" || forced === "docker") return forced;
  const probe = spawnSync("pg_dump", ["--version"], { stdio: "ignore" });
  return probe.status === 0 ? "local" : "docker";
}

/** Command line and environment for one tool call; the password is never part of argv. */
export function buildCommand(
  mode: ToolMode,
  tool: PgTool,
  args: string[],
  target: PgTarget,
  opts: { mergeStderr?: boolean } = {},
): { cmd: string[]; env: Record<string, string> } {
  const env = { PGPASSWORD: target.password };
  // Errors in order with result sets: the merge must happen next to the tool (inside the container;
  // `docker exec` would split the streams) and psql needs line-buffered stdout in a pipe.
  const unix = mode === "docker" || process.platform !== "win32";
  const wrap = opts.mergeStderr && unix ? ["sh", "-c", 'exec stdbuf -oL "$@" 2>&1', "sh"] : [];
  if (mode === "docker") {
    // Inside the container PostgreSQL listens on 5432; -e PGPASSWORD passes the caller's value.
    return {
      cmd: ["docker", "compose", "exec", "-T", "-e", "PGPASSWORD", "db", ...wrap, tool,
        "-h", "127.0.0.1", "-p", "5432", "-U", target.user, ...args],
      env,
    };
  }
  return { cmd: [...wrap, tool, "-h", target.host, "-p", target.port, "-U", target.user, ...args], env };
}

export type RunResult = { code: number; stdout: Buffer; stderr: string };

/** Runs a tool synchronously; `stdinFile` is a file whose bytes are fed to the tool. */
export function runTool(
  mode: ToolMode,
  tool: PgTool,
  args: string[],
  target: PgTarget,
  opts: { stdinFile?: string; mergeStderr?: boolean } = {},
): RunResult {
  const { cmd, env } = buildCommand(mode, tool, args, target, { mergeStderr: opts.mergeStderr });
  const proc = spawnSync(cmd[0], cmd.slice(1), {
    env: { ...process.env, ...env },
    input: opts.stdinFile ? readFileSync(opts.stdinFile) : undefined,
    maxBuffer: 2 * 1024 * 1024 * 1024,
  });
  if (proc.error) throw new Error(`не удалось запустить ${cmd[0]}: ${proc.error.message}`);
  const stderr = maskSecrets(proc.stderr.toString("utf8"), [target.password]);
  return { code: proc.status ?? 1, stdout: proc.stdout, stderr };
}

export function runPsql(mode: ToolMode, target: PgTarget, sqlArgs: string[], opts: { stdinFile?: string } = {}): string {
  const r = runTool(mode, "psql", ["-X", "-v", "ON_ERROR_STOP=1", "-d", target.database, ...sqlArgs], target, opts);
  if (r.code !== 0) throw new Error(`psql завершился с кодом ${r.code}: ${r.stderr.trim()}`);
  return r.stdout.toString("utf8");
}

/** Row counts of every public table plus object counts: the fingerprint compared after a restore. */
export const FINGERPRINT_SQL = `
SELECT 'table ' || tablename,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text
  FROM pg_tables WHERE schemaname = 'public'
UNION ALL SELECT '# indexes',   count(*)::text FROM pg_indexes WHERE schemaname = 'public'
UNION ALL SELECT '# triggers',  count(*)::text FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                                 WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
UNION ALL SELECT '# views',     count(*)::text FROM pg_views WHERE schemaname = 'public'
UNION ALL SELECT '# routines',  count(*)::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace
UNION ALL SELECT '# constraints', count(*)::text FROM pg_constraint WHERE connamespace = 'public'::regnamespace
ORDER BY 1`;

export function parseFingerprint(psqlOutput: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of psqlOutput.split("\n")) {
    if (!line.trim()) continue;
    const i = line.lastIndexOf("|");
    out.set(line.slice(0, i), Number(line.slice(i + 1)));
  }
  return out;
}

/** One line per difference; an empty list means the copies are identical. */
export function compareFingerprints(source: Map<string, number>, restored: Map<string, number>): string[] {
  const diffs: string[] = [];
  for (const key of new Set([...source.keys(), ...restored.keys()])) {
    const a = source.get(key);
    const b = restored.get(key);
    if (a !== b) diffs.push(`${key}: исходная ${a ?? "нет"}, восстановленная ${b ?? "нет"}`);
  }
  return diffs;
}
