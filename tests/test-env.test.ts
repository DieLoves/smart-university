import { expect, test } from "vitest";

// No import of a guard here on purpose: vitest setupFiles must already have redirected the app's
// DATABASE_URL, so no test file can reach the dev database by forgetting an import.
// Only the database names are compared, so a failure never prints a password.
const dbName = (url: string | undefined) => (url ? new URL(url).pathname.slice(1) : null);

test("every test file talks to the *_test database (vitest setupFiles)", () => {
  expect(dbName(process.env.DATABASE_URL)).toBe(dbName(process.env.TEST_DATABASE_URL));
  expect(dbName(process.env.DATABASE_URL)).toMatch(/_test$/);
  expect(process.env.DATABASE_URL === process.env.TEST_DATABASE_URL).toBe(true);
});
