// Passwords (Argon2id), repeated requests, bookings at the same moment, background jobs, circuit breaker, Redis.
// The Redis tests need a real server: TEST_REDIS_URL=redis://localhost:6399 (they are skipped without it; its keys "test-…" are removed).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import { freshTestDb } from './testDb.js'

const REDIS = process.env.TEST_REDIS_URL, needRedis = { skip: !REDIS && 'TEST_REDIS_URL is not set' }
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-scaling-')), B = '/api/v1/admin/bookings', PW = 'Admin12345'
let request, app, db, a, pid, jobs, redis, limits, service
const login = async (username, password = PW) => { const x = request.agent(app); return [x, await x.post('/api/admin/login').send({ username, password })] }
const booking = extra => ({ propertyId: pid, bookingDate: '2030-01-01', guestName: 'Asha Guest', phone: '9876543210', email: 'g@site.test', checkIn: '2030-01-10', checkInTime: '13:00', checkOut: '2030-01-11', checkOutTime: '11:00', visitors: 12, staying: 10, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'Hero', wifiPassword: 'pool123', caretakerName: 'Ramesh', caretakerPhone: '9000000009', rules: ['No glass'], notes: '', ...extra })
const count = async (sql, p) => Number((await db.query(`SELECT count(*) AS n FROM ${sql}`, p)).rows[0].n)
const until = async (what, fn, ms = 8000) => { for (const end = Date.now() + ms; ;) { if (await fn()) return; if (Date.now() > end) assert.fail(`never: ${what}`); await new Promise(r => setTimeout(r, 50)) } }
const wait = ms => new Promise(r => setTimeout(r, ms))

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: crypto.randomBytes(24).toString('hex'), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test', SMTP_HOST: '', DRIVE_SCRIPT_URL: '', REDIS_URL: REDIS ?? '', REDIS_PREFIX: `test-${crypto.randomUUID()}:` })
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js'); jobs = await import('../src/utils/jobs.js'); redis = await import('../src/utils/redis.js'); limits = await import('../src/middlewares/rateLimit.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  ;({ bookingService: service } = await import('../src/modules/bookings/booking.service.js'))
  await db.connectDB(process.env.DATABASE_URL); await redis.connectRedis(); await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: PW, name: 'Admin' })
  app = createApp(); let r; [a, r] = await login('admin'); assert.equal(r.status, 200, JSON.stringify(r.body))
  pid = (await a.post('/api/v1/admin/properties').send({ title: 'Hero Farm' })).body.data.id
})
after(async () => {
  await jobs.stopWorker()
  if (REDIS) await redis.command(async c => { for await (const keys of c.scanIterator({ MATCH: `${process.env.REDIS_PREFIX}*` })) if (keys.length) await c.del(keys) }).catch(() => {})
  await redis.disconnectRedis(); await db.disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true })
})

test('passwords: new ones are Argon2id; an old bcrypt one still logs in and is stored as Argon2id from then on', async () => {
  const stored = async name => (await db.query('SELECT password FROM users WHERE username = $1', [name])).rows[0].password
  assert.match(await stored('admin'), /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
  await a.post('/api/v1/admin/users').send({ name: 'Old Admin', username: 'oldadmin', email: 'old@test.com', password: PW, role: 'admin' })
  await db.query('UPDATE users SET password = $1 WHERE username = $2', [bcrypt.hashSync(PW, 12), 'oldadmin'])
  let [, r] = await login('oldadmin', 'Wrong12345'); assert.equal(r.status, 401); assert.match(await stored('oldadmin'), /^\$2/, 'a wrong password changes nothing')
  ;[, r] = await login('oldadmin'); assert.equal(r.status, 200); assert.match(await stored('oldadmin'), /^\$argon2id\$/)
  ;[, r] = await login('oldadmin'); assert.equal(r.status, 200, 'works with the new hash')
  ;[, r] = await login('oldadmin', 'Wrong12345'); assert.equal(r.status, 401)
  assert.ok(!JSON.stringify((await a.get('/api/v1/admin/users')).body).includes('argon2id'), 'hashes never leave the server')
})

test('the same request sent twice is carried out once, and both get the same answer', async () => {
  const key = crypto.randomUUID(), send = (k, body) => a.post(B).set('Idempotency-Key', k).send(body), body = booking({ allowOverlap: true })
  const [x, y] = await Promise.all([send(key, body), send(key, body)]); assert.equal(x.status, 201, JSON.stringify(x.body)); assert.equal(y.status, 201); assert.deepEqual(x.body, y.body)
  assert.equal([x, y].filter(r => r.headers['idempotency-replayed']).length, 1); assert.equal(await count('bookings'), 1)
  let r = await send(key, body); assert.deepEqual(r.body, x.body, 'also later'); assert.equal(await count('bookings'), 1)
  r = await send(key, { ...body, guestName: 'Someone Else' }); assert.equal(r.status, 422)
  assert.equal((await send('x', body)).status, 400)
  const row = (await db.query('SELECT answer FROM idempotency_keys WHERE key = $1', [key])).rows[0]; assert.ok(!row.answer.toString('latin1').includes('Asha Guest'), 'the kept answer is encrypted')
  // after an error the same key may be tried again
  const k2 = crypto.randomUUID(); assert.equal((await send(k2, { ...body, phone: '1' })).status, 400); assert.equal((await send(k2, { ...body, phone: '1' })).status, 400)
  // a payment
  const id = x.body.data.booking.id, pay = () => a.post(`${B}/${id}/payments`).set('Idempotency-Key', 'payment-key-1').send({ amount: 500, date: '2030-01-02', mode: 'UPI' })
  const p = await Promise.all([pay(), pay(), pay()]); assert.deepEqual(p.map(z => z.status), [201, 201, 201], JSON.stringify(p[0].body)); assert.equal((await a.get(`${B}/${id}`)).body.data.payments.length, 1)
  // the key of one user means nothing for another
  const [o] = await login('oldadmin'); r = await o.post(B).set('Idempotency-Key', key).send(body); assert.equal(r.status, 201); assert.notEqual(r.body.data.booking.id, id)
  // delete answers (204) and requests without a key work as before
  for (const b of (await db.query('SELECT id FROM bookings')).rows) assert.equal((await a.delete(`${B}/${b.id}`)).status, 204)
})

test('two admins saving at the same moment cannot take the same night', async () => {
  const day = { checkIn: '2031-03-10', checkOut: '2031-03-12' }
  const all = await Promise.all([1, 2, 3, 4].map(i => a.post(B).send(booking({ ...day, guestName: `Guest ${'ABCD'[i - 1]}` }))))
  assert.deepEqual(all.map(r => r.status).sort(), [201, 409, 409, 409], JSON.stringify(all.map(r => r.body.error)))
  const other = { propertyId: pid, platform: 'Airbnb', guestName: 'Other Site', amount: 5000, commission: 0, checkIn: '2031-05-01', checkOut: '2031-05-02' }
  const mix = await Promise.all([a.post(B).send(booking({ checkIn: other.checkIn, checkOut: other.checkOut })), a.post('/api/v1/admin/platform-bookings').send(other)])
  assert.deepEqual(mix.map(r => r.status).sort(), [201, 409], JSON.stringify(mix.map(r => r.body)))
})

test('job queue: every job runs once, failed ones are tried again, the same work is not queued twice', async () => {
  const seen = []; let fails = 2, open, now = 0, most = 0
  jobs.handle('t-ok', p => { seen.push(p.n); return { n: p.n } })
  jobs.handle('t-shaky', () => { if (fails-- > 0) throw new Error('not yet'); return 'ok' }, { retries: 3, backoffMs: 50 })
  jobs.handle('t-dead', () => { throw new Error('never works') }, { retries: 0 })
  jobs.handle('t-one', async () => { most = Math.max(most, ++now); await new Promise(r => { open = r }); now-- })
  const waiting = [await jobs.enqueue('t-one', {}, { unique: 'one' }), await jobs.enqueue('t-one', {}, { unique: 'one' })]; assert.equal(waiting[0], waiting[1], 'waiting once')
  await assert.rejects(jobs.enqueue('no-such-job'))
  jobs.startWorker()
  await until('first runs', () => open)
  const joined = await jobs.enqueue('t-one', {}, { unique: 'one', join: true }); assert.equal(joined, waiting[0])
  const next = await jobs.enqueue('t-one', {}, { unique: 'one' }); assert.notEqual(next, waiting[0])
  const ids = await Promise.all(Array.from({ length: 30 }, (_, n) => jobs.enqueue('t-ok', { n })))
  for (const id of ids) assert.equal((await jobs.waitFor(id, 8000)).status, 'done')
  assert.deepEqual(seen.sort((x, y) => x - y), Array.from({ length: 30 }, (_, n) => n), 'each exactly once')
  assert.equal((await jobs.jobById(next)).status, 'queued', 'never two with the same key side by side')
  const first = open; open = null; first(); await until('second runs', () => open); open(); assert.equal((await jobs.waitFor(next, 8000)).status, 'done'); assert.equal(most, 1)
  assert.deepEqual(await jobs.waitFor(await jobs.enqueue('t-shaky'), 9000), { status: 'done', result: 'ok', error: '' })
  assert.deepEqual(await jobs.waitFor(await jobs.enqueue('t-dead'), 8000), { status: 'failed', result: null, error: 'never works' })
  // an emergency stop: another server died in the middle
  await db.query(`INSERT INTO jobs (id, type, payload, status, attempts, "maxAttempts", "lockedAt", "lockedBy") VALUES ('lost-ok', 't-ok', '{"n":99}', 'running', 1, 4, now() - interval '10 minutes', 'gone'), ('lost-mail', 't-dead', '{}', 'running', 1, 1, now() - interval '10 minutes', 'gone')`)
  await jobs.stopWorker(); jobs.startWorker()
  assert.equal((await jobs.waitFor('lost-ok', 8000)).status, 'done', 'safe work is done again')
  assert.deepEqual(await jobs.waitFor('lost-mail', 8000), { status: 'failed', result: null, error: 'interrupted' }, 'an email is not')
})

test('sending an email goes through the queue and answers as before; two clicks send one', async () => {
  jobs.useQueue()
  const { env } = await import('../src/config/env.js'), id = (await db.query('SELECT id FROM bookings LIMIT 1')).rows[0].id, real = service.sendEmail
  let sent = 0
  jobs.handle('booking-email', async p => { sent++; assert.deepEqual(p, { bookingId: id }); await wait(300); return { sent: true, to: 'g@site.test' } }, { retries: 0 })
  assert.match((await a.post(`${B}/${id}/email`)).body.data.reason, /not set up/)
  Object.assign(env, { SMTP_HOST: '127.0.0.1', MAIL_FROM: 'x@site.test' })
  try {
    const r = await Promise.all([1, 2].map(async i => { await wait(i * 60); return a.post(`${B}/${id}/email`) }))
    for (const x of r) assert.deepEqual(x.body.data, { sent: true, to: 'g@site.test' }); assert.equal(sent, 1)
    // the real thing: nobody listens on that port
    Object.assign(env, { SMTP_PORT: 1 }); jobs.handle('booking-email', p => real.call(service, p.bookingId), { retries: 0 })
    const x = await a.post(`${B}/${id}/email`); assert.equal(x.status, 200); assert.equal(x.body.data.sent, false); assert.ok(x.body.data.reason)
  } finally { Object.assign(env, { SMTP_HOST: '', MAIL_FROM: '' }) }
})

test('circuit breaker: opens after connection problems only, lets one try through later', async () => {
  const { breaker, CircuitOpenError } = await import('../src/utils/breaker.js')
  const run = breaker('Test service', { fails: 3, coolMs: 80 }), down = Object.assign(new Error('x'), { code: 'ECONNREFUSED' })
  let calls = 0; const bad = () => run(() => { calls++; throw down }), no = () => run(() => { throw new Error('wrong address') })
  for (let i = 0; i < 6; i++) await assert.rejects(no, /wrong address/) // an answer is not an outage
  for (let i = 0; i < 3; i++) await assert.rejects(bad, /^Error: x/)
  await assert.rejects(bad, CircuitOpenError); assert.equal(calls, 3, 'not called while open')
  await wait(100)
  const both = await Promise.allSettled([run(async () => { await wait(20); return 'up' }), run(async () => 'second')])
  assert.deepEqual(both.map(x => x.status), ['fulfilled', 'rejected'], 'only one try'); assert.equal(await run(() => 'fine'), 'fine')
  for (let i = 0; i < 3; i++) await assert.rejects(bad); await wait(100); await assert.rejects(bad, /^Error: x/); await assert.rejects(bad, CircuitOpenError, 'one failed try closes it off again')
})

test('public list of properties: optional pages', async () => {
  for (const t of ['Two', 'Three']) await a.post('/api/v1/admin/properties').send({ title: `${t} Farm` })
  const get = q => request(app).get(`/api/v1/properties${q}`); let r = await get(''); assert.equal(r.body.data.length, 3); assert.equal(r.body.meta, undefined)
  r = await get('?page=2&limit=2'); assert.equal(r.body.data.length, 1); assert.deepEqual(r.body.meta, { page: 2, limit: 2, total: 3, pages: 2 })
  for (const q of ['?limit=0', '?limit=101', '?page=x']) assert.equal((await get(q)).status, 400, q)
})

test('searching is limited, also for the admin; opening lists is not', async () => {
  const search = () => a.get(`${B}?search=${encodeURIComponent("' OR 1=1 --")}`); let r = await search(); assert.equal(r.status, 200); assert.equal(r.body.data.length, 0, 'text, not SQL')
  let last; for (let i = 0; i < 60; i++) last = (await search()).status; assert.equal(last, 429); assert.equal((await a.get(B)).status, 200)
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) { await limits.searchLimiter.resetKey(ip); await limits.apiLimiter.resetKey(ip) }
})

test('Redis: public answers are cached, and a change is visible at once', needRedis, async () => {
  const get = async () => (await request(app).get('/api/content')).body, one = c => c.properties.find(p => p.id === pid)
  await redis.dropCache(); assert.equal(one(await get()).title, 'Hero Farm')
  await until('answer is kept', () => redis.command(async c => { for await (const k of c.scanIterator({ MATCH: `${process.env.REDIS_PREFIX}cache:*` })) if (k.length) return true; return false }))
  await db.query('UPDATE properties SET title = $1 WHERE "publicId" = $2', ['Changed behind the back', pid]); assert.equal(one(await get()).title, 'Hero Farm', 'comes from the cache')
  assert.equal(one((await a.get('/api/content')).body).title, 'Changed behind the back', 'the admin never gets a cached answer')
  assert.equal((await a.patch(`/api/v1/admin/properties/${pid}`).send({ title: 'New Name' })).status, 200); assert.equal(one(await get()).title, 'New Name')
  const r = await a.post(B).send(booking({ checkIn: '2032-02-01', checkOut: '2032-02-02' })); assert.equal(r.status, 201); assert.ok(one(await get()).bookedDates.includes('2032-02-01'), 'a booking closes its night at once')
  assert.equal((await a.delete(`${B}/${r.body.data.booking.id}`)).status, 204); assert.ok(!one(await get()).bookedDates.includes('2032-02-01'), 'and opens it again (204)')
  // an answer that was being prepared while something changed is never served afterwards
  let go; const slow = redis.cached('race', 60, () => new Promise(x => { go = () => x({ v: 'old' }) })); await until('loading', () => go); await redis.dropCache(); go(); await slow
  assert.deepEqual(await redis.cached('race', 60, async () => ({ v: 'new' })), { v: 'new' })
  const hidden = JSON.stringify(await get()); assert.ok(!hidden.includes('strictRules') && !hidden.includes('9876543210'))
})

test('Redis: limits are counted together by all copies; with Redis gone the site and the limits still work', needRedis, async () => {
  const { createApp } = await import('../src/app.js'), second = createApp(), bad = to => request(to).post('/api/admin/login').send({ username: 'nobody', password: 'Wrong12345' })
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) await limits.loginLimiter.resetKey(ip)
  const got = []; for (let i = 0; i < 6; i++) got.push((await bad(i % 2 ? app : second)).status); assert.deepEqual(got, [401, 401, 401, 401, 401, 429])
  assert.ok((await redis.command(c => c.keys(`${process.env.REDIS_PREFIX}limit:login:*`))).length, 'counted in Redis')
  await redis.disconnectRedis()
  assert.equal((await request(app).get('/api/content')).status, 200); assert.equal((await a.get(B)).status, 200)
  const alone = []; for (let i = 0; i < 6; i++) alone.push((await bad(app)).status); assert.equal(alone.at(-1), 429, 'still limited')
})
