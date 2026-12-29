// Regression tests for the QA findings B1–B13 (one or more tests per finding, named after it).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-reg-uploads-'))
let request, app, env, connectDB, disconnectDB, sql, newId

before(async () => {
  const dbUrl = await freshTestDb()
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: dbUrl, JWT_SECRET: 'z'.repeat(48), UPLOAD_DIR: uploadDir,
    CORS_ORIGINS: 'https://funstay.example',
  })
  ;({ default: request } = await import('supertest'))
  ;({ env } = await import('../src/config/env.js'))
  ;({ connectDB, disconnectDB, query: sql, newId } = await import('../src/config/db.js'))
  const { createApp } = await import('../src/app.js')
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp()
})
after(async () => { await disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

let ipN = 0
const ip = () => `10.${50 + Math.floor(++ipN / 62500)}.${Math.floor(ipN / 250) % 250}.${ipN % 250}`
const login = async (username, password) => { const a = request.agent(app); const r = await a.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username, password }); assert.equal(r.status, 200, JSON.stringify(r.body)); return a }
const adminAgent = () => login('admin', 'Admin12345')
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const getContent = async a => (await a.get('/api/content')).body
const save = async (a, change) => { const c = await getContent(a); change?.(c); return a.put('/api/content').send(c) }
const enquire = body => request(app).post('/api/v1/enquiries').set('X-Forwarded-For', ip()).send(body)
// supertest opens a throwaway server per request; under heavy machine load a parallel burst can get a socket reset.
// Blocking a date is idempotent, so such a transport hiccup is simply retried.
const retry = async (fn, n = 3) => { for (let i = 0; ; i++) { try { return await fn() } catch (e) { if (i >= n || !/ECONNRESET|socket hang up|EPIPE/.test(String(e?.message))) throw e } } }
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
// direct database checks (PostgreSQL)
const dbCount = async (table, where = '', params = []) => Number((await sql(`SELECT count(*) FROM ${table} ${where}`, params)).rows[0].count)
const row = async (text, params) => (await sql(text, params)).rows[0]

test('B13: reading content/settings does not write to the database (and still works on an empty database)', async () => {
  assert.equal(await dbCount('settings'), 0)
  let r = await request(app).get('/api/content')
  assert.equal(r.status, 200); assert.equal(r.body.version, '0'); assert.equal(r.body.hero.buttonLink, '/farmhouses-in-gurgaon', 'defaults created on first read')
  const before = (await row('SELECT * FROM settings')).updatedAt
  await new Promise(res => setTimeout(res, 15))
  r = await request(app).get('/api/content'); assert.equal(r.status, 200)
  r = await request(app).get('/api/v1/settings'); assert.equal(r.status, 200)
  assert.equal((await row('SELECT * FROM settings')).updatedAt.getTime(), before.getTime(), 'no write on read')
  assert.equal(await dbCount('settings'), 1)
})

test('B1a: a live property missing from a full save goes to Recovery; missing from Recovery too → deleted for good', async () => {
  const a = await adminAgent()
  let r = await save(a, c => { c.properties = [{ id: '1', title: 'One', images: ['/1.jpg'] }, { id: '2', title: 'Two' }, { id: '3', title: 'Three' }]; c.trash = [] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  // "wipe the site" request: no properties, no trash
  r = await save(a, c => { c.properties = []; c.trash = [] }); assert.equal(r.status, 200)
  let c = await getContent(a)
  assert.deepEqual(c.properties, []); assert.deepEqual(c.trash.map(p => p.id).sort(), ['1', '2', '3'], 'nothing destroyed')
  assert.ok(c.trash.every(p => p.deletedAt)); assert.equal(c.trash.find(p => p.id === '1').images[0], '/1.jpg', 'data kept')
  assert.deepEqual((await request(app).get('/api/content')).body.properties, [], 'not public any more')
  // restore two (what the admin UI does: move from trash to properties); leave '3' out of both → permanent delete
  r = await save(a, c2 => { c2.properties = c2.trash.filter(p => p.id !== '3').sort((x, y) => x.id - y.id).map(({ deletedAt, ...p }) => p); c2.trash = [] })
  assert.equal(r.status, 200)
  c = await getContent(a)
  assert.deepEqual(c.properties.map(p => p.id), ['1', '2']); assert.deepEqual(c.trash, [])
  assert.equal(await dbCount('properties', `WHERE "publicId" = '3'`), 0)
})

test('B1b: PUT /api/content without a version is refused', async () => {
  const a = await adminAgent()
  const { version, nextPropertyId, ...c } = await getContent(a)
  const r = await a.put('/api/content').send(c)
  assert.equal(r.status, 400); assert.equal(r.body.error, 'Your admin page is out of date. Reload it and save again.')
  assert.equal((await a.put('/api/content').send({ ...c, version: 12 })).status, 400, 'version must be text')
  assert.equal((await getContent(a)).version, version, 'nothing saved')
})

test('B1c: sections that are not sent (contact, stayTypes) are left alone by a full save', async () => {
  const a = await adminAgent()
  let r = await a.patch('/api/v1/settings').send({ contact: { formTitle: 'Talk to us', phones: [{ number: '+91 99999 00000', whatsapp: '919999900000' }] }, stayTypes: { farm: { label: 'Villas' } } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const { contact, stayTypes, ...c } = await getContent(a)
  r = await a.put('/api/content').send({ ...c, hero: { ...c.hero, title: 'Only hero changed' } }); assert.equal(r.status, 200, JSON.stringify(r.body))
  const now = await getContent(a)
  assert.equal(now.hero.title, 'Only hero changed')
  assert.equal(now.contact.formTitle, 'Talk to us'); assert.equal(now.contact.phones[0].whatsapp, '919999900000')
  assert.equal(now.stayTypes.farm.label, 'Villas')
})

test('B1d: every full save makes a backup; list, restore, newest 20 kept, admin only', async () => {
  const a = await adminAgent()
  assert.equal((await save(a, c => { c.hero.title = 'Before the mistake'; c.properties = [{ id: '1', title: 'One' }, { id: '2', title: 'Two' }]; c.trash = [] })).status, 200)
  assert.equal((await save(a, c => { c.hero.title = 'Mistake'; c.properties = [{ id: '1', title: 'Wrong name' }]; c.trash = [] })).status, 200)
  let r = await a.get('/api/v1/admin/backups'); assert.equal(r.status, 200)
  const b = r.body.data[0]
  assert.deepEqual(Object.keys(b).sort(), ['createdAt', 'id', 'properties', 'trash', 'version'], 'no heavy content in the list')
  assert.equal(b.properties, 2); assert.equal(b.trash, 0)
  const versionBefore = (await getContent(a)).version, backupsBefore = r.body.data.length
  r = await a.post(`/api/v1/admin/backups/${b.id}/restore`); assert.equal(r.status, 200, JSON.stringify(r.body))
  const now = await getContent(a)
  assert.equal(r.body.data.version, now.version); assert.notEqual(now.version, versionBefore, 'restore counts as a change')
  assert.equal(now.hero.title, 'Before the mistake'); assert.deepEqual(now.properties.map(p => [p.id, p.title]), [['1', 'One'], ['2', 'Two']])
  r = await a.get('/api/v1/admin/backups')
  assert.equal(r.body.data.length, Math.min(20, backupsBefore + 1), 'the state before the restore was backed up too')
  assert.equal((await a.post('/api/v1/admin/backups/507f1f77bcf86cd799439011/restore')).status, 404)
  assert.equal((await a.post('/api/v1/admin/backups/nope/restore')).status, 400)
  assert.equal((await request(app).get('/api/v1/admin/backups')).status, 401)
  assert.equal((await request(app).post(`/api/v1/admin/backups/${b.id}/restore`)).status, 401)
  for (let i = 0; i < 22; i++) assert.equal((await save(a, c => { c.hero.title = `Save ${i}` })).status, 200)
  r = await a.get('/api/v1/admin/backups')
  assert.equal(r.body.data.length, 20); assert.ok(r.body.data[0].createdAt >= r.body.data[19].createdAt, 'newest first')
})

test('B1e: property ids in a full save must be real ids; duplicates are refused', async () => {
  const a = await adminAgent()
  for (const bad of [{ a: 1 }, null, true, ['1'], '', 'a b', '../x', 'x'.repeat(21), 1.5])
    assert.equal((await save(a, c => { c.properties.push({ id: bad, title: 'Bad id' }) })).status, 400, `id ${JSON.stringify(bad)}`)
  let r = await save(a, c => { c.properties.push({ id: 77, title: 'Number id' }) }); assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok((await getContent(a)).properties.some(p => p.id === '77'), 'number turned into text')
  r = await save(a, c => { c.properties.push({ id: '77', title: 'Again' }) })
  assert.equal(r.status, 400); assert.match(r.body.error, /same id \(77\)/)
  r = await save(a, c => { c.trash.push({ id: '1', title: 'Also in trash' }) })
  assert.equal(r.status, 400, 'duplicate across properties + trash'); assert.match(r.body.error, /same id/)
  assert.equal((await getContent(a)).properties.filter(p => p.id === '77').length, 1)
})

test('B2: a property id is never reused after a permanent delete (v1 API and full save)', async () => {
  const a = await adminAgent()
  const p1 = (await a.post('/api/v1/admin/properties').send({ title: 'Seq one' })).body.data
  await a.delete(`/api/v1/admin/properties/${p1.id}`)
  assert.equal((await a.delete(`/api/v1/admin/properties/${p1.id}/permanent`)).status, 204)
  const p2 = (await a.post('/api/v1/admin/properties').send({ title: 'Seq two' })).body.data
  assert.equal(Number(p2.id), Number(p1.id) + 1, 'not the deleted id again')

  // full save adds id 5000, then deletes it permanently (two saves, like the admin UI)
  assert.equal((await save(a, c => { c.properties.push({ id: '5000', title: 'Big id' }) })).status, 200)
  assert.equal((await getContent(a)).nextPropertyId, '5001')
  assert.equal((await save(a, c => { c.trash.push(...c.properties.filter(p => p.id === '5000')); c.properties = c.properties.filter(p => p.id !== '5000') })).status, 200)
  assert.equal((await save(a, c => { c.trash = [] })).status, 200)
  assert.equal(await dbCount('properties', `WHERE "publicId" = '5000'`), 0)
  const c = await getContent(a)
  assert.equal(c.nextPropertyId, '5001', 'admin UI is told the next free id')
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'After big id' })).body.data.id, '5001')
  assert.equal((await getContent(a)).nextPropertyId, '5002')

  // a property that existed before the counter did (counter behind), deleted permanently
  await sql('UPDATE settings SET "propertySeq" = 0')
  await a.delete('/api/v1/admin/properties/5001'); await a.delete('/api/v1/admin/properties/5001/permanent')
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Old data' })).body.data.id, '5002')

  // the counter is internal
  const pub = (await request(app).get('/api/content')).body
  assert.equal(pub.nextPropertyId, undefined); assert.equal(pub.propertySeq, undefined)
  assert.equal((await request(app).get('/api/v1/settings')).body.data.propertySeq, undefined)
})

test('B3: every v1 content write bumps the version, so a stale full save gets 409', async () => {
  const a = await adminAgent()
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Versioned' })).body.data
  const ids = async () => (await a.get('/api/v1/admin/properties')).body.data.map(x => x.id)
  const writes = {
    create: () => a.post('/api/v1/admin/properties').send({ title: 'Another' }),
    update: () => a.patch(`/api/v1/admin/properties/${p.id}`).send({ price: '₹1' }),
    hide: () => a.patch(`/api/v1/admin/properties/${p.id}/hide`),
    unhide: () => a.patch(`/api/v1/admin/properties/${p.id}/unhide`),
    availability: () => a.patch(`/api/v1/admin/properties/${p.id}/availability`).send({ block: ['2031-01-01'] }),
    reorder: async () => a.put('/api/v1/admin/properties/order').send({ ids: (await ids()).reverse() }),
    delete: () => a.delete(`/api/v1/admin/properties/${p.id}`),
    restore: () => a.post(`/api/v1/admin/properties/${p.id}/restore`),
    'delete again': () => a.delete(`/api/v1/admin/properties/${p.id}`),
    purge: () => a.delete(`/api/v1/admin/properties/${p.id}/permanent`),
    settings: () => a.patch('/api/v1/settings').send({ hero: { title: 'Via PATCH' } }),
  }
  for (const [name, write] of Object.entries(writes)) {
    const stale = await getContent(a)
    const r = await write(); assert.ok(r.status < 300, `${name}: ${r.status} ${JSON.stringify(r.body)}`)
    assert.ok(Number((await getContent(a)).version) > Number(stale.version), `${name} bumps the version`)
    assert.equal((await a.put('/api/content').send(stale)).status, 409, `${name}: stale full save refused`)
  }
  assert.equal((await getContent(a)).hero.title, 'Via PATCH', 'the v1 change survived')
})

test('B4: PATCH /settings with part of a section keeps the rest of it', async () => {
  const a = await adminAgent()
  assert.equal((await save(a, c => {
    c.hero = { title: 'Hero', buttonText: 'Go', buttonLink: '/farmhouses-in-gurgaon', slides: [{ image: '/s1.jpg', alt: 'one' }, { image: '/s2.jpg', alt: 'two' }] }
    c.contact = { formTitle: 'Form', formSubtitle: 'Sub', buttonText: 'Send', successTitle: 'Done', successMessage: 'Bye', phones: [{ number: '+91 1', whatsapp: '911' }] }
    c.reviews = { title: 'Reviews', items: [{ id: 1, source: 'Google', reviewer: 'X', reviewText: 'Nice', image: '', rating: 4, photos: [] }] }
  })).status, 200)
  let r = await a.patch('/api/v1/settings').send({ hero: { title: 'x' } }); assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.data.hero.title, 'x'); assert.equal(r.body.data.hero.slides.length, 2); assert.equal(r.body.data.hero.buttonText, 'Go')
  r = await a.patch('/api/v1/settings').send({ contact: {} }); assert.equal(r.status, 200)
  assert.equal(r.body.data.contact.phones.length, 1); assert.equal(r.body.data.contact.formTitle, 'Form'); assert.equal(r.body.data.contact.successMessage, 'Bye')
  r = await a.patch('/api/v1/settings').send({ stayTypes: { hotel: { label: 'Rooms' } } }); assert.equal(r.status, 200)
  r = await a.patch('/api/v1/settings').send({ stayTypes: { hotel: { color: '#112233' }, splitSections: false } }); assert.equal(r.status, 200)
  r = await a.patch('/api/v1/settings').send({ hero: { slides: [{ image: '/only.jpg' }] } }); assert.equal(r.status, 200)
  const c = await getContent(a)
  assert.deepEqual(c.hero.slides, [{ image: '/only.jpg', alt: '' }], 'a sent array replaces the array'); assert.equal(c.hero.title, 'x')
  assert.equal(c.stayTypes.hotel.label, 'Rooms'); assert.equal(c.stayTypes.hotel.color, '#112233'); assert.equal(c.stayTypes.splitSections, false)
  assert.equal(c.reviews.items.length, 1); assert.equal(c.reviews.title, 'Reviews')
  assert.equal((await a.patch('/api/v1/settings').send({ nope: 1 })).status, 400)
})

test('B5: availability is atomic (parallel blocks all persist), sorted, rejects contradictions, capped at 3000', async () => {
  const a = await adminAgent()
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Calendar' })).body.data
  const url = `/api/v1/admin/properties/${p.id}/availability`
  const dates = Array.from({ length: 10 }, (_, i) => `2032-03-${String(28 - i * 2).padStart(2, '0')}`)
  const rs = await Promise.all(dates.map(d => retry(() => a.patch(url).send({ block: [d] }))))
  assert.ok(rs.every(r => r.status === 200), JSON.stringify(rs.map(r => r.status)))
  let got = (await a.get('/api/v1/admin/properties')).body.data.find(x => x.id === p.id).bookedDates
  assert.deepEqual(got, [...dates].sort(), 'all 10 parallel blocks kept, in date order')
  assert.deepEqual((await row('SELECT "bookedDates" FROM properties WHERE "publicId" = $1', [p.id])).bookedDates, [...dates].sort(), 'stored in order too')
  const mixed = await Promise.all([retry(() => a.patch(url).send({ unblock: [dates[0]] })), retry(() => a.patch(url).send({ block: ['2032-01-01', dates[1]] })), retry(() => a.patch(url).send({ unblock: [dates[2]] }))])
  assert.ok(mixed.every(r => r.status === 200))
  got = (await a.get(`/api/v1/properties/${p.id}`)).body.data.bookedDates
  assert.deepEqual(got, ['2032-01-01', ...dates.filter((_, i) => i !== 0 && i !== 2)].sort(), 'no duplicates, parallel block + unblock both applied')
  let r = await a.patch(url).send({ block: ['2032-05-01'], unblock: ['2032-05-01'] })
  assert.equal(r.status, 400); assert.match(r.body.error, /same date/)

  const many = []; for (const d = new Date(Date.UTC(2033, 0, 1)); many.length < 3001; d.setUTCDate(d.getUTCDate() + 1)) many.push(d.toISOString().slice(0, 10))
  await a.patch(url).send({ unblock: got })
  for (let i = 0; i < 3; i++) assert.equal((await a.patch(url).send({ block: many.slice(i * 1000, i * 1000 + 1000) })).status, 200)
  r = await a.patch(url).send({ block: [many[3000]] })
  assert.equal(r.status, 400); assert.match(r.body.error, /at most 3000/)
  assert.equal((await a.patch(url).send({ block: [many[5]] })).status, 200, 're-blocking an already blocked date is fine at the cap')
  assert.equal((await row('SELECT "bookedDates" FROM properties WHERE "publicId" = $1', [p.id])).bookedDates.length, 3000)
  assert.equal((await a.patch('/api/v1/admin/properties/nope/availability').send({ block: ['2032-01-01'] })).status, 404)
  await a.delete(`/api/v1/admin/properties/${p.id}`)
})

test('B6: two admins acting on each other at the same moment can never remove the last active admin', async () => {
  const root = await adminAgent()
  const mk = async n => (await root.post('/api/v1/admin/users').send({ name: `Racer ${n}`, email: `racer${n}@test.com`, password: 'racer1234', role: 'admin', username: `racer${n}` })).body.data
  const activeAdmins = () => dbCount('users', `WHERE role = 'admin' AND status = 'active'`)
  const actions = {
    block: (ag, id) => ag.patch(`/api/v1/admin/users/${id}/block`).send({}),
    delete: (ag, id) => ag.delete(`/api/v1/admin/users/${id}`),
    demote: (ag, id) => ag.patch(`/api/v1/admin/users/${id}`).send({ role: 'user' }),
  }
  let n = 0
  for (const [name, act] of Object.entries(actions)) for (let round = 0; round < 4; round++) {
    const x = await mk(++n), y = await mk(++n)
    const ax = await login(x.username, 'racer1234'), ay = await login(y.username, 'racer1234')
    await sql(`UPDATE users SET status = 'blocked' WHERE email = 'admin@test.com'`) // only the two racers are active admins now
    const [r1, r2] = await Promise.all([act(ax, y.id), act(ay, x.id)])
    const left = await activeAdmins()
    await sql(`UPDATE users SET status = 'active' WHERE email = 'admin@test.com'`)
    assert.ok(left >= 1, `${name}: an active admin is left (statuses ${r1.status}/${r2.status})`)
    assert.ok(!(r1.status < 300 && r2.status < 300), `${name}: both cannot succeed`)
    for (const r of [r1, r2]) if (r.status >= 400) assert.ok([400, 401, 403].includes(r.status), `${name}: clean refusal, got ${r.status}`)
    await sql(`DELETE FROM users WHERE email LIKE 'racer%'`)
  }
  // sequential rule unchanged: the last active admin cannot be blocked / deleted / demoted
  const x = await mk(++n), ax = await login(x.username, 'racer1234')
  const rootId = (await root.get('/api/v1/users/me')).body.data.id
  await root.patch(`/api/v1/admin/users/${x.id}/block`).send({})
  assert.equal((await ax.get('/api/v1/users/me')).status, 401)
  await root.patch(`/api/v1/admin/users/${x.id}/unblock`)
  const ax2 = await login(x.username, 'racer1234')
  assert.equal((await ax2.delete(`/api/v1/admin/users/${rootId}`)).status, 204, 'with two admins one may delete the other')
  assert.equal(await activeAdmins(), 1)
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  await sql(`DELETE FROM users WHERE email LIKE 'racer%'`)
})

test('B7a: the same enquiry sent again within 10 minutes is stored once (also when sent 5× at the same moment)', async () => {
  const body = { name: 'Double Click', phone: '98765 11111', email: 'dc@test.com', propertyId: '1', propertyTitle: 'One', checkIn: day(10), checkOut: day(12), guests: '4', message: 'Is it free?', source: 'property' }
  const rs = await Promise.all(Array.from({ length: 5 }, () => enquire(body)))
  assert.ok(rs.every(r => r.status === 201), JSON.stringify(rs.map(r => [r.status, r.body])))
  assert.equal(new Set(rs.map(r => r.body.data.id)).size, 1, 'all five get the same enquiry id')
  assert.equal(await dbCount('enquiries', `WHERE name = 'Double Click'`), 1)
  const again = await enquire({ ...body, name: '  Double Click ' })
  assert.equal(again.status, 201); assert.equal(again.body.data.id, rs[0].body.data.id, 'later repeat (same after trimming) → same id')
  assert.equal((await enquire({ ...body, message: 'Different question' })).status, 201)
  assert.equal(await dbCount('enquiries', `WHERE name = 'Double Click'`), 2, 'a different message is a new enquiry')
  // 11 minutes later the same form is a new enquiry
  await sql('UPDATE enquiries SET "createdAt" = $1 WHERE id = $2', [new Date(Date.now() - 11 * 60_000), rs[0].body.data.id]) // createdAt is never changed by the app
  const later = await enquire(body)
  assert.equal(later.status, 201); assert.notEqual(later.body.data.id, rs[0].body.data.id)
  assert.equal(await dbCount('enquiries', `WHERE name = 'Double Click'`), 3)
  const a = await adminAgent()
  assert.equal((await a.get('/api/v1/admin/enquiries?search=Double')).body.data[0].dedupeKey, undefined, 'internal field not exposed')
})

test('B7b–d: enquiry dates must be realistic, phone needs 7 digits, honeypot gets a fake success', async () => {
  const ok = { name: 'Dates', phone: '9876522222' }
  let r = await enquire({ ...ok, checkIn: day(-2), checkOut: day(3) }); assert.equal(r.status, 400); assert.match(r.body.error, /check-in date is in the past/)
  r = await enquire({ ...ok, checkIn: '1999-01-01' }); assert.equal(r.status, 400)
  r = await enquire({ ...ok, checkIn: day(800), checkOut: day(802) }); assert.equal(r.status, 400); assert.match(r.body.error, /too far in the future/)
  r = await enquire({ ...ok, checkIn: day(5), checkOut: '9999-12-31' }); assert.equal(r.status, 400); assert.match(r.body.error, /check-out date is too far/)
  r = await enquire({ ...ok, checkOut: day(-30) }); assert.equal(r.status, 400)
  assert.equal((await enquire({ ...ok, checkIn: day(-1), checkOut: day(1) })).status, 201, 'yesterday is allowed (time zones)')
  assert.equal((await enquire({ ...ok, checkIn: day(700), checkOut: day(703), message: 'far' })).status, 201)

  for (const phone of ['-------', '- - - - - - -', '+12345-', '12-34-56'])
    assert.equal((await enquire({ name: 'Phone', phone })).status, 400, phone)
  assert.equal((await enquire({ name: 'Phone', phone: '+91 98-76-5' })).status, 201)

  const count = await dbCount('enquiries')
  r = await enquire({ name: 'Bot', phone: '9876543210', website: 'http://spam.example' })
  assert.equal(r.status, 201); assert.equal(r.body.success, true); assert.match(r.body.data.id, /^[0-9a-f]{24}$/); assert.match(r.body.data.message, /Thank you/)
  assert.doesNotMatch(JSON.stringify(r.body), /spam/i)
  assert.equal((await enquire({ website: { x: 1 } })).status, 201, 'even with an otherwise invalid form')
  assert.equal(await dbCount('enquiries'), count, 'nothing stored')
  assert.equal((await enquire({ name: 'Human', phone: '9876543299', website: '' })).status, 201, 'empty honeypot is a real person')
  assert.equal(await dbCount('enquiries'), count + 1)
})

test('B7e: enquiry rate limit is 20 per 15 minutes per address', async () => {
  const statuses = []
  for (let i = 0; i < 21; i++) statuses.push((await request(app).post('/api/v1/enquiries').set('X-Forwarded-For', '10.200.0.1').send({})).status)
  assert.ok(statuses.slice(0, 20).every(s => s === 400), JSON.stringify(statuses)); assert.equal(statuses[20], 429)
})

test('B8: unsafe links (javascript:, data:, //host) are refused everywhere; the real seed file still validates', async () => {
  const a = await adminAgent()
  const bad = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>1</script>', '//evil.example/x.jpg', '/\\evil.example', 'vbscript:x', 'uploads/x.jpg']
  for (const u of bad) {
    assert.equal((await save(a, c => { c.hero.buttonLink = u })).status, 400, `hero.buttonLink ${u}`)
    // photos: older content may hold site paths without the leading slash, so only real schemes / other hosts are refused
    assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Bad', images: [u] })).status, u === 'uploads/x.jpg' ? 201 : 400, `images ${u}`)
  }
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Bad', images: ['java\tscript:alert(1)'] })).status, 400, 'tab inside the scheme')
  const u = bad[0]
  const cases = {
    'hero slide': c => { c.hero.slides = [{ image: u, alt: '' }] },
    'reel video': c => { c.trustedBy.reels = [{ id: 1, title: '', subtitle: '', videoUrl: u }] },
    'review image': c => { c.reviews.items = [{ id: 1, source: '', reviewer: '', reviewText: '', image: u, rating: 5, photos: [] }] },
    'review photo': c => { c.reviews.items = [{ id: 1, source: '', reviewer: '', reviewText: '', image: '', rating: 5, photos: [u] }] },
    'property image': c => { c.properties[0].images = ['/ok.jpg', u] },
    'cover image': c => { c.properties[0].coverImage = u },
    'listing logo': c => { c.properties[0].listings = [{ platform: 'custom', name: 'X', url: 'https://x.example', logo: u }] },
  }
  for (const [name, change] of Object.entries(cases)) {
    const r = await save(a, change); assert.equal(r.status, 400, name); assert.match(r.body.error, /URL must start with \/ or https:\/\//, name)
  }
  assert.match((await save(a, cases['property image'])).body.error, /^properties\.0\.images\.1: /, 'the message names the field')
  assert.equal((await a.patch('/api/v1/settings').send({ hero: { buttonLink: u } })).status, 400)
  assert.equal((await a.patch('/api/v1/admin/properties/1').send({ coverImage: u })).status, 400)
  // good values
  let r = await save(a, c => {
    c.hero.buttonLink = 'https://example.com/book'; c.hero.slides = [{ image: '/uploads/a.jpg', alt: '' }, { image: 'HTTP://cdn.example/b.jpg', alt: '' }]
    c.properties[0].images = ['/x.jpg', 'https://cdn.example/y.jpg']; c.properties[0].coverImage = ''
  })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  r = await save(a, c => { c.hero.buttonLink = '' }); assert.equal(r.status, 200)
  assert.equal((await getContent(a)).hero.buttonLink, '/farmhouses-in-gurgaon', 'an emptied button link falls back to the default')

  const seed = path.resolve(import.meta.dirname, '../../data/content.json')
  if (fs.existsSync(seed)) {
    const { contentBody } = await import('../src/modules/legacy/legacy.validation.js')
    const file = JSON.parse(fs.readFileSync(seed, 'utf8')), example = { id: '1', title: 'Example', images: ['/Images/a.jpg'], bookedDates: ['2030-01-01'] }
    // the file itself may hold no properties (they live in the database): one is added so that part is always checked too
    const properties = [...file.properties, ...(file.properties.some(p => String(p.id) === '1') ? [] : [example])]
    const parsed = contentBody.safeParse({ ...file, properties })
    assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3)))
    assert.equal(parsed.data.version, undefined, 'seed needs no version'); assert.equal(parsed.data.properties.length, properties.length, 'no property is dropped')
  }
})

test('B9: bad client input gives 400, never 500', async () => {
  const a = await adminAgent()
  for (const u of ['/api/v1/admin/users?search=%00', '/api/v1/admin/users?search=a%00b%01%1f', '/api/v1/admin/enquiries?search=%00', '/api/v1/admin/enquiries?search=x%00y']) {
    const r = await a.get(u); assert.equal(r.status, 200, `${u} → ${r.status} ${JSON.stringify(r.body)}`)
  }
  assert.equal((await a.get('/api/v1/admin/users?search=adm%00in')).body.meta.total, 1, 'control characters are ignored in search')
  for (const u of ['/api/v1/properties/%E0%A4%A', '/api/v1/admin/users/%ZZ', '/api/v1/admin/properties/%/hide']) {
    const r = await a.get(u); assert.equal(r.status === 400 || r.status === 404, true, `${u} → ${r.status}`); assert.equal(r.body.success, false)
  }
  assert.equal((await a.get('/api/v1/properties/%E0%A4%A')).status, 400)
  assert.equal((await a.get('/api/v1/properties/%E0%A4%A')).body.error, 'Malformed URL')
  for (const url of ['/api/upload', '/api/v1/admin/uploads']) {
    let r = await a.post(url).set('Content-Type', 'multipart/form-data').send('junk')
    assert.equal(r.status, 400, `no boundary ${url}: ${r.status}`)
    r = await a.post(url).set('Content-Type', 'multipart/form-data; boundary=xyz').send('--xyz\r\nContent-Disposition: form-data; name="files"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\n\xff\xd8\xff')
    assert.equal(r.status, 400, `truncated multipart ${url}: ${r.status} ${JSON.stringify(r.body)}`)
    r = await a.post(url).set('Content-Type', 'multipart/form-data; boundary=xyz').send('--xyz\r\nContent-Disposition: form-data; name="files"; filename="a\0b.jpg"\r\nContent-Type: image/jpeg\r\n\r\nxxxx\r\n--xyz--\r\n')
    assert.equal(r.status, 400, `NUL in file name ${url}: ${r.status}`)
  }
  await new Promise(res => setTimeout(res, 100))
  assert.deepEqual(fs.readdirSync(uploadDir), [], 'nothing left on disk')
})

test('B10: phone "" clears the phone; no admin reset of own password; reorder refuses duplicates; 1000-property limit', async () => {
  const a = await adminAgent()
  // own profile
  let r = await a.patch('/api/v1/users/me').send({ phone: '+91 98765 43210' }); assert.equal(r.body.data.phone, '+91 98765 43210')
  r = await a.patch('/api/v1/users/me').send({ phone: '' }); assert.equal(r.status, 200); assert.equal(r.body.data.phone, undefined)
  assert.equal((await row(`SELECT phone FROM users WHERE email = 'admin@test.com'`)).phone, null, 'really removed')
  // admin update of someone else
  const u = (await a.post('/api/v1/admin/users').send({ name: 'Has Phone', email: 'phone@test.com', password: 'phone1234', phone: '9876543210' })).body.data
  assert.equal(u.phone, '9876543210')
  r = await a.patch(`/api/v1/admin/users/${u.id}`).send({ phone: '', name: 'No Phone' }); assert.equal(r.status, 200)
  assert.equal(r.body.data.phone, undefined); assert.equal(r.body.data.name, 'No Phone')
  assert.equal((await row('SELECT phone FROM users WHERE id = $1', [u.id])).phone, null)
  // own password only through "change password"
  const me = (await a.get('/api/v1/users/me')).body.data
  r = await a.patch(`/api/v1/admin/users/${me.id}/password`).send({ password: 'Hijacked123' })
  assert.equal(r.status, 400); assert.match(r.body.error, /Change password/)
  assert.equal((await a.get('/api/v1/users/me')).status, 200, 'still logged in, password unchanged')
  assert.equal((await a.patch(`/api/v1/admin/users/${u.id}/password`).send({ password: 'Other12345' })).status, 200, 'other users: still possible')
  // reorder
  const ids = (await a.get('/api/v1/admin/properties')).body.data.map(p => p.id); assert.ok(ids.length >= 3)
  r = await a.put('/api/v1/admin/properties/order').send({ ids: [ids[0], ids[0], ...ids.slice(2)] })
  assert.equal(r.status, 400, 'same length, one id twice'); assert.match(r.body.error, /exactly once/)
  assert.deepEqual((await a.get('/api/v1/admin/properties')).body.data.map(p => p.id), ids, 'order untouched')
  // limit
  const live = await dbCount('properties', 'WHERE "deletedAt" IS NULL')
  await sql(`INSERT INTO properties ("publicId", title, "order") SELECT 'fill-' || i, 'Filler', 2000 + i FROM generate_series(0, $1 - 1) AS i`, [1000 - live])
  r = await a.post('/api/v1/admin/properties').send({ title: 'One too many' })
  assert.equal(r.status, 400); assert.match(r.body.error, /at most 1000/)
  await sql(`DELETE FROM properties WHERE "publicId" LIKE 'fill-%'`)
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Fits again' })).status, 201)
})

test('B11a: state-changing requests from another website (Origin) are blocked; own site and non-browser clients pass', async () => {
  const a = await adminAgent()
  const hide = () => a.patch('/api/v1/admin/properties/1/hide')
  let r = await hide().set('Origin', 'https://evil.example')
  assert.equal(r.status, 403); assert.equal(r.body.success, false)
  assert.equal((await a.get('/api/content')).body.properties.find(p => p.id === '1').hidden, false, 'nothing changed')
  assert.equal((await hide().set('Origin', 'null')).status, 403)
  assert.equal((await request(app).post('/api/admin/login').set('Origin', 'https://evil.example').send({ username: 'admin', password: 'Admin12345' })).status, 403)
  assert.equal((await request(app).post('/api/v1/enquiries').set('Origin', 'https://evil.example').set('X-Forwarded-For', ip()).send({ name: 'CSRF', phone: '9876500000' })).status, 403)
  // the host only *contains* ours / differs by port
  assert.equal((await hide().set('Origin', 'https://funstay.example.evil.example')).status, 403)
  assert.equal((await hide().set('Host', 'api.internal:5050').set('X-Forwarded-Host', 'www.site.example').set('Origin', 'https://www.site.example:8443')).status, 403)
  // allowed: CORS_ORIGINS, same host through the Next.js proxy (X-Forwarded-Host), same host directly, no Origin, reads
  assert.equal((await hide().set('Origin', 'https://funstay.example')).status, 200)
  assert.equal((await a.patch('/api/v1/admin/properties/1/unhide').set('Host', 'localhost:5050').set('X-Forwarded-Host', 'www.site.example').set('Origin', 'https://www.site.example')).status, 200)
  assert.equal((await hide().set('Host', 'localhost:5050').set('Origin', 'http://localhost:5050')).status, 200)
  assert.equal((await a.patch('/api/v1/admin/properties/1/unhide')).status, 200, 'no Origin header (curl, server-to-server)')
  assert.equal((await a.get('/api/content').set('Origin', 'https://evil.example')).status, 200, 'reads are not affected')
})

test('B11b: JSON bodies are limited to 200 kB, except the full save (5 MB)', async () => {
  const a = await adminAgent()
  const big = 'x'.repeat(300_000)
  let r = await enquire({ name: 'Big', phone: '9876543210', message: big }); assert.equal(r.status, 413)
  r = await a.patch('/api/v1/settings').send({ hero: { title: big } }); assert.equal(r.status, 413)
  r = await a.put('/api/content').send({ ...(await getContent(a)), junk: big }); assert.equal(r.status, 200, 'full save may be bigger: ' + JSON.stringify(r.body).slice(0, 200))
  r = await a.put('/api/content').send({ junk: 'x'.repeat(5_500_000) }); assert.equal(r.status, 413)
})

test('B11d: ALLOW_REGISTRATION=false turns public sign-up off', async () => {
  const body = n => ({ name: 'Sign Up', email: `signup${n}@test.com`, password: 'signup123' })
  assert.equal(env.ALLOW_REGISTRATION, true, 'default: on, nothing changes')
  assert.equal((await request(app).post('/api/v1/auth/register').set('X-Forwarded-For', ip()).send(body(1))).status, 201)
  env.ALLOW_REGISTRATION = false
  try {
    const r = await request(app).post('/api/v1/auth/register').set('X-Forwarded-For', ip()).send(body(2))
    assert.equal(r.status, 403); assert.equal(r.body.success, false)
    assert.equal(await dbCount('users', `WHERE email = 'signup2@test.com'`), 0)
    const a = await adminAgent()
    assert.equal((await a.post('/api/v1/admin/users').send(body(3))).status, 201, 'admins can still create users')
  } finally { env.ALLOW_REGISTRATION = true }
})

test('B11f: GET /api/content is not counted by the API rate limit', async () => {
  let r = await request(app).get('/api/content'); assert.equal(r.status, 200); assert.equal(r.headers.ratelimit, undefined)
  r = await request(app).get('/api/content?x=1'); assert.equal(r.headers.ratelimit, undefined)
  r = await request(app).get('/api/v1/properties'); assert.ok(r.headers.ratelimit, 'other endpoints still limited')
  r = await request(app).put('/api/content').send({}); assert.ok(r.headers.ratelimit, 'saving is still limited')
  // 650 server-side renders from one address: none refused
  const statuses = new Set()
  for (let i = 0; i < 13; i++) (await Promise.all(Array.from({ length: 50 }, () => request(app).get('/api/content').set('X-Forwarded-For', '10.201.0.1')))).forEach(x => statuses.add(x.status))
  assert.deepEqual([...statuses], [200])
})

test('B11g: uploads must be non-empty and really be the image/video they claim', async () => {
  const a = await adminAgent()
  for (const url of ['/api/upload', '/api/v1/admin/uploads']) {
    let r = await a.post(url).attach('files', Buffer.alloc(0), { filename: 'empty.jpg', contentType: 'image/jpeg' })
    assert.equal(r.status, 400, `0 bytes ${url}`); assert.match(r.body.error, /empty/)
    r = await a.post(url).attach('files', Buffer.from('<script>alert(1)</script>'), { filename: 'x.jpg', contentType: 'image/jpeg' })
    assert.equal(r.status, 400, `html as jpeg ${url}`)
    r = await a.post(url).attach('files', PNG, { filename: 'really-png.jpg', contentType: 'image/jpeg' })
    assert.equal(r.status, 400, 'PNG bytes declared as JPEG')
    r = await a.post(url).attach('files', JPG, { filename: 'ok.jpg', contentType: 'image/jpeg' }).attach('files', Buffer.from('MZ\x90\x00'), { filename: 'virus.png', contentType: 'image/png' })
    assert.equal(r.status, 400, 'one bad file rejects the batch')
  }
  await new Promise(res => setTimeout(res, 100))
  assert.deepEqual(fs.readdirSync(uploadDir), [], 'every file of a rejected batch is removed')
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(8)])
  const good = [
    [JPG, 'image/jpeg', 'jpg'], [PNG, 'image/png', 'png'], [Buffer.from('GIF89a\x01\x00'), 'image/gif', 'gif'],
    [Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]), 'image/webp', 'webp'],
    [Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypavif'), Buffer.alloc(8)]), 'image/avif', 'avif'],
    [mp4, 'video/mp4', 'mp4'], [Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from('ftypqt  ')]), 'video/quicktime', 'mov'],
    [Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]), 'video/webm', 'webm'],
  ]
  let req = a.post('/api/v1/admin/uploads')
  for (const [buf, contentType, ext] of good) req = req.attach('files', buf, { filename: `f.${ext}`, contentType })
  const r = await req
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.deepEqual(r.body.data.urls.map(u => u.split('.').pop()), good.map(g => g[2]))
  assert.equal((await request(app).get(r.body.data.urls[1])).status, 200)
})

test('B12: dashboard enquiry numbers (single pass) equal a straightforward count', async () => {
  const a = await adminAgent()
  await sql('DELETE FROM enquiries')
  const farm = (await a.post('/api/v1/admin/properties').send({ title: 'Dash Villa', propertyType: 'Farmhouse' })).body.data
  const hotel = (await a.post('/api/v1/admin/properties').send({ title: 'Dash Hotel', cardTitle: 'DH Rooms', propertyType: ' hotel ' })).body.data
  const ago = n => new Date(Date.now() - n * 86_400_000)
  const rows = []
  const statuses = ['new', 'contacted', 'closed']
  for (let i = 0; i < 60; i++) rows.push({
    name: `E${i}`, phone: '9876543210', status: statuses[i % 3], createdAt: ago(i % 20), updatedAt: ago(i % 20),
    ...[{ propertyId: farm.id }, { propertyTitle: ' dh rooms ' }, { propertyId: 'gone', propertyTitle: 'DASH VILLA' }, { propertyTitle: 'Unknown place' }, {}][i % 5],
  })
  for (const e of rows) await sql(
    'INSERT INTO enquiries (id, name, phone, status, "createdAt", "updatedAt", "propertyId", "propertyTitle") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [newId(), e.name, e.phone, e.status, e.createdAt, e.updatedAt, e.propertyId ?? null, e.propertyTitle ?? null])
  const d = (await a.get('/api/v1/admin/dashboard')).body.data
  const pf = d.propertyStats.find(p => p.id === farm.id), ph = d.propertyStats.find(p => p.id === hotel.id)
  assert.equal(pf.kind, 'farm'); assert.equal(ph.kind, 'hotel')

  // reference: the obvious (slow) way
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const weekAgo = new Date(today); weekAgo.setDate(weekAgo.getDate() - 6)
  const prev = new Date(today); prev.setDate(prev.getDate() - 13)
  const k = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const sorted = [...rows].map((r, i) => ({ ...r, group: i % 5 })).sort((x, y) => y.createdAt - x.createdAt)
  const ref = list => ({
    total: list.length, new: list.filter(e => e.status === 'new').length, contacted: list.filter(e => e.status === 'contacted').length, closed: list.filter(e => e.status === 'closed').length,
    last7Days: list.filter(e => e.createdAt >= weekAgo).length, prev7Days: list.filter(e => e.createdAt >= prev && e.createdAt < weekAgo).length,
    daily: Array.from({ length: 14 }, (_, i) => { const x = new Date(prev); x.setDate(x.getDate() + i); return { date: k(x), count: list.filter(e => k(e.createdAt) === k(x)).length } }),
  })
  const check = (got, list, label) => {
    const { recent, unassigned, ...nums } = got
    assert.deepEqual(nums, ref(list), label)
    assert.deepEqual(Object.keys(got).slice(0, 8), ['total', 'new', 'contacted', 'closed', 'last7Days', 'prev7Days', 'daily', 'recent'], `${label}: same shape`)
    assert.equal(recent.length, Math.min(5, list.length), `${label}: recent`)
    assert.deepEqual(Object.keys(recent[0]).sort(), ['createdAt', 'id', 'name', 'propertyTitle', 'source', 'status'].filter(f => f !== 'propertyTitle' || recent[0].propertyTitle !== undefined).sort())
    assert.ok(recent.every((e, i) => i === 0 || new Date(recent[i - 1].createdAt) >= new Date(e.createdAt)), `${label}: newest first`)
    assert.ok(recent.every(e => new Date(e.createdAt).getTime() >= list[Math.min(4, list.length - 1)].createdAt.getTime()), `${label}: the newest five`)
  }
  check(d.enquiries, sorted, 'site'); assert.equal(d.enquiries.unassigned, 24)
  check(pf.enquiries, sorted.filter(e => e.group === 0 || e.group === 2), 'farm property (by id + by title when the id is unknown)')
  check(ph.enquiries, sorted.filter(e => e.group === 1), 'hotel property (by card title)')
  check(d.kinds.farm.enquiries, sorted.filter(e => e.group === 0 || e.group === 2), 'kind farm'); assert.equal(d.kinds.farm.enquiries.unassigned, 0)
  check(d.kinds.hotel.enquiries, sorted.filter(e => e.group === 1), 'kind hotel')
  const empty = d.propertyStats.find(p => p.id !== farm.id && p.id !== hotel.id)
  assert.equal(empty.enquiries.total, 0); assert.deepEqual(empty.enquiries.recent, []); assert.equal(empty.enquiries.daily.length, 14)
})

// keep last: it disconnects the database for a moment
test('B11e: /health answers 503 while the database is down (same body)', async () => {
  let r = await request(app).get('/health'); assert.equal(r.status, 200); assert.equal(r.body.db, 'up')
  await disconnectDB()
  try {
    r = await request(app).get('/health')
    assert.equal(r.status, 503); assert.deepEqual(Object.keys(r.body), ['status', 'db', 'uptime']); assert.equal(r.body.db, 'down')
  } finally { await connectDB(process.env.DATABASE_URL) }
  assert.equal((await request(app).get('/health')).status, 200)
})

test('N4-01 / N2-01: wrong passwords from ever-changing IPs pause the account for unknown browsers only — the owner\'s own browser still gets in', async () => {
  const a = await adminAgent()
  const made = await a.post('/api/v1/admin/users').send({ name: 'Second Admin', email: 'lockme@test.com', username: 'lockme', password: 'Lockme12345', role: 'admin' })
  assert.equal(made.status, 201)
  // the owner's browser: has logged in before, so it holds the known-device cookie
  const owner = request.agent(app)
  const first = await owner.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'lockme', password: 'Lockme12345' })
  assert.equal(first.status, 200)
  assert.ok(first.headers['set-cookie'].some(c => /^fs_token_dev=.+HttpOnly/i.test(c)), 'known-device cookie is set, httpOnly')
  await owner.delete('/api/admin/login') // logged out, device cookie stays

  const stranger = pw => request(app).post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'lockme', password: pw })
  const statuses = []
  for (let i = 0; i < 12; i++) statuses.push((await stranger('wrong-password-' + i)).status) // every request from a "different" IP
  assert.deepEqual(statuses.slice(0, 9), Array(9).fill(401), 'first wrong tries are plain 401s')
  assert.equal(statuses[9], 429, 'the 10th wrong try pauses the account')
  assert.equal(statuses[11], 429)
  const guess = await stranger('Lockme12345')
  assert.equal(guess.status, 429, 'an unknown browser has to wait even with the right password')
  assert.match(guess.body.error, /too many wrong attempts/i)

  // …but nobody can lock the owner out: the browser that logged in before still works
  assert.equal((await owner.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'lockme', password: 'wrong-once' })).status, 401)
  assert.equal((await owner.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'lockme', password: 'Lockme12345' })).status, 200)
  // a device cookie of one account is worth nothing for another account
  const other = request.agent(app)
  await other.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'admin', password: 'Admin12345' })
  for (let i = 0; i < 10; i++) await stranger('again-' + i)
  assert.equal((await other.post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'lockme', password: 'Lockme12345' })).status, 429)

  // nothing about the counter leaks to clients
  const listed = (await a.get('/api/v1/admin/users?search=lockme')).body.data[0]
  assert.equal('failedLogins' in listed, false); assert.equal('lockUntil' in listed, false)
  // a login name that does not exist answers exactly the same way (no hint which accounts exist)
  const ghost = []
  for (let i = 0; i < 11; i++) ghost.push((await request(app).post('/api/admin/login').set('X-Forwarded-For', ip()).send({ username: 'nobody-here', password: 'x' + i })).status)
  assert.deepEqual(ghost, [...Array(9).fill(401), 429, 429])
  // another admin resets the password → usable again at once, from any browser
  assert.equal((await a.patch(`/api/v1/admin/users/${listed.id}/password`).send({ password: 'Fresh12345x' })).status, 200)
  assert.equal((await stranger('Fresh12345x')).status, 200)
  assert.equal((await row(`SELECT "failedLogins" FROM users WHERE username = 'lockme'`)).failedLogins, 0)
  await a.delete(`/api/v1/admin/users/${listed.id}`)
})

test('N2-03/04/05/07: tab trick in the button link, backup retention, restore keeps newer Recovery items, huge ids', async () => {
  const a = await adminAgent()
  for (const link of ['/\t/evil.example/x', '/\n/evil.example', '/ok path', '/\\evil.example'])
    assert.equal((await a.patch('/api/v1/settings').send({ hero: { buttonLink: link } })).status, 400, JSON.stringify(link))
  assert.equal((await a.patch('/api/v1/settings').send({ hero: { buttonLink: '/Gallery?x=1#top' } })).status, 200)

  // saving the same content again and again does not create new backups (older, different ones stay available)
  assert.equal((await save(a, c => { c.hero.title = 'Backup marker ' + Date.now() })).status, 200)
  assert.equal((await save(a)).status, 200)
  const n1 = (await a.get('/api/v1/admin/backups')).body.data.length
  for (let i = 0; i < 5; i++) assert.equal((await save(a)).status, 200)
  assert.equal((await a.get('/api/v1/admin/backups')).body.data.length, n1, 'unchanged saves add no backups')

  // restore of an older backup keeps a property that was moved to Recovery after that backup
  const made = (await a.post('/api/v1/admin/properties').send({ title: 'Made after the backup' })).body.data
  assert.equal((await save(a, c => { c.hero.title = 'state with the new property' })).status, 200) // newest backup = state before this save
  const older = (await a.get('/api/v1/admin/backups')).body.data.at(-1) // oldest backup: does not know the property
  assert.equal((await a.delete(`/api/v1/admin/properties/${made.id}`)).status, 200) // → Recovery
  assert.equal((await a.post(`/api/v1/admin/backups/${older.id}/restore`)).status, 200)
  const after = await getContent(a)
  assert.ok(after.trash.some(p => p.id === made.id), 'still in Recovery after the restore')
  await a.delete(`/api/v1/admin/properties/${made.id}/permanent`)

  // a huge numeric id cannot blow up the id counter
  const big = await save(a, c => { c.properties.push({ ...c.properties[0], id: '999999999999999' }) })
  assert.equal(big.status, 400)
  assert.ok(Number((await getContent(a)).nextPropertyId) < 1e9)
})

test('N4-04: an anonymous caller cannot make the server parse a multi-megabyte body', async () => {
  const big = JSON.stringify({ hero: {}, properties: [], pad: 'x'.repeat(600_000) })
  const anon = await request(app).put('/api/content').set('Content-Type', 'application/json').send(big)
  assert.equal(anon.status, 413)
  const a = await adminAgent()
  const c = await getContent(a); c.properties[0].description = 'y'.repeat(9000); c.pad = 'x'.repeat(600_000)
  assert.equal((await a.put('/api/content').send(c)).status, 200, 'a logged-in admin can still save a large site')
})

test('Website texts: saved by the admin, public on /api/content, cleared keys fall back, bad keys refused', async () => {
  const a = await adminAgent()
  let r = await save(a, c => { c.texts = { 'contact.heroTitle': 'Get in touch', 'site.navHome': 'Start' } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const pub = (await request(app).get('/api/content')).body
  assert.equal(pub.texts['contact.heroTitle'], 'Get in touch')
  // a full save without texts leaves them alone
  const { texts, ...rest } = await getContent(a)
  assert.equal((await a.put('/api/content').send(rest)).status, 200)
  assert.equal((await getContent(a)).texts['site.navHome'], 'Start')
  // removing a key (admin emptied the box) removes it
  r = await save(a, c => { delete c.texts['site.navHome'] }); assert.equal(r.status, 200)
  assert.equal((await getContent(a)).texts['site.navHome'], undefined)
  r = await save(a, c => { c.texts = { 'bad key!': 'x' } }); assert.equal(r.status, 400)
  r = await a.patch('/api/v1/settings').send({ texts: { 'home.title': 'Hi' } }); assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal((await getContent(a)).texts['home.title'], 'Hi')
})

test('Custom tags: admin adds a tag, assigns a property, website + dashboard group it; deleted tag falls back to farm', async () => {
  const a = await adminAgent()
  let r = await a.patch('/api/v1/settings').send({ stayTypes: { extra: [{ id: 'tag:resort', label: 'Resorts', one: 'Resort', icon: '🏠', points: 'Private villas', color: '#7c3aed', soft: '#f3eefe', showTag: true }] } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const v = (await a.post('/api/v1/admin/properties').send({ title: 'Tag Villa', propertyType: 'tag:resort' })).body.data
  const pub = (await request(app).get('/api/content')).body
  assert.equal(pub.stayTypes.extra[0].id, 'tag:resort'); assert.equal(pub.stayTypes.extra[0].label, 'Resorts')
  assert.equal(pub.properties.find(p => p.id === v.id).propertyType, 'tag:resort')
  let d = (await a.get('/api/v1/admin/dashboard')).body.data
  assert.equal(d.propertyStats.find(p => p.id === v.id).kind, 'tag:resort')
  assert.ok(d.kinds['tag:resort'], 'dashboard has the tag'); assert.ok(d.kinds['tag:resort'].properties.live >= 1)
  // a full save keeps the tags
  r = await save(a); assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal((await getContent(a)).stayTypes.extra.length, 1)
  // bad id / duplicate ids refused
  assert.equal((await a.patch('/api/v1/settings').send({ stayTypes: { extra: [{ id: 'Villa!' }] } })).status, 400)
  assert.equal((await a.patch('/api/v1/settings').send({ stayTypes: { extra: [{ id: 'tag:x' }, { id: 'tag:x' }] } })).status, 400)
  // tag deleted → property counts as farm
  r = await a.patch('/api/v1/settings').send({ stayTypes: { extra: [] } }); assert.equal(r.status, 200)
  d = (await a.get('/api/v1/admin/dashboard')).body.data
  assert.equal(d.propertyStats.find(p => p.id === v.id).kind, 'farm')
})

test('Default tags: Villa and Hotel count on the dashboard without being saved; a hidden tag is kept', async () => {
  const a = await adminAgent()
  const v = (await a.post('/api/v1/admin/properties').send({ title: 'Default Villa', propertyType: 'tag:villa' })).body.data
  assert.equal((await a.get('/api/v1/admin/dashboard')).body.data.propertyStats.find(p => p.id === v.id).kind, 'tag:villa')
  let r = await a.patch('/api/v1/settings').send({ stayTypes: { hotel: { hidden: true, hid: ['7'] } } }); assert.equal(r.status, 200, JSON.stringify(r.body))
  r = await save(a); assert.equal(r.status, 200)
  const { hotel, farm } = (await getContent(a)).stayTypes; assert.deepEqual([hotel.hidden, hotel.hid, farm.hidden], [true, ['7'], false])
  await a.patch('/api/v1/settings').send({ stayTypes: { hotel: { hidden: false, hid: [] } } })
})

test('Property map link: saved and returned, non-https refused, kept by a full save', async () => {
  const a = await adminAgent()
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Map Link Farm', mapUrl: 'https://maps.app.goo.gl/abc123', listings: [{ platform: 'airbnb', url: 'https://airbnb.com/rooms/1' }] })).body.data
  assert.equal(p.mapUrl, 'https://maps.app.goo.gl/abc123')
  assert.equal(p.listings[0].url, 'https://airbnb.com/rooms/1')
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Bad Map', mapUrl: 'javascript:alert(1)' })).status, 400)
  const r = await save(a); assert.equal(r.status, 200, JSON.stringify(r.body))
  const pub = (await request(app).get('/api/content')).body
  assert.equal(pub.properties.find(x => x.id === p.id).mapUrl, 'https://maps.app.goo.gl/abc123')
})

test('Property codes: FM / HL / AB by type, next free number, own code saved (upper-cased), duplicates refused everywhere', async () => {
  const a = await adminAgent()
  const all = async () => { const c = await getContent(a); return [...c.properties, ...(c.trash ?? [])] }
  const next = async L => L + String(Math.max(0, ...(await all()).map(p => p.code ?? '').filter(c => c.startsWith(L)).map(c => Number(c.slice(2)) || 0)) + 1).padStart(3, '0')
  // no code → next free number of its type
  let want = await next('FM')
  const x = (await a.post('/api/v1/admin/properties').send({ title: 'Code Farm' })).body.data
  assert.equal(x.code, want)
  want = await next('HL')
  const h = (await a.post('/api/v1/admin/properties').send({ title: 'Code Hotel', propertyType: 'tag:hotel' })).body.data
  assert.equal(h.code, want)
  want = await next('AB')
  const b = (await a.post('/api/v1/admin/properties').send({ title: 'Code Airbnb', propertyType: 'Hotel' })).body.data
  assert.equal(b.code, want)
  // own code: saved upper-case; wrong form or wrong letters refused
  const free = await next('FM'), own = 'fm' + String(Number(free.slice(2)) + 10).padStart(3, '0')
  let r = await a.patch(`/api/v1/admin/properties/${x.id}`).send({ code: own }); assert.equal(r.status, 200); assert.equal(r.body.data.code, own.toUpperCase())
  assert.equal((await a.patch(`/api/v1/admin/properties/${x.id}`).send({ code: 'RES-01' })).status, 400)
  assert.equal((await a.patch(`/api/v1/admin/properties/${x.id}`).send({ code: 'HL900' })).status, 400, 'a farm cannot have an HL code')
  // duplicates refused: create, update, full save, and a code in Recovery still counts
  r = await a.post('/api/v1/admin/properties').send({ title: 'Dup', code: own.toUpperCase() })
  assert.equal(r.status, 400); assert.match(r.body.error ?? r.body.message ?? JSON.stringify(r.body), new RegExp(own.toUpperCase()))
  r = await save(a, c => { c.properties.find(p => p.id === h.id).propertyType = 'Farmhouse'; c.properties.find(p => p.id === h.id).code = own.toUpperCase() }); assert.equal(r.status, 400)
  r = await save(a, c => { c.properties.find(p => p.id === h.id).code = 'XX1' }); assert.equal(r.status, 400)
  await a.delete(`/api/v1/admin/properties/${x.id}`)
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Code W', code: own.toUpperCase() })).status, 400)
  // a change of type with the code left out of the patch: the server gives the next free code of the new type
  want = await next('FM')
  r = await a.patch(`/api/v1/admin/properties/${b.id}`).send({ propertyType: 'Farmhouse' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.data.code, want)
})

test('QA: map link must be https', async () => {
  const a = await adminAgent()
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Map', mapUrl: 'http://maps.google.com/?q=x' })).status, 400)
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Map', mapUrl: 'https://maps.google.com/?q=x' })).status, 201)
})

test('Photo descriptions (alt text): saved per photo, kept by a full save, dropped with their photo, public on the website', async () => {
  const a = await adminAgent()
  const pool = '/uploads/pool.jpg', lawn = '/uploads/lawn.jpg'
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Alt Text Farm', images: [pool, lawn], imageAlts: { [pool]: '  Private swimming pool at farmhouse in Gurgaon ', [lawn]: '', '/uploads/not-mine.jpg': 'x' } })).body.data
  assert.deepEqual(p.imageAlts, { [pool]: 'Private swimming pool at farmhouse in Gurgaon' }) // trimmed, empty + unknown photos dropped
  assert.equal((await a.post('/api/v1/admin/properties').send({ title: 'Too long', images: [pool], imageAlts: { [pool]: 'x'.repeat(201) } })).status, 400)
  // full save from the admin panel keeps it, and it is public
  let r = await save(a); assert.equal(r.status, 200, JSON.stringify(r.body))
  let pub = (await request(app).get('/api/content')).body.properties.find(x => x.id === p.id)
  assert.equal(pub.imageAlts[pool], 'Private swimming pool at farmhouse in Gurgaon')
  // edit one, remove the pool photo (it was also the cover) → its description goes too
  r = await save(a, c => { const x = c.properties.find(q => q.id === p.id); x.images = [lawn]; x.coverImage = lawn; x.imageAlts = { ...x.imageAlts, [lawn]: 'Lawn decorated for birthday party' } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  pub = (await request(app).get('/api/content')).body.properties.find(x => x.id === p.id)
  assert.deepEqual(pub.imageAlts, { [lawn]: 'Lawn decorated for birthday party' })
})

test('Alt text everywhere: cover image text kept even when the cover is not in the photo list; review photo texts saved and pruned', async () => {
  const a = await adminAgent()
  const cover = '/uploads/cover-only.jpg', ph = '/uploads/room.jpg'
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Cover Alt Farm', images: [ph], coverImage: cover, imageAlts: { [cover]: 'Farmhouse entrance at sunset', [ph]: 'Bedroom' } })).body.data
  assert.deepEqual(p.imageAlts, { [cover]: 'Farmhouse entrance at sunset', [ph]: 'Bedroom' })
  const g1 = '/uploads/guest1.jpg', g2 = '/uploads/guest2.jpg'
  let r = await save(a, c => { c.reviews.items = [{ id: 1, source: 'Google', reviewer: 'Asha', reviewText: 'Great', image: '', rating: 5, photos: [g1, g2], photoAlts: { [g1]: 'Birthday cake by the pool', [g2]: '', '/uploads/other.jpg': 'x' } }] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const pub = (await request(app).get('/api/content')).body
  assert.deepEqual(pub.reviews.items[0].photoAlts, { [g1]: 'Birthday cake by the pool' })
  assert.equal(pub.properties.find(x => x.id === p.id).imageAlts[cover], 'Farmhouse entrance at sunset')
})
