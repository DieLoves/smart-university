import { Client } from "pg";
import { resetTestDatabase } from "../../scripts/db-test-reset";
import { FACTORY_ADMIN_EMAIL } from "./factory";

/**
 * Vitest globalSetup: fresh test database (migrations + roles/grants) once per run, plus one
 * committed administrator. Under su_app only an administrator may create accounts (users guard,
 * 0009), so the factory and the auth tests act as this user while they create theirs.
 */
export default async function setup(): Promise<void> {
  await resetTestDatabase({ quiet: true });
  const client = new Client({ connectionString: process.env.TEST_MIGRATE_DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO users (email, password_hash, role_id, status, display_name)
       VALUES ($1, 'factory-no-login', (SELECT id FROM roles WHERE code = 'admin'), 'active',
               'Администратор фабрики')`,
      [FACTORY_ADMIN_EMAIL],
    );
  } finally {
    await client.end();
  }
}
