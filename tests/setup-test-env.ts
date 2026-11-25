// Must be the first import of every auth test: points the prisma singleton at the test database.
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
const db = new URL(url).pathname.replace(/^\//, "");
if (!db.endsWith("_test")) throw new Error(`auth tests must run on a *_test database, got "${db}"`);
process.env.DATABASE_URL = url;
