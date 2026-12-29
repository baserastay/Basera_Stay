// The Viewer role: reads what an admin reads, changes nothing. Every changing route found in the code is tried.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-viewer-')), SRC = new URL('../src/modules/', import.meta.url)
let request, app, db, a, v, MSG, pid, bid
const U = '/api/v1/admin/users', LOGIN = '/api/admin/login', PW = 'Viewer12345'
const login = async (username, password = PW) => { const x = request.agent(app); return [x, await x.post(LOGIN).send({ username, password })] }
const booking = extra => ({ propertyId: pid, bookingDate: '2030-01-01', guestName: 'Asha Guest', phone: '9876543210', email: 'g@site.test', checkIn: '2030-01-10', checkInTime: '13:00', checkOut: '2030-01-11', checkOutTime: '11:00', visitors: 12, staying: 10, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'Hero', wifiPassword: 'pool123', caretakerName: 'Ramesh', caretakerPhone: '9000000009', rules: ['No glass'], notes: '', ...extra })
/** everything in the database and the upload folder; only when and how often people logged in may differ */
async function everything() {
  const out = {}
  for (const { t } of (await db.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")).rows) {
    const rows = (await db.query(`SELECT * FROM "${t}"`)).rows
    if (t === 'users') for (const r of rows) for (const k of ['lastLoginAt', 'updatedAt', 'tokenVersion']) delete r[k]
    out[t] = rows.map(r => JSON.stringify(r)).sort()
  }
  return { ...out, files: fs.readdirSync(uploadDir, { recursive: true }).sort() }
}

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: crypto.randomBytes(24).toString('hex'), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test', SMTP_HOST: '' })
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'); ({ VIEWER_MESSAGE: MSG } = await import('../src/middlewares/auth.js'))
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL); await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); let r; [a, r] = await login('admin', 'Admin12345'); assert.equal(r.body.role, 'admin')
  pid = (await a.post('/api/v1/admin/properties').send({ title: 'Hero Farm', wifiName: 'Hero' })).body.data.id
  r = await a.post('/api/v1/admin/bookings').send(booking()); assert.equal(r.status, 201, JSON.stringify(r.body)); bid = r.body.data.booking.id
  r = await a.post(U).send({ name: 'Vi Ewer', username: 'viewer1', password: PW, role: 'viewer' }); assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.data.role, 'viewer')
  ;[v, r] = await login('viewer1'); assert.equal(r.status, 200); assert.equal(r.body.role, 'viewer')
})
after(async () => { await db.disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

test('accounts: a viewer needs only a login ID; an admin needs an email; the message is the same in the browser', async () => {
  for (const [x, status] of [[{ role: 'viewer' }, 400], [{ role: 'admin', username: 'noemail' }, 400], [{ role: 'viewer', username: 'viewer1' }, 409], [{ role: 'viewer', email: 'v2@site.test' }, 201], [{ role: 'viewer', username: 'viewer3', email: '' }, 201]]) assert.equal((await a.post(U).send({ name: 'Some One', password: PW, ...x })).status, status, JSON.stringify(x))
  assert.equal((await a.get(`${U}?role=team`)).body.data.length, 4); assert.equal((await a.get(`${U}?role=viewer`)).body.data.length, 3)
  assert.ok(fs.readFileSync(new URL('../../lib/viewer.ts', import.meta.url), 'utf8').includes(MSG))
})

test('a viewer reads all that an admin reads', async () => {
  for (const u of ['/api/content', '/api/v1/admin/dashboard', '/api/v1/admin/properties', '/api/v1/admin/bookings', `/api/v1/admin/bookings/${bid}`, '/api/v1/admin/bookings/dates', '/api/v1/admin/bookings/refs', '/api/v1/admin/enquiries', '/api/v1/admin/enquiries/counts', '/api/v1/admin/leads', '/api/v1/admin/leads/options', '/api/v1/admin/leads/queues', '/api/v1/admin/leads/report', '/api/v1/admin/leads/summary?source=google', '/api/v1/admin/finance/entries?year=2030', '/api/v1/admin/finance/notes', '/api/v1/admin/platform-bookings/report?year=2030', '/api/v1/admin/backups', U]) {
    const [x, y] = [await a.get(u), await v.get(u)]; assert.equal(y.status, 200, u); for (const r of [x, y]) delete r.body.data?.generatedAt; assert.deepEqual(y.body, x.body, u)
  }
  const pdf = await v.get(`/api/v1/admin/bookings/${bid}/pdf`); assert.equal(pdf.status, 200); assert.equal(pdf.headers['content-type'], 'application/pdf')
  assert.deepEqual((await v.get(LOGIN)).body.role, 'viewer')
})

test('every route that changes something is refused with the message, and nothing changes', async () => {
  const PREFIX = { settingsRouter: 'v1/settings', adminBookingRouter: 'v1/admin/bookings', publicBookingRouter: 'v1/bookings', platformRouter: 'v1/admin/platform-bookings', authRouter: 'v1/auth', uploadRouter: 'v1/admin/uploads', mediaRouter: 'media', adminPropertyRouter: 'v1/admin/properties', draftRouter: 'v1/admin/property-drafts', adminRouter: 'v1/admin', meRouter: 'v1/users', adminUsersRouter: 'v1/admin/users', legacyRouter: '', financeRouter: 'v1/admin/finance', adminChannelRouter: 'v1/admin/channels', publicChannelRouter: 'v1/channels', publicEnquiryRouter: 'v1/enquiries', adminEnquiryRouter: 'v1/admin/enquiries', leadRouter: 'v1/admin/leads', visitRouter: 'v1/visits' }
  const routes = [['post', '/api/v1/a-route-of-tomorrow'], ...['entries', 'notes'].flatMap(x => [['post', `/api/v1/admin/finance/${x}`], ['put', `/api/v1/admin/finance/${x}/:id`], ['delete', `/api/v1/admin/finance/${x}/:id`]])]
  for (const f of fs.readdirSync(SRC, { recursive: true }).filter(x => x.endsWith('.js'))) for (const [, r, m, p] of fs.readFileSync(new URL(f, SRC), 'utf8').matchAll(/(\w+Router)\.(post|put|patch|delete)\('([^']*)'/g)) { assert.ok(r in PREFIX, `new router ${r}: add it here`); routes.push([m, `/api/${PREFIX[r]}${p}`.replace('//', '/')]) }
  const sent = routes.filter(([, u]) => !/\/(login|logout)$/.test(u)); assert.ok(sent.length > 45, `found ${sent.length}`)
  const was = await everything(), me = (await v.get('/api/v1/users/me')).body.data.id
  for (const [m, u] of sent) for (const id of [bid, pid, me]) { const url = u.replace(/:\w+/g, id), r = await v[m](url).send({}); assert.equal(r.status, 403, `${m} ${url} ${JSON.stringify(r.body)}`); assert.equal(r.body.error, MSG) }
  // real, complete requests, other spellings, files, and a token in the header in place of the cookie
  const c = (await v.get('/api/content')).body, { body: { data: { token } } } = await request(app).post('/api/v1/auth/login').send({ login: 'viewer1', password: PW })
  const tries = [() => v.post('/api/v1/admin/bookings').send(booking({ checkIn: '2030-02-10', checkOut: '2030-02-11' })), () => v.put('/api/content').send({ ...c, properties: [] }), () => v.put('/API/Content/').send({ ...c, properties: [] }), () => v.post('/api/upload').attach('files', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'a.jpg', contentType: 'image/jpeg' }), () => v.patch(`${U}/${me}`).send({ role: 'admin' }), () => v.post(`/api/v1/admin/bookings/${bid}/email`),
    () => request(app).delete(`/api/v1/admin/bookings/${bid}`).set('Authorization', `Bearer ${token}`), () => v.post('/api/v1/admin/bookings').set('X-HTTP-Method-Override', 'GET').send(booking()), () => v.post('/api/v1/enquiries').send({ name: 'Vi', phone: '9876543210', source: 'contact' })]
  for (const t of tries) { const r = await t(); assert.equal(r.status, 403, `${r.req?.method} ${r.req?.path}`); assert.equal(r.body.error, MSG) }
  assert.deepEqual(await everything(), was)
})

test('role changes and blocking work at once; admins and visitors are as before', async () => {
  const id = (await a.get(`${U}?role=viewer&search=viewer1`)).body.data[0].id
  assert.equal((await a.patch(`${U}/${id}`).send({ role: 'admin' })).status, 200); assert.equal((await v.get(U)).status, 401, 'must log in again')
  let [x, r] = await login('viewer1'); assert.equal(r.body.role, 'admin'); assert.equal((await x.patch('/api/v1/users/me').send({ name: 'Now Admin' })).status, 200)
  assert.equal((await a.patch(`${U}/${id}`).send({ role: 'viewer' })).status, 200); assert.equal((await x.patch('/api/v1/users/me').send({ name: 'Old' })).status, 401)
  ;[x, r] = await login('viewer1'); assert.equal((await x.patch('/api/v1/users/me').send({ name: 'Old' })).status, 403)
  const me = (await a.get('/api/v1/users/me')).body.data.id; assert.equal((await a.patch(`${U}/${me}`).send({ role: 'viewer' })).status, 400, 'not your own account')
  assert.equal((await a.patch(`${U}/${id}/block`).send({})).status, 200); assert.equal((await x.get(U)).status, 401); assert.equal((await login('viewer1'))[1].status, 401)
  assert.equal((await a.post(U).send({ name: 'Plain User', email: 'u@site.test', password: PW })).status, 201); assert.equal((await login('u@site.test'))[1].status, 401, 'an account without access')
  assert.equal((await request(app).post('/api/v1/enquiries').send({ name: 'Guest', phone: '9876543210', source: 'contact' })).status, 201); assert.equal((await request(app).get(U)).status, 401)
  assert.equal((await a.delete(`${U}/${id}`)).status, 204)
})

test('a database from before the Viewer role is brought up to date, once', async () => {
  await db.query("DELETE FROM users WHERE role = 'viewer'"); await db.query("ALTER TABLE users DROP CONSTRAINT users_role_check, ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'admin')), ALTER COLUMN email SET NOT NULL")
  for (let i = 0; i < 2; i++) { await db.disconnectDB(); await db.connectDB(process.env.DATABASE_URL) }
  assert.equal((await a.post(U).send({ name: 'After', username: 'after', password: PW, role: 'viewer' })).status, 201)
})
