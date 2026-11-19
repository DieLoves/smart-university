import { resetTestDatabase } from "../../scripts/db-test-reset";

/** Vitest globalSetup: fresh test database (migrations + roles/grants) once per run. */
export default async function setup(): Promise<void> {
  await resetTestDatabase({ quiet: true });
}
