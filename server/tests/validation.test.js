// What must never be saved, whatever a form (or somebody without a form) sends. Found in the full test of 26 Dec 2026.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-valid-'))
let request, app, db, a, farm, hotel, n = 0
const iso = d => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const B = '/api/v1/admin/bookings', P = '/api/v1/admin/platform-bookings', PR = '/api/v1/admin/properties'

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'v'.repeat(48), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test', MAP_LOOKUP: 'off' })
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
  const make = async x => (await a.post(PR).send({ location: 'Gurgaon', price: '₹1', ...x })).body.data
  farm = await make({ title: 'Farm', guests: '10-15 Guests' })
  hotel = await make({ title: 'Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'Deluxe', price: 1000, count: 2 }] })
})
after(async () => { await db.disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

/** every booking on nights of its own */
const booking = x => { n += 2; return { propertyId: farm.id, bookingDate: iso(0), guestName: 'Asha', phone: '9876543210', email: 'a@site.test', checkIn: iso(n), checkInTime: '13:00', checkOut: iso(n + 1), checkOutTime: '11:00', visitors: 4, staying: 2, aadhaar: '123456789012', finalAmount: 10000, tokenAmount: 1000, extras: [], wifiName: 'w', wifiPassword: 'p', caretakerName: 'c', caretakerPhone: '9876543210', rules: ['r'], ...x } }
const platform = x => { n += 2; return { propertyId: farm.id, platform: 'Airbnb', guestName: 'Ravi', checkIn: iso(n), checkOut: iso(n + 1), amount: 1000, ...x } }
const refused = (r, re, what) => { assert.equal(r.status, 400, `${what}: ${JSON.stringify(r.body)}`); if (re) assert.match(r.body.error, re, what) }

const seen = r => { assert.ok([200, 201].includes(r.status), JSON.stringify(r.body)); return r.body.data }
test('no more guests or rooms than the property has; a saved booking keeps its old numbers', async () => {
  const p = seen(await a.post(PR).send({ title: 'Limit Farm', guests: '20-30 Guests' })), h = seen(await a.post(PR).send({ title: 'Limit Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'Deluxe', price: 1000, count: 3, guests: 2 }, { name: 'Suite', price: 2000, count: 1, guests: 4 }] }))
  refused(await a.post(B).send(booking({ propertyId: p.id, visitors: 31 })), /at most 30 guests/, 'farm'); refused(await a.post(P).send(platform({ propertyId: p.id, guests: 31 })), /at most 30 guests/, 'platform')
  const b = seen(await a.post(B).send(booking({ propertyId: p.id, visitors: 30, staying: 30 }))).booking
  for (const [x, re] of [[{ room: 'Deluxe', rooms: 4 }, /Deluxe has only 3 rooms/], [{ rooms: 5 }, /has only 4 rooms/], [{ room: 'Deluxe', rooms: 1, visitors: 3, staying: 3 }, /at most 2 guests/], [{ room: 'Deluxe', rooms: 0 }, /At least 1 room/]]) refused(await a.post(B).send(booking({ propertyId: h.id, visitors: 2, staying: 2, ...x })), re, JSON.stringify(x))
  refused(await a.post(P).send(platform({ propertyId: h.id, room: 'Deluxe', rooms: 500, guests: 999 })), null, 'platform hotel'); refused(await a.post(P).send(platform({ propertyId: h.id, room: 'Deluxe', rooms: 3, guests: 7 })), /at most 6 guests/, 'platform people')
  seen(await a.post(B).send(booking({ propertyId: h.id, room: 'Deluxe', rooms: 2, visitors: 4, staying: 4 })))
  // the property is made smaller later: the booking can still be corrected, but not made bigger
  seen(await a.patch(`${PR}/${p.id}`).send({ guests: 'Up to 10 Guests' })); const full = booking({ propertyId: p.id, checkIn: b.checkIn, checkOut: b.checkOut, visitors: 30, staying: 30 })
  seen(await a.put(`${B}/${b.id}`).send({ ...full, notes: 'late arrival' })); refused(await a.put(`${B}/${b.id}`).send({ ...full, visitors: 32 }), /at most 10 guests/, 'bigger')
})

test('a guest name has letters; the ID may be another one or come later; a made-up Aadhaar is refused', async () => {
  for (const guestName of ['   ', '12345', '--']) { refused(await a.post(B).send(booking({ guestName })), /name/i, guestName); refused(await a.post(P).send(platform({ guestName })), /name/i, guestName) }
  for (const guestName of ['Al', 'आशा राव']) seen(await a.post(B).send(booking({ guestName })))
  for (const [x, re] of [[{ aadhaar: '000000000000' }, /real Aadhaar/], [{ aadhaar: '' }, /12 digits/], [{ idType: 'Passport', aadhaar: '' }, /Passport/], [{ idType: 'Voter ID', aadhaar: '0000' }, /Voter ID/], [{ idType: 'Library card' }, /ID type/]]) refused(await a.post(B).send(booking(x)), re, JSON.stringify(x))
  const make = async x => seen(await a.post(B).send(booking(x))).booking
  let b = await make({}); assert.deepEqual([b.idType, b.aadhaar], ['Aadhaar', '123456789012'])
  b = await make({ idType: 'Passport', aadhaar: 'n 1234-567' }); assert.deepEqual([b.idType, b.aadhaar], ['Passport', 'N1234567'])
  b = await make({ idType: 'Collect later', aadhaar: '123456789012' }); assert.deepEqual([b.idType, b.aadhaar], ['Collect later', ''])
  assert.equal((await a.get(`${B}/${b.id}/pdf`)).status, 200)
})

test('Overview: a hotel is as full as its booked rooms', async () => {
  const h = seen(await a.post(PR).send({ title: 'Share Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'A', price: 1, count: 3 }, { name: 'B', price: 1, count: 1 }] }))
  seen(await a.post(P).send(platform({ propertyId: h.id, room: 'A', rooms: 1, checkIn: iso(1), checkOut: iso(3) })))
  const s = seen(await a.get('/api/v1/admin/dashboard')).propertyStats.find(x => x.id === h.id)
  assert.equal(s.occupancy.bookedNext7, 0.5, '2 nights, a quarter of the rooms'); assert.equal(s.nextFreeDate, iso(0)); assert.deepEqual(s.upcomingStays.map(x => x.nights), [2])
})

test('a character that PostgreSQL cannot store is a clear message, not a server error', async () => {
  const nul = 'a\u0000b'
  for (const [what, r] of [['guest name', () => a.post(B).send(booking({ guestName: nul }))], ['Wi-Fi name (jsonb)', () => a.post(B).send(booking({ wifiName: nul }))], ['enquiry', () => request(app).post('/api/v1/enquiries').send({ name: nul, phone: '9876543210' })], ['note', () => a.post('/api/v1/admin/finance/notes').send({ body: nul })], ['property', () => a.patch(`${PR}/${farm.id}`).send({ location: nul })]]) refused(await r(), /cannot be saved/, what)
  refused(await request(app).get('/api/v1/properties/%00'), /cannot be saved/, 'address')
})

test('phone numbers: a real length and not one digit repeated, everywhere', async () => {
  for (const phone of ['0000000000', '1111111111', '12345678901234567890']) {
    refused(await a.post(B).send(booking({ phone })), /mobile number/, `booking ${phone}`)
    refused(await a.post(P).send(platform({ phone })), /mobile number/, `platform ${phone}`)
    refused(await request(app).post('/api/v1/enquiries').send({ name: 'Asha', phone }), /phone number/, `enquiry ${phone}`)
  }
  for (const phone of ['98765 43210', '+91 98765-43210', '+44 7911 123456']) assert.equal((await a.post(B).send(booking({ phone }))).status, 201, phone)
  for (const caretakerPhone of ['Ramesh', 'call 9876543210', '98765']) { refused(await a.patch(`${PR}/${farm.id}`).send({ caretakerPhone }), /Caretaker number/, caretakerPhone); refused(await a.post(B).send(booking({ caretakerPhone })), /caretaker number/, caretakerPhone) }
  for (const caretakerPhone of ['98765 43210 / 91234 56789', '']) assert.equal((await a.patch(`${PR}/${farm.id}`).send({ caretakerPhone })).status, 200, caretakerPhone)
  refused(await a.patch('/api/v1/settings').send({ contact: { phones: [{ number: 'call me' }] } }), /digits only/, 'number on the website')
})

test('number of guests in an enquiry: only what the dropdown can say', async () => {
  const ask = guests => request(app).post('/api/v1/enquiries').send({ name: `Guest ${n++}`, phone: '9876543210', propertyId: farm.id, guests })
  for (const g of ['-5', '0', 'abc', '2.5', '1e3', '<b>2</b>']) refused(await ask(g), /number of guests/, g)
  for (const g of ['16', '70+']) refused(await ask(g), /maximum 15 guests/, g)
  for (const g of ['1', '5-10', '11 - 15', '15', '']) assert.equal((await ask(g)).status, 201, g)
})

test('true, [] and {} are not numbers', async () => {
  for (const v of [true, [], {}]) {
    for (const k of ['visitors', 'staying', 'finalAmount', 'tokenAmount']) refused(await a.post(B).send(booking({ [k]: v })), null, `${k} ${JSON.stringify(v)}`)
    for (const k of ['guests', 'amount', 'commission', 'rooms']) refused(await a.post(P).send(platform({ [k]: v })), null, `${k} ${JSON.stringify(v)}`)
  }
})

test('bookings need a property that is not in Recovery and a room category it has', async () => {
  for (const [url, make] of [[B, booking], [P, platform]]) {
    refused(await a.post(url).send(make({ propertyId: hotel.id, room: 'Suite' })), /no room category “Suite”/, url)
    assert.equal((await a.post(url).send(make({ propertyId: hotel.id, room: 'Deluxe' }))).status, 201)
  }
  refused(await a.patch(`${PR}/${hotel.id}`).send({ roomTypes: [{ name: 'Deluxe' }, { name: 'deluxe ' }] }), /two room categories/, 'same name twice')
  const stay = booking({ propertyId: hotel.id, room: 'Deluxe' }), b = (await a.post(B).send(stay)).body.data.booking
  assert.equal((await a.patch(`${PR}/${hotel.id}`).send({ roomTypes: [{ name: 'Premium', count: 2 }] })).status, 200)
  assert.equal((await a.put(`${B}/${b.id}`).send({ ...stay, notes: 'late' })).status, 200, 'a category renamed since does not block an edit')
  assert.equal((await a.delete(`${PR}/${hotel.id}`)).status, 200)
  for (const [url, make] of [[B, booking], [P, platform]]) refused(await a.post(url).send(make({ propertyId: hotel.id })), /in Recovery/, url)
  assert.equal((await a.put(`${B}/${b.id}`).send({ ...stay, notes: 'later' })).status, 200, 'an old booking of it can still be corrected')
})

test('payments: not in the future, not on a closed booking', async () => {
  const s = booking(), b = (await a.post(B).send(s)).body.data.booking, pay = date => a.post(`${B}/${b.id}/payments`).send({ amount: 10, date, mode: 'Cash' })
  refused(await pay('2099-01-01'), /in the future/, 'added'); refused(await a.put(`${B}/${b.id}`).send({ ...s, payments: [{ amount: 10, date: iso(3), mode: 'Cash' }] }), /in the future/, 'in the form')
  assert.equal((await pay(iso(0))).status, 201)
  await a.patch(`${B}/${b.id}/status`).send({ status: 'cancelled' }); refused(await pay(iso(0)), /closed/, 'cancelled')
})

test('an old copy of a booking cannot wipe out a payment added since', async () => {
  const s = booking(), b = (await a.post(B).send(s)).body.data.booking, seenAt = b.updatedAt
  assert.equal((await a.post(`${B}/${b.id}/payments`).send({ amount: 500, date: iso(0), mode: 'UPI' })).status, 201)
  refused(await a.put(`${B}/${b.id}`).send({ ...s, payments: [], seenAt }), /changed by someone else/, 'old copy')
  const now = (await a.get(`${B}/${b.id}`)).body.data; assert.equal(now.paid, 1500)
  assert.equal((await a.put(`${B}/${b.id}`).send({ ...s, notes: 'x', payments: now.payments, seenAt: now.updatedAt })).status, 200)
  assert.equal((await a.get(`${B}/${b.id}`)).body.data.paid, 1500)
})

test('a payment and an edit sent at the same moment: the payment is never lost', async () => {
  for (let i = 0; i < 8; i++) {
    const s = booking({ allowOverlap: true }), b = (await a.post(B).send(s)).body.data.booking
    const [pay, edit] = await Promise.all([
      a.post(`${B}/${b.id}/payments`).send({ amount: 500, date: iso(0), mode: 'UPI' }),
      a.put(`${B}/${b.id}`).send({ ...s, payments: [], notes: 'edited', seenAt: b.updatedAt }),
    ])
    assert.equal(pay.status, 201); assert.ok([200, 400].includes(edit.status), String(edit.status))
    assert.equal((await a.get(`${B}/${b.id}`)).body.data.paid, 1500, `round ${i + 1}`)
  }
})

test('the Overview still opens when guests owe more than ₹214 crore together', async () => {
  for (let i = 0; i < 23; i++) assert.equal((await a.post(B).send(booking({ finalAmount: 100_000_000, tokenAmount: 0 }))).status, 201)
  const r = await a.get('/api/v1/admin/dashboard'); assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200)); assert.ok(r.body.data.toCollect.amount > 2 ** 31)
})

test('full save: only a changed property is checked, so old data never blocks saving', async () => {
  await db.query(`UPDATE properties SET "caretakerPhone" = 'ask Ramesh' WHERE "publicId" = $1`, [farm.id])
  const c = (await a.get('/api/content')).body, save = x => a.put('/api/content').send(x)
  const ok = await save({ ...c, hero: { ...c.hero, title: 'New' } }); assert.equal(ok.status, 200, JSON.stringify(ok.body))
  const bad = { ...c, version: ok.body.version, properties: c.properties.map(p => ({ ...p, caretakerPhone: 'ask Suresh' })) }
  refused(await save(bad), /Caretaker number of “Farm”/, 'changed to something wrong')
})
