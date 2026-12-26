import http from 'node:http'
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

// supertest opens a server on a random port for every request. Desktop programs listen on 127.0.0.1 in that same
// range, and then answer in our place (seen as a rare 404). So: ports of our own, below the random range.
const { listen } = http.Server.prototype
let port = 20000 + (process.pid % 10) * 1000
http.Server.prototype.listen = function (p, ...rest) {
  if (p !== 0 || typeof rest[0] === 'string') return listen.call(this, p, ...rest) // stand-in sites on 127.0.0.1 stay in the random range
  for (let tries = 0; tries < 100; tries++) {
    if (++port >= 30000) port = 20000
    listen.call(this, port, ...rest)
    if (this.address()) return this
    this.once('error', () => {}) // taken by a test file running beside this one: the next port
  }
  throw new Error('No free port for the tests')
}
