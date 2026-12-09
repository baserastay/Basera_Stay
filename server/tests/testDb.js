// Test database helper: every test file starts from an EMPTY PostgreSQL database (basera_test by default).
// Override with TEST_DATABASE_URL. Never point this at the real database: it deletes everything in it.
import os from 'node:os'
import pg from 'pg'

export const TEST_DB_URL = process.env.TEST_DATABASE_URL || `postgres://${os.userInfo().username}@localhost:5432/basera_test`

export async function freshTestDb() {
  if (!/test/i.test(new URL(TEST_DB_URL).pathname)) throw new Error(`Refusing to wipe "${TEST_DB_URL}": the test database name must contain "test"`)
  const c = new pg.Client({ connectionString: TEST_DB_URL })
  await c.connect()
  try { await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public') } finally { await c.end() }
  return TEST_DB_URL
}
