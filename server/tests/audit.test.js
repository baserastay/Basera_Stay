// Found in the full audit of 30 Dec 2026: two requests at the same moment, fields that were not sent, and junk on every route.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-audit-'))
const iso = d => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const V1 = '/api/v1/admin'
let request, app, db, a, farm
const good = r => { assert.ok([200, 201].includes(r.status), `${r.status} ${JSON.stringify(r.body)}`); return r.body.data ?? r.body }

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: crypto.randomBytes(24).toString('hex'), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test', MAP_LOOKUP: 'off', SMTP_HOST: '', API_LIMIT: '100000' })
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  good(await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' }))
  farm = good(await a.post(`${V1}/properties`).send({ title: 'Audit Farm', location: 'Gurgaon', price: '₹1', guests: '10-15 Guests' }))
})
after(async () => { await db.disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const booking = x => ({ propertyId: farm.id, bookingDate: iso(-5), guestName: 'Asha', phone: '9876543210', email: 'a@site.test', checkInTime: '13:00', checkOutTime: '11:00', visitors: 4, staying: 2, aadhaar: '123456789012',
  finalAmount: 5000, tokenAmount: 1000, extras: [], wifiName: 'W', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9876543210', rules: ['Rule'], notes: '', ...x })
const platform = x => ({ propertyId: farm.id, platform: 'Airbnb', guestName: 'Ravi', amount: 1000, ...x })

test('two admins press "Save changes" at the same moment: one is saved, the other is told', async () => {
  for (let i = 0; i < 12; i++) {
    const c = (await a.get('/api/content')).body, save = title => a.put('/api/content').send({ ...c, hero: { ...c.hero, title } })
    const r = await Promise.all([save(`One ${i}`), save(`Two ${i}`)])
    assert.deepEqual(r.map(x => x.status).sort(), [200, 409], `round ${i}`)
    assert.equal((await a.get('/api/content')).body.hero.title, r[0].status === 200 ? `One ${i}` : `Two ${i}`)
  }
})

test('a no-show undone while somebody books the same night: never two bookings on one night', async () => {
  for (const [kind, make, base] of [['own', booking, 'bookings'], ['other site', platform, 'platform-bookings']]) for (let i = 0; i < 12; i++) {
    const dates = { checkIn: iso(-3), checkOut: iso(-1) }
    const made = good(await a.post(`${V1}/${base}`).send(make(dates))), id = (made.booking ?? made).id
    good(await a.patch(`${V1}/${base}/${id}/no-show`).send({ kept: 0 }))
    const r = await Promise.all([a.patch(`${V1}/${base}/${id}/no-show`).send({ kept: null }), a.post(`${V1}/platform-bookings`).send(platform({ ...dates, guestName: 'Second' }))])
    assert.deepEqual(r.map(x => x.status < 300).sort(), [false, true], `${kind}, round ${i}: ${r.map(x => x.status)}`)
    await db.query('DELETE FROM bookings'); await db.query('DELETE FROM platform_bookings')
  }
})

test('a follow-up without a visit date keeps the one that is there', async () => {
  const l = good(await a.post(`${V1}/leads`).send({ source: 'whatsapp', category: 'new', name: 'Visit', phone: '9812345678', visitDate: iso(6) }))
  const r = good(await a.post(`${V1}/leads/${l.id}/follow-ups`).send({ channel: 'call', note: 'Called', nextFollowUp: iso(2) }))
  assert.equal(r.visitDate, iso(6))
  assert.equal(good(await a.post(`${V1}/leads/${l.id}/follow-ups`).send({ channel: 'call', note: 'No visit', nextFollowUp: iso(2), visitDate: '' })).visitDate, '', 'emptied on purpose')
})

test('a booking of another site: a form opened before somebody else saved cannot undo that change', async () => {
  const dates = { checkIn: iso(20), checkOut: iso(22) }, url = `${V1}/platform-bookings`
  const b = good(await a.post(url).send(platform(dates)))
  const seen = async () => good(await a.get(`${url}/of/${farm.id}`)).find(x => x.id === b.id).details.updatedAt
  const seenAt = await seen()
  good(await a.put(`${url}/${b.id}`).send(platform({ ...dates, amount: 7000, seenAt })))
  const late = await a.put(`${url}/${b.id}`).send(platform({ ...dates, notes: 'typed in an old form', seenAt }))
  assert.equal(late.status, 400, JSON.stringify(late.body)); assert.match(late.body.error, /changed by someone else/)
  assert.equal((await db.query('SELECT amount FROM platform_bookings WHERE id = $1', [b.id])).rows[0].amount, 7000)
  good(await a.put(`${url}/${b.id}`).send(platform({ ...dates, amount: 8000, seenAt: await seen() })))
  const now = await seen(), both = await Promise.all([1, 2].map(n => a.put(`${url}/${b.id}`).send(platform({ ...dates, amount: 9000 + n, seenAt: now }))))
  assert.deepEqual(both.map(r => r.status).sort(), [200, 400], 'at the same moment')
  const calendar = good(await a.get('/api/v1/admin/bookings/dates')).find(x => x.id === b.id)
  assert.equal(new Date(calendar.platform.updatedAt).toISOString(), new Date(await seen()).toISOString(), 'Availability opens the same form')
  await db.query('DELETE FROM platform_bookings')
})

// every route of the app, read from Express itself: a new route is in here without anybody thinking of it
function routes(stack, base = '') {
  return stack.flatMap(l => {
    if (l.route) return Object.keys(l.route.methods).map(m => [m, base + l.route.path])
    if (!l.handle?.stack) return []
    const p = l.regexp.fast_slash ? '' : l.regexp.source.replace('^\\/', '/').replace('\\/?(?=\\/|$)', '').replaceAll('\\/', '/').replaceAll('\\', '')
    return routes(l.handle.stack, base + p)
  })
}
const ID = 'a'.repeat(24)
const fill = (p, v) => p.replace(/:\w+/g, () => encodeURIComponent(v))

test('no admin route answers without a login, or to a normal user', async () => {
  const user = request.agent(app)
  good(await user.post('/api/v1/auth/register').send({ name: 'Visitor', email: 'v@site.test', password: 'Visitor123' }))
  const all = routes(app._router.stack).filter(([, p]) => /^\/api\/(v1\/admin|media)|^\/api\/upload$/.test(p))
  assert.ok(all.length > 80, `${all.length} routes found`)
  for (const [m, p] of all) {
    if (m === '_all') continue
    assert.equal((await request(app)[m](fill(p, ID)).send(m === 'get' ? undefined : {})).status, 401, `${m} ${p}, nobody`)
    assert.equal((await user[m](fill(p, ID)).send(m === 'get' ? undefined : {})).status, 403, `${m} ${p}, a user`)
  }
})

test('junk on every route is refused with a clear answer, never a crash (500)', async () => {
  const bad = []
  const log = console.error; console.error = () => {}
  try {
    for (const [m, p] of routes(app._router.stack)) {
      if (m === '_all' || /logout|admin\/login|auth\/login|register|password/.test(p) || (m === 'delete' && /login/.test(p))) continue
      const ids = p.includes(':') ? [ID, '1', "' OR 1=1 --", '../../etc/passwd', '%00', '😀', '9'.repeat(400), '__proto__'] : ['']
      for (const id of ids) {
        const q = m === 'get' ? ['', '?page=-1&limit=abc', '?search=%00%27%22&page=1e9', '?search[]=x&year[]=1&month=9999-99&from=x&to=x', `?from=${iso(0)}&year=2026&month=2026-02&days=99999`] : ['']
        const bodies = m === 'get' ? [undefined] : [{}, [], { id: null, name: { $ne: 1 }, data: 'x' }, { propertyId: '__proto__', dates: ['2026-99-99'], open: 1, kept: 1e99, amount: -1 }]
        for (const x of q) for (const b of bodies) {
          const r = await a[m](fill(p, id) + x).send(b)
          if (r.status >= 500) bad.push(`${m} ${p} id=${id.slice(0, 20)} ${x} ${JSON.stringify(b)} → ${r.status} ${r.body.debug ?? ''}`)
        }
      }
    }
  } finally { console.error = log }
  assert.deepEqual([...new Set(bad)], [])
})
