// Vitest setupFiles: runs before every test file, ahead of its imports. Points the app's prisma
// singleton (DATABASE_URL) at the test database, so no test can reach the dev database.
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
const db = new URL(url).pathname.replace(/^\//, "");
if (!db.endsWith("_test")) throw new Error(`tests must run on a *_test database, got "${db}"`);
process.env.DATABASE_URL = url;
