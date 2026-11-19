import { Pool, type PoolClient } from "pg";

function testUrl(name: "TEST_MIGRATE_DATABASE_URL" | "TEST_DATABASE_URL"): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set (see .env.example)`);
  const db = new URL(url).pathname.replace(/^\//, "");
  if (!db.endsWith("_test")) {
    throw new Error(`${name} must point to a *_test database, got "${db}"`);
  }
  return url;
}

const poolOptions = { max: 4, allowExitOnIdle: true, idleTimeoutMillis: 1000 };

/** su_owner on the test database: full rights, triggers trust its app.user_id. */
export const ownerPool = new Pool({
  connectionString: testUrl("TEST_MIGRATE_DATABASE_URL"),
  ...poolOptions,
});

/** su_app on the test database: the role the web application runs as. */
export const appPool = new Pool({
  connectionString: testUrl("TEST_DATABASE_URL"),
  ...poolOptions,
});

/**
 * A separate DBMS login on the test database (host/port/db of TEST_DATABASE_URL).
 * Unlike SET ROLE it changes session_user, which is what fn_current_actor() trusts.
 */
export function loginPool(user: string, passwordVar: string): Pool {
  const url = new URL(testUrl("TEST_DATABASE_URL"));
  const password = process.env[passwordVar];
  if (!password) throw new Error(`${passwordVar} is not set (see .env.example)`);
  return new Pool({
    host: url.hostname,
    port: Number(url.port || 5432),
    database: url.pathname.slice(1),
    user,
    password,
    ...poolOptions,
  });
}

/** Runs fn inside BEGIN … ROLLBACK, so every test leaves the database untouched. */
export async function withTx<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  let broken: Error | undefined;
  try {
    await c.query("BEGIN");
    return await fn(c);
  } finally {
    try {
      await c.query("ROLLBACK");
    } catch (e) {
      broken = e as Error;
    }
    c.release(broken);
  }
}

/** Sets the acting application user for the rest of the current transaction. */
export async function asActor(c: PoolClient, userId: number): Promise<void> {
  await c.query("SELECT set_config('app.user_id', $1, true)", [String(userId)]);
}
