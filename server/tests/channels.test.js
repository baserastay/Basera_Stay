// Channel Manager: bookings here ↔ booking sites. The outside services are played by small servers on this machine (only in this test).
import { beforeEach, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-channels-'))
const KEY = 'test-key-1234', B = '/api/v1/admin/bookings', P = '/api/v1/admin/platform-bookings', C = '/api/v1/admin/channels'
let request, app, sql, disconnectDB, a, S, jobs, port, server, farm, farm2, hotel
// what the stand-ins know
const cx = { free: {}, calls: [], feed: [], acks: [], fail: 0, status: 503, channels: [], webhooks: [], warn: null }
const mt = { left: {}, calls: [], fail: false }
const ics = { airbnb: '', booking: '', status: 200 }
const PROP = 'p-farm', ROOM = 'r-farm'

const nights = (from, to) => { const o = []; for (let d = from; d <= to; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) o.push(d); return o }
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const cal = events => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap(([uid, from, to, summary, description]) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART;VALUE=DATE:${from.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${to.replaceAll('-', '')}`, `SUMMARY:${summary}`, ...(description ? [`DESCRIPTION:${description}`] : []), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')

before(async () => {
  server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c
    const u = new URL(req.url, 'http://x'), send = (status, d, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(typeof d === 'string' ? d : JSON.stringify(d)) }
    if (u.pathname.startsWith('/ics/')) return send(ics.status, ics[u.pathname.split('/')[2]] ?? '', { 'Content-Type': 'text/calendar' })
    if (u.pathname === '/mt') {
      const name = Object.keys(JSON.parse(body))[0], rq = JSON.parse(body)[name], rs = name.replace(/RQ$/, 'RS')
      if (req.headers.signature !== crypto.createHash('sha256').update(body + 'mt-key').digest('hex')) return send(200, { status: false, message: 'Invalid signature', data: null })
      if (mt.fail) return send(500, {})
      mt.calls.push({ name, rq })
      const details = name === 'OTA_HotelDetailsRQ' ? { HotelDetail: { HotelCode: rq.HotelCode, HotelName: 'Aravali at MT' }, RoomTypes: [{ room_id: 888, room_name: 'Villa' }] }
        : name === 'OTA_HotelInventoryRQ' ? { Inventories: rq.InvCodes.map(c => ({ InvCode: c, Inventory: nights(rq.Start, rq.End).map(d => ({ Date: d, InvCount: mt.left[d]?.n ?? 0, StopSell: mt.left[d]?.stop ?? false })) })) } : []
      if (name === 'OTA_HotelInvCountNotifRQ') for (const i of rq.Inventories) for (const d of nights(i.StatusApplicationControl.Start, i.StatusApplicationControl.End)) mt.left[d] = { n: i.InvCounts.InvCount, stop: i.InvCounts.StopSell }
      return send(200, { status: true, message: 'SUCCESS', data: { [rs]: { Status: 'Success', details } } })
    }
    const path = u.pathname.replace('/api/v1', '')
    if (req.headers['user-api-key'] !== KEY) return send(401, { errors: { code: 'unauthorized' } })
    if (path === '/properties') return send(200, { data: [{ id: PROP, attributes: { title: 'Aravali' } }, { id: 'p-hotel', attributes: { title: 'Hotel' } }] })
    if (path === '/room_types') return send(200, { data: [[ROOM, PROP, 'Villa', 1], ['r-del', 'p-hotel', 'Deluxe', 2], ['r-std', 'p-hotel', 'Standard', 5]].map(([id, p, title, n]) => ({ id, attributes: { title, count_of_rooms: n }, relationships: { property: { data: { id: p } } } })) })
    if (path === '/channels') return send(200, { data: cx.channels.map((c, i) => ({ id: `c${i}`, attributes: c })) })
    if (path === '/webhooks') { cx.webhooks.push(JSON.parse(body).webhook); return send(201, { data: { id: 'w1' } }) }
    if (path === '/availability') {
      cx.calls.push(JSON.parse(body).values)
      if (cx.fail > 0) { cx.fail--; return send(cx.status, { errors: { code: 'x', title: 'Down' } }, cx.status === 429 ? { 'Retry-After': '2' } : {}) }
      if (cx.warn) return send(200, { data: [], meta: { warnings: [cx.warn] } })
      for (const v of JSON.parse(body).values) for (const d of nights(v.date_from, v.date_to)) cx.free[`${v.room_type_id} ${d}`] = v.availability
      return send(200, { data: [{ id: 't', type: 'task' }], meta: { message: 'Success', warnings: [] } })
    }
    if (path === '/booking_revisions/feed') return send(200, { data: cx.feed.filter(r => !cx.acks.includes(r.id)).slice(0, 100) })
    const ack = /^\/booking_revisions\/(.+)\/ack$/.exec(path)
    if (ack) { cx.acks.push(ack[1]); return send(200, { meta: { message: 'Success' } }) }
    send(404, { errors: { title: 'Not found' } })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r)); port = server.address().port
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'c'.repeat(48), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test', SITE_URL: 'https://site.test', CHANNEX_TEST_URL: `http://127.0.0.1:${port}/api/v1` })
  delete process.env.WHATSAPP_NOTIFY_PHONE
  ;({ default: request } = await import('supertest'))
  const db = await import('../src/config/db.js'); sql = async (t, p) => (await db.query(t, p)).rows; disconnectDB = db.disconnectDB
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  S = await import('../src/modules/channels/channel.sync.js'); jobs = await import('../src/utils/jobs.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
  const add = async b => { const r = await a.post('/api/v1/admin/properties').send(b); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.id }
  farm = await add({ title: 'Aravali Farm' }); farm2 = await add({ title: 'Hero Farm' })
  hotel = await add({ title: 'Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'Deluxe', count: 2 }, { name: 'Standard', count: 5 }] })
})
let turn = 0
beforeEach(() => a.set('X-Forwarded-For', `10.60.0.${++turn}`)) // each test from its own address: the whole file sends more than the 600 requests allowed in 15 minutes
after(async () => { await jobs.stopWorker(); server.close(); await disconnectDB?.(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const booking = (o = {}) => ({ propertyId: farm, bookingDate: day(0), guestName: 'Asha Rao', phone: '9876543210', email: 'asha@test.com', checkIn: day(5), checkInTime: '13:00', checkOut: day(6), checkOutTime: '11:00', visitors: 4, staying: 4, aadhaar: '123412341234', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'w', wifiPassword: 'p', caretakerName: 'c', caretakerPhone: '9000000000', rules: ['No smoking'], ...o })
const offline = async o => { const r = await a.post(B).send(booking(o)); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
const revision = (id, o = {}) => { const { rooms, ...rest } = o; return { id, type: 'booking_revision', attributes: { id, booking_id: 'b1', status: 'new', property_id: PROP, ota_name: 'Goibibo', secondary_ota: 'MakeMyTrip', ota_reservation_code: '0123936109', unique_id: 'GMT-0123936109', arrival_date: day(20), departure_date: day(22), amount: '9100.00', currency: 'INR', ota_commission: '1365.00', payment_collect: 'ota', customer: { name: 'Ravi', surname: 'Kumar', phone: '+919811111111' }, inserted_at: new Date(Date.now() + Number(id.replace(/\D/g, '')) * 1000).toISOString().slice(0, -1), occupancy: { adults: 6, children: 1, infants: 0 }, rooms: rooms ?? [{ room_type_id: ROOM, checkin_date: rest.arrival_date ?? day(20), checkout_date: rest.departure_date ?? day(22), amount: '9100.00', occupancy: { adults: 6, children: 1, infants: 0 } }], ...rest } } }
const pushAll = () => S.push({ provider: 'channex', remoteProperty: PROP }), free = (d, r = ROOM) => cx.free[`${r} ${d}`]
const site = async (id = farm) => (await request(app).get(`/api/v1/properties/${id}`)).body.data
const online = async (id = farm) => (await a.get(`${P}/of/${id}`)).body.data.filter(b => b.kind === 'platform')
const logs = async q => (await a.get(`${C}/logs?${q ?? ''}`)).body.data
const overview = async () => (await a.get(C)).body.data

test('nothing is connected at first, and it says so; a wrong key is not saved; the key is never sent back', async () => {
  let o = await overview()
  assert.equal(o.accounts.channex, null); assert.equal(o.accounts.mytravaly, null); assert.deepEqual(o.links, [])
  assert.equal((await request(app).get(C)).status, 401)
  const bad = await a.put(`${C}/accounts/channex`).send({ apiKey: 'wrong' }); assert.equal(bad.status, 422); assert.match(bad.body.error, /does not accept the API key/)
  assert.equal((await overview()).accounts.channex, null, 'not connected')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'channex', propertyId: farm, remoteProperty: PROP, remoteRoom: ROOM })).status, 400, 'account first')
  cx.channels = [{ channel: 'GMT', title: 'MMT', is_active: true, properties: [PROP] }, { channel: 'BDC', title: 'Booking', is_active: true, properties: [PROP] }, { channel: 'AGO', title: 'Agoda', is_active: true, properties: [PROP] }, { channel: 'ABB', title: 'Airbnb', is_active: false, properties: [PROP] }]
  assert.equal((await a.put(`${C}/accounts/channex`).send({ apiKey: KEY })).status, 200)
  o = await overview()
  assert.equal(JSON.stringify(o).includes(KEY), false); assert.equal(o.accounts.channex.keyEnd, '1234')
  assert.equal((await sql(`SELECT encode(secret, 'escape') AS s FROM channel_accounts`))[0].s.includes(KEY), false, 'stored encrypted')
  assert.deepEqual(o.accounts.channex.channels.map(c => [c.key, c.active]), [['makemytrip', true], ['booking', true], ['agoda', true], ['airbnb', false]])
  const r = await a.post(`${C}/links`).send({ provider: 'channex', propertyId: farm, remoteProperty: PROP, remoteRoom: ROOM }); assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal((await a.post(`${C}/links`).send({ provider: 'channex', propertyId: farm, remoteProperty: PROP, remoteRoom: ROOM })).status, 409, 'not twice')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'channex', propertyId: farm2, remoteProperty: PROP, remoteRoom: ROOM })).status, 409, 'nor for two properties')
  await pushAll(); assert.equal(cx.calls.length, 1); assert.equal(free(day(0)), 1); assert.equal(free(day(499)), 1)
})

test('TEST 1: an offline booking closes its dates on every connected site, with one small request', async () => {
  cx.calls = []
  const b = await offline({ checkIn: day(5), checkOut: day(6) })
  let l = (await logs()).find(x => x.bookingRef === b.ref); assert.equal(l.status, 'pending'); assert.equal(l.source, 'Offline'); assert.equal(l.target, 'MakeMyTrip, Booking.com, Agoda')
  await pushAll()
  assert.deepEqual(cx.calls, [[{ property_id: PROP, room_type_id: ROOM, date_from: day(5), date_to: day(5), availability: 0 }]], 'only the changed night')
  l = (await logs()).find(x => x.bookingRef === b.ref); assert.equal(l.status, 'synced'); assert.match(l.propertyTitle, /Aravali/)
  assert.ok((await site()).bookedDates.includes(day(5)))
  await pushAll(); assert.equal(cx.calls.length, 1, 'nothing new = nothing sent')
  assert.equal((await a.put(`${B}/${b.id}`).send(booking({ guestName: 'Asha R', checkIn: day(5), checkOut: day(6) }))).status, 200)
  assert.equal((await logs()).filter(x => x.bookingRef === b.ref).length, 1, 'another name is no change for the sites')
  assert.equal((await a.patch(`${B}/${b.id}/status`).send({ status: 'cancelled' })).status, 200); await pushAll(); assert.equal(free(day(5)), 1)
})

test('TEST 2: a MakeMyTrip booking is stored once with all details, closes the website, and goes out to the others', async () => {
  cx.feed = [revision('rev1')]
  assert.deepEqual(await S.pullChannex(), { saved: 1, problems: 0 }); assert.deepEqual(cx.acks, ['rev1'])
  const [b, more] = await online(); assert.equal(more, undefined)
  assert.equal(b.source, 'MakeMyTrip'); assert.equal(b.ref, '0123936109'); assert.equal(b.guestName, 'Ravi Kumar'); assert.equal(b.amount, 9100); assert.equal(b.commission, 1365); assert.equal(b.status, 'confirmed')
  assert.equal(b.details.phone, '+919811111111'); assert.equal(b.details.guests, 7); assert.equal(b.details.rooms, 1); assert.equal(b.details.paymentStatus, 'Paid to the platform'); assert.ok(b.details.bookedAt)
  assert.ok((await site()).bookedDates.includes(day(21))); assert.equal((await site()).bookedDates.includes(day(22)), false)
  await pushAll(); assert.equal(free(day(20)), 0); assert.equal(free(day(21)), 0); assert.equal(free(day(22)), 1)
  // the same message again: nothing new
  cx.acks = []; await S.pullChannex(); assert.equal((await online()).length, 1)
  const inn = (await logs()).filter(x => x.direction === 'in'); assert.equal(inn.length, 1); assert.equal(inn[0].source, 'MakeMyTrip')
  // two at the same moment
  cx.acks = []; await Promise.all([S.saveRevision('rev1', cx.feed[0].attributes), S.saveRevision('rev1', cx.feed[0].attributes)]); assert.equal((await online()).length, 1)
  const clash = await a.post(B).send(booking({ checkIn: day(21), checkOut: day(23) })); assert.equal(clash.status, 409); assert.match(clash.body.error, /already booked/)
  // what the site decides cannot be changed here, the rest can
  const body = { propertyId: farm, platform: 'MakeMyTrip', reference: '0123936109', guestName: 'Ravi Kumar', checkIn: day(20), checkOut: day(22), amount: 9100, notes: 'late arrival' }
  assert.equal((await a.put(`${P}/${b.id}`).send({ ...body, checkOut: day(23) })).status, 400); assert.equal((await a.put(`${P}/${b.id}`).send(body)).status, 200)
})

test('TEST 3: a Booking.com booking is stored under its own name', async () => {
  cx.feed = [revision('rev2', { booking_id: 'b2', ota_name: 'BookingCom', secondary_ota: null, ota_reservation_code: '4112345', arrival_date: day(30), departure_date: day(31), payment_collect: 'property' })]; cx.acks = []
  await S.pullChannex(); await pushAll()
  const b = (await online()).find(x => x.source === 'Booking.com'); assert.equal(b.details.paymentStatus, 'Pay at the property'); assert.equal(free(day(30)), 0)
})

test('TEST 4: a cancelled site booking opens the dates only where no other booking is', async () => {
  // somebody else is on one of the two nights
  const own = await offline({ checkIn: day(21), checkOut: day(22), allowOverlap: true })
  const c = (await overview()).conflicts; assert.equal(c.length, 1); assert.equal(c[0].day, day(21))
  assert.equal((await a.get(`${C}/alerts`)).body.data.count, 1)
  cx.feed = [revision('rev3', { status: 'cancelled' })]; await S.pullChannex(); await pushAll()
  const b = (await online()).find(x => x.ref === '0123936109'); assert.equal(b.status, 'cancelled'); assert.equal(b.amount, 9100, 'kept for the record'); assert.equal(b.details.notes, 'late arrival')
  assert.equal(free(day(20)), 1, 'free again'); assert.equal(free(day(21)), 0, 'the other booking keeps its night')
  assert.equal((await site()).bookedDates.includes(day(20)), false); assert.ok((await site()).bookedDates.includes(day(21)))
  assert.equal((await overview()).conflicts.length, 0)
  // an old message that arrives late does not bring it back
  cx.acks = []; cx.feed = [revision('rev1')]; await S.pullChannex(); assert.equal((await online()).find(x => x.ref === '0123936109').status, 'cancelled'); assert.deepEqual(cx.acks, ['rev1'])
  // Channex lowers its own number at a booking; new + cancelled between two updates must open it again
  cx.free[`${ROOM} ${day(40)}`] = 0
  cx.feed = [revision('rev4', { booking_id: 'b9', ota_reservation_code: 'X9', arrival_date: day(40), departure_date: day(41) }), revision('rev5', { booking_id: 'b9', ota_reservation_code: 'X9', arrival_date: day(40), departure_date: day(41), status: 'cancelled' })]
  await S.pullChannex(); await pushAll(); assert.equal(free(day(40)), 1)
  assert.equal((await a.delete(`${B}/${own.id}`)).status, 204); await pushAll(); assert.equal(free(day(21)), 1)
})

test('TEST 5: changed dates: the old ones open, the new ones close', async () => {
  cx.feed = [revision('rev6', { booking_id: 'b2', ota_name: 'BookingCom', secondary_ota: null, ota_reservation_code: '4112345', arrival_date: day(33), departure_date: day(35), status: 'modified', amount: '12000' })]
  await S.pullChannex(); await pushAll()
  const all = (await online()).filter(x => x.ref === '4112345'); assert.equal(all.length, 1); assert.equal(all[0].checkIn, day(33)); assert.equal(all[0].amount, 12000)
  assert.equal(free(day(30)), 1); assert.equal(free(day(33)), 0); assert.equal(free(day(34)), 0)
  assert.ok((await logs()).some(x => x.action.includes('→') && x.status === 'synced'))
  const b = await offline({ checkIn: day(50), checkOut: day(51) }); await pushAll()
  assert.equal((await a.put(`${B}/${b.id}`).send(booking({ checkIn: day(52), checkOut: day(53) }))).status, 200); await pushAll()
  assert.equal(free(day(50)), 1); assert.equal(free(day(52)), 0)
  await a.delete(`${B}/${b.id}`)
})

test('TEST 6: a site that is down: retrying is shown, others go on, then it works; after the last try the admin is told', async () => {
  jobs.useQueue()
  jobs.handle('channel-plan', S.plan); jobs.handle('channel-pull', S.pullChannex); jobs.handle('channel-ical', S.pullCalendar); jobs.handle('channel-push', S.push, { retries: 2, backoffMs: 1000 })
  jobs.startWorker()
  const wait = async (what, f) => { for (let i = 0; i < 150; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 100)) } assert.fail(what) }
  await wait('first', async () => !(await sql(`SELECT 1 FROM jobs WHERE status IN ('queued','running')`)).length)
  cx.fail = 1; cx.status = 503
  const b = await offline({ checkIn: day(60), checkOut: day(61) }), mine = async () => (await logs()).find(x => x.bookingRef === b.ref)
  const l = await wait('retrying', async () => { const x = await mine(); return x.status === 'retrying' && x }); assert.match(l.error, /Channex has a problem/)
  await wait('synced after the retry', async () => (await mine()).status === 'synced'); assert.equal(free(day(60)), 0)
  // never works
  cx.fail = 99; const b2 = await offline({ checkIn: day(62), checkOut: day(63) })
  await wait('failed', async () => (await logs()).find(x => x.bookingRef === b2.ref)?.status === 'failed')
  let o = await overview(); assert.ok(o.failed >= 1); assert.match(o.links[0].error, /Channex/); assert.ok(o.links[0].waiting >= 1)
  // the regular check tries again by itself
  cx.fail = 0; await new Promise(r => setTimeout(r, 100)); await S.check()
  await wait('synced by the check', async () => (await logs()).find(x => x.bookingRef === b2.ref)?.status === 'synced')
  o = await overview(); assert.equal(o.links[0].error, ''); assert.equal(o.failed, 0); assert.equal(free(day(62)), 0)
  // too many requests, and a refused key: the first is waited for, the second is not tried again and again
  cx.fail = 1; cx.status = 429; const b3 = await offline({ checkIn: day(64), checkOut: day(65) }); await wait('after 429', async () => (await logs()).find(x => x.bookingRef === b3.ref)?.status === 'synced')
  for (const x of [b, b2, b3]) await a.delete(`${B}/${x.id}`)
  await wait('quiet', async () => !(await sql(`SELECT 1 FROM jobs WHERE status IN ('queued','running')`)).length)
  // a part of the dates refused is not "synced"
  cx.warn = { warning: { availability: ['is invalid'] } }; const b4 = await offline({ checkIn: day(66), checkOut: day(67) }); await wait('warning', async () => ['retrying', 'failed'].includes((await logs()).find(x => x.bookingRef === b4.ref)?.status))
  cx.warn = null; await wait('ok', async () => (await logs()).find(x => x.bookingRef === b4.ref)?.status === 'synced'); await a.delete(`${B}/${b4.id}`)
  await wait('quiet', async () => !(await sql(`SELECT 1 FROM jobs WHERE status IN ('queued','running')`)).length)
})

test('hotel: rooms are counted per category; a full category closes on the website; a booking of two rooms', async () => {
  for (const [room, r] of [['Deluxe', 'r-del'], ['Standard', 'r-std']]) assert.equal((await a.post(`${C}/links`).send({ provider: 'channex', propertyId: hotel, room, remoteProperty: 'p-hotel', remoteRoom: r })).status, 201)
  const go = () => S.push({ provider: 'channex', remoteProperty: 'p-hotel' }); await go()
  assert.equal(free(day(10), 'r-del'), 2); assert.equal(free(day(10), 'r-std'), 5)
  const h = o => booking({ propertyId: hotel, checkIn: day(10), checkOut: day(11), ...o })
  assert.equal((await a.post(B).send(h({ room: 'Deluxe', rooms: 1 }))).status, 201); await go(); assert.equal(free(day(10), 'r-del'), 1); assert.equal(free(day(10), 'r-std'), 5)
  assert.deepEqual((await site(hotel)).roomTypes[0].bookedDates, [])
  const room = (t, d = 10) => ({ room_type_id: t, checkin_date: day(d), checkout_date: day(d + 1), amount: '2000', occupancy: { adults: 2 } })
  cx.feed = [revision('rev7', { booking_id: 'h1', property_id: 'p-hotel', ota_name: 'Agoda', secondary_ota: null, ota_reservation_code: 'AG1', amount: '6000', rooms: [room('r-del'), room('r-std'), room('r-std')] })]; await S.pullChannex(); await go()
  assert.equal(free(day(10), 'r-del'), 0); assert.equal(free(day(10), 'r-std'), 3)
  let rows = await online(hotel); assert.deepEqual(rows.map(r => [r.room, r.details.rooms, r.amount]).sort(), [['Deluxe', 1, 2000], ['Standard', 2, 4000]])
  assert.deepEqual((await site(hotel)).roomTypes[0].bookedDates, [day(10)], 'full: closed on the website'); assert.deepEqual((await sql(`SELECT "roomTypes" FROM properties WHERE "publicId" = $1`, [hotel]))[0].roomTypes[0].bookedDates, [], 'never stored')
  assert.equal((await a.post(B).send(h({ room: 'Deluxe' }))).status, 409)
  cx.feed = [revision('rev8', { booking_id: 'h1', property_id: 'p-hotel', ota_name: 'Agoda', secondary_ota: null, ota_reservation_code: 'AG1', status: 'modified', rooms: [room('r-std', 12)] })]; await S.pullChannex(); await go()
  rows = await online(hotel); assert.equal(rows.length, 2, 'changed, not stored again'); assert.equal(rows.find(r => r.room === 'Deluxe').status, 'cancelled')
  assert.equal(free(day(10), 'r-del'), 1); assert.equal(free(day(10), 'r-std'), 5); assert.equal(free(day(12), 'r-std'), 4)
  // more rooms sold than there are
  cx.feed = [revision('rev9', { booking_id: 'h2', property_id: 'p-hotel', ota_name: 'Agoda', secondary_ota: null, ota_reservation_code: 'AG2', rooms: [room('r-del', 15), room('r-del', 15), room('r-del', 15)] })]; await S.pullChannex(); await go()
  assert.equal(free(day(15), 'r-del'), 0); assert.equal((await overview()).conflicts[0].day, day(15))
  cx.feed = [revision('rev10', { booking_id: 'h2', property_id: 'p-hotel', status: 'cancelled', rooms: [room('r-del', 15)] })]; await S.pullChannex(); await go(); assert.equal(free(day(15), 'r-del'), 2); assert.equal((await overview()).conflicts.length, 0)
  const vague = await a.post(B).send(h({ checkIn: day(17), checkOut: day(18) })); assert.equal(vague.status, 201); assert.equal((await overview()).withoutRoom.length, 1, 'the admin is asked for the category')
  await a.delete(`${B}/${vague.body.data.booking.id}`)
})

test('a booking for a place that is not connected is not lost: not confirmed, shown as failed, stored once it is connected', async () => {
  cx.acks = []; cx.feed = [revision('rev11', { booking_id: 'u1', property_id: 'p-new', ota_reservation_code: 'U1' }), revision('rev12', { booking_id: 'u2', ota_reservation_code: 'U2', arrival_date: day(70), departure_date: day(71) })]
  assert.deepEqual(await S.pullChannex(), { saved: 1, problems: 1 }); assert.deepEqual(cx.acks, ['rev12'], 'the good one is not held up')
  assert.equal((await logs('status=failed')).filter(x => x.bookingRef === 'U1').length, 1); await S.pullChannex(); assert.equal((await logs('status=failed')).filter(x => x.bookingRef === 'U1').length, 1, 'one row, not one per try')
  await sql(`INSERT INTO channel_links (id, provider, channel, "propertyId", "remoteProperty", "remoteRoom") VALUES ($1, 'channex', 'channex', $2, 'p-new', $3)`, ['a'.repeat(24), farm2, ROOM])
  await S.pullChannex(); assert.equal((await online(farm2))[0].ref, 'U1'); assert.equal((await logs()).find(x => x.bookingRef === 'U1' && x.direction === 'in').status, 'synced')
  // typed in by hand before the message came: completed, not stored twice, and what was typed stays
  const t = await a.post(P).send({ propertyId: farm, platform: 'Agoda', reference: 'ag-77', guestName: 'Typed Name', checkIn: day(80), checkOut: day(81), amount: 5000 }); assert.equal(t.status, 201)
  cx.feed = [revision('rev13', { booking_id: 'u3', ota_name: 'Agoda', secondary_ota: null, ota_reservation_code: 'AG-77', arrival_date: day(80), departure_date: day(82) })]; await S.pullChannex()
  const x = (await online()).filter(b => b.source === 'Agoda'); assert.equal(x.length, 1); assert.equal(x[0].guestName, 'Typed Name'); assert.equal(x[0].amount, 5000); assert.equal(x[0].checkOut, day(82))
  // removed here: stays in the list as cancelled, takes no dates
  assert.equal((await a.delete(`${P}/${x[0].id}`)).status, 204); assert.equal((await online()).find(b => b.id === x[0].id).status, 'cancelled'); assert.equal((await site()).bookedDates.includes(day(80)), false)
  // another currency is never taken for rupees
  cx.feed = [revision('rev14', { booking_id: 'u4', ota_reservation_code: 'TH1', currency: 'THB', arrival_date: day(84), departure_date: day(85) })]; await S.pullChannex()
  const th = (await online()).find(b => b.ref === 'TH1'); assert.equal(th.amount, 0); assert.match(th.details.notes, /THB 9100/)
})

test('webhook: only with the secret; it only starts reading', async () => {
  const hook = '/api/v1/channels/channex/webhook'
  assert.equal((await a.post(`${C}/accounts/channex/instant`)).status, 200)
  const w = cx.webhooks[0]; assert.equal(w.callback_url, `https://site.test${hook}`); assert.equal(w.send_data, false)
  assert.equal((await request(app).post(hook).send({ event: 'booking' })).status, 401); assert.equal((await request(app).post(hook).set('X-Basera-Secret', 'x').send({ event: 'booking' })).status, 401)
  cx.feed = [revision('rev15', { booking_id: 'w1', ota_reservation_code: 'W1', arrival_date: day(90), departure_date: day(91) })]
  assert.equal((await request(app).post(hook).set('X-Basera-Secret', w.headers['X-Basera-Secret']).send({ event: 'booking', payload: { booking_id: 'fake' } })).status, 200)
  for (let i = 0; i < 50 && !(await online()).some(b => b.ref === 'W1'); i++) await new Promise(r => setTimeout(r, 100))
  assert.ok((await online()).some(b => b.ref === 'W1'))
  assert.equal((await request(app).post(hook).set('X-Basera-Secret', w.headers['X-Basera-Secret']).send({ event: 'sync_error', property_id: PROP })).status, 200)
  assert.match((await overview()).links.find(l => l.remoteProperty === PROP).error, /could not deliver/)
})

test('calendar links: our calendar without guests, theirs becomes bookings, and nothing goes in circles', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'Calendar Farm' })).body.data.id, url = k => `http://127.0.0.1:${port}/ics/${k}`
  for (const bad of ['http://169.254.169.254/x', 'https://evil.com/ical', 'https://airbnb.com.evil.com/x', 'https://user@www.airbnb.com/x']) assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'airbnb', propertyId: f, importUrl: bad })).status, 400, bad)
  ics.airbnb = '<html>login</html>'; assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'airbnb', propertyId: f, importUrl: url('airbnb') })).status, 422, 'not a calendar')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'mytravaly', propertyId: f })).status, 400, 'MyTravaly has none')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'booking', propertyId: farm })).status, 409, 'already through Channex')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'booking', propertyId: hotel, room: 'Standard' })).status, 400, 'five rooms cannot be told by a calendar')
  ics.airbnb = ics.booking = cal([])
  const add = async k => (await a.post(`${C}/links`).send({ provider: 'ical', channel: k, propertyId: f, importUrl: url(k) })).body.data.id, A = await add('airbnb'), K = await add('booking')
  const L = async id => (await overview()).links.find(l => l.id === id), out = async id => new URL((await L(id)).exportUrl).pathname
  assert.equal(JSON.stringify(await overview()).includes('/ics/'), false, 'their secret link is not shown')
  const read = async (id, browser) => { const r = request(app).get(await out(id)); if (browser) r.set('Sec-Fetch-Mode', 'navigate'); const x = await r; assert.equal(x.status, 200); return x.text }
  const closed = t => [...t.matchAll(/DTSTART;VALUE=DATE:(\d+)\r\nDTEND;VALUE=DATE:(\d+)/g)].map(m => `${m[1]}-${m[2]}`), span = (x, y) => `${day(x)}-${day(y)}`.replace(/(\d{4})-(\d\d)-(\d\d)/g, '$1$2$3'), pull = id => S.pullCalendar({ linkId: id })
  const own = (await a.post(B).send(booking({ propertyId: f, checkIn: day(10), checkOut: day(12) }))).body.data.booking, row = async t => (await logs(`property=${f}`)).filter(l => l.bookingRef === own.ref && l.target === t)
  assert.equal((await row('Airbnb'))[0].status, 'pending')
  await read(A, true); assert.equal((await row('Airbnb'))[0].status, 'pending', 'looking at it in a browser is not Airbnb reading it')
  const text = await read(A); assert.deepEqual(closed(text), [span(10, 12)]); assert.equal(/Asha|9876|FM0/.test(text), false, 'no guest data'); assert.equal((await row('Airbnb'))[0].status, 'synced'); assert.equal((await row('Booking.com'))[0].status, 'pending')
  // both sites now show our closed dates as their own: ignored
  await read(K)
  ics.booking = cal([['k1', day(10), day(12), 'CLOSED - Not available']]); ics.airbnb = cal([['x1', day(10), day(12), 'Airbnb (Not available)']])
  await pull(K); await pull(A); assert.equal((await online(f)).length, 0)
  // a real one on each
  ics.airbnb = cal([['x1', day(10), day(12), 'Airbnb (Not available)'], ['x2', day(14), day(16), 'Reserved', 'Reservation URL: https://www.airbnb.com/hosting/reservations/details/HMABC12345\\nPhone Number (Last 4 Digits): 1234']])
  await pull(A); let r = await online(f); assert.equal(r.length, 1); assert.equal(r[0].source, 'Airbnb'); assert.equal(r[0].ref, 'HMABC12345'); assert.ok((await site(f)).bookedDates.includes(day(15)))
  await pull(A); assert.equal((await online(f)).length, 1, 'once')
  assert.deepEqual(closed(await read(K)), [span(10, 12), span(14, 16)], 'the others are told'); assert.deepEqual(closed(await read(A)), [span(10, 12)], 'Airbnb is not told its own booking')
  // Booking.com joins our closed dates with a new booking of its own: only the new nights count
  ics.booking = cal([['k2', day(10), day(13), 'CLOSED - Not available'], ['k3', day(14), day(16), 'CLOSED - Not available']]); await pull(K)
  r = (await online(f)).filter(b => b.source === 'Booking.com'); assert.deepEqual(r.map(b => [b.checkIn, b.checkOut]), [[day(12), day(13)]])
  await pull(K); assert.equal((await online(f)).filter(b => b.source === 'Booking.com').length, 1)
  // our booking is cancelled; Booking.com still shows the old closed dates for a while: not a new booking
  assert.equal((await a.patch(`${B}/${own.id}/status`).send({ status: 'cancelled' })).status, 200); await read(K); await pull(K)
  r = (await online(f)).filter(b => b.source === 'Booking.com' && b.status === 'confirmed'); assert.deepEqual(r.map(b => [b.checkIn, b.checkOut]), [[day(12), day(13)]], 'no ghost')
  // details typed in by hand stay when the calendar is read again; other dates are taken over
  const ab = (await online(f)).find(b => b.source === 'Airbnb')
  assert.equal((await a.put(`${P}/${ab.id}`).send({ propertyId: f, platform: 'Airbnb', reference: 'HMABC12345', guestName: 'Meera', phone: '9811111111', checkIn: day(14), checkOut: day(16), amount: 15000 })).status, 200)
  ics.airbnb = cal([['x2', day(14), day(17), 'Reserved']]); await pull(A); const m = (await online(f)).find(b => b.id === ab.id); assert.equal(m.guestName, 'Meera'); assert.equal(m.amount, 15000); assert.equal(m.checkOut, day(17))
  // gone once = maybe a hiccup, gone twice = cancelled; an error of the site changes nothing
  ics.status = 500; await assert.rejects(pull(A), /answered 500/); ics.status = 200; assert.match((await L(A)).readError, /500/)
  ics.airbnb = cal([]); await pull(A); assert.equal((await online(f)).find(b => b.id === ab.id).status, 'confirmed'); assert.equal((await L(A)).readError, '')
  await pull(A); assert.equal((await online(f)).find(b => b.id === ab.id).status, 'cancelled'); assert.equal((await site(f)).bookedDates.includes(day(15)), false)
  // new names for the same events every time do not make new bookings
  ics.booking = cal([['zz9', day(12), day(13), 'CLOSED - Not available']]); await pull(K); await pull(K); assert.equal((await online(f)).filter(b => b.source === 'Booking.com').length, 1)
  assert.equal((await request(app).get(`/api/v1/channels/ical/${'x'.repeat(32)}.ics`)).status, 404)
  // the site stopped reading our calendar
  const late = (await a.post(B).send(booking({ propertyId: f, checkIn: day(100), checkOut: day(101) }))).body.data.booking
  await sql(`UPDATE sync_logs SET "createdAt" = now() - interval '25 hours' WHERE "bookingRef" = $1`, [late.ref]); await S.check(); assert.match((await L(K)).error, /has not read our calendar/)
  assert.equal((await a.delete(`${C}/links/${K}`)).status, 204); assert.equal((await online(f)).filter(b => b.source === 'Booking.com').length, 1, 'bookings stay when a connection is removed')
})

test('MyTravaly: free rooms are sent signed; nights sold there are noticed, closed everywhere and not opened again', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'MT Farm' })).body.data.id, apiUrl = `http://127.0.0.1:${port}/mt`
  assert.equal((await a.put(`${C}/accounts/mytravaly`).send({ managerId: 'M1', key: 'mt-key', apiUrl: 'https://evil.com/v1' })).status, 400)
  assert.equal((await a.put(`${C}/accounts/mytravaly`).send({ managerId: 'M1', key: 'wrong', apiUrl })).status, 200)
  assert.equal((await a.post(`${C}/remote/mytravaly`).send({ hotelCode: '4991603744', accessToken: 'tok' })).status, 422, 'wrong key is refused by MyTravaly')
  await a.put(`${C}/accounts/mytravaly`).send({ managerId: 'M1', key: 'mt-key', apiUrl })
  assert.equal((await a.post(`${C}/remote/mytravaly`).send({ hotelCode: '4991603744', accessToken: 'tok' })).body.data.rooms[0].id, '888')
  assert.equal((await a.post(`${C}/links`).send({ provider: 'mytravaly', propertyId: f, remoteProperty: '4991603744', remoteRoom: '888', accessToken: 'tok' })).status, 201)
  const go = () => S.push({ provider: 'mytravaly', remoteProperty: '4991603744' }); await go(); assert.deepEqual(mt.left[day(8)], { n: 1, stop: false })
  const b = await offline({ propertyId: f, checkIn: day(8), checkOut: day(9) }); await go(); assert.deepEqual(mt.left[day(8)], { n: 0, stop: true })
  await a.delete(`${B}/${b.id}`); await go(); assert.deepEqual(mt.left[day(8)], { n: 1, stop: false })
  mt.left[day(11)] = { n: 0, stop: false }; mt.left[day(12)] = { n: 0, stop: false }; await go(); await go()
  const s = await online(f); assert.equal(s.length, 1); assert.deepEqual([s[0].source, s[0].checkIn, s[0].checkOut], ['MyTravaly', day(11), day(13)]); assert.equal(mt.left[day(11)].n, 0); assert.ok((await site(f)).bookedDates.includes(day(12)))
  mt.fail = true; await offline({ propertyId: f, checkIn: day(30), checkOut: day(31) }); await assert.rejects(go(), /MyTravaly has a problem/); mt.fail = false; await go(); assert.equal(mt.left[day(30)].stop, true)
})

test('a viewer sees everything and changes nothing; disconnecting says "not connected"', async () => {
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'Vi Ewer', username: 'viewer1', email: 'v@test.com', password: 'Viewer12345', role: 'viewer' })).status, 201)
  const v = request.agent(app); assert.equal((await v.post('/api/admin/login').send({ username: 'viewer1', password: 'Viewer12345' })).status, 200)
  assert.equal((await v.get(C)).status, 200); assert.equal((await v.post(`${C}/sync`)).status, 403); assert.equal((await v.put(`${C}/accounts/channex`).send({ apiKey: KEY })).status, 403); assert.equal((await v.delete(`${C}/accounts/channex`)).status, 403)
  assert.equal((await a.delete(`${C}/accounts/channex`)).status, 204); assert.equal((await overview()).accounts.channex, null)
  const b = await offline({ checkIn: day(95), checkOut: day(96) }), l = (await logs()).find(x => x.bookingRef === b.ref); assert.equal(l.status, 'failed'); assert.match(l.error, /Not connected/)
})

test('own booking sites: added once, connected by calendar, never to an inner address, bookings under their name', async () => {
  const add = name => a.post(`${C}/sites`).send({ name })
  for (const [n, s] of [['Airbnb', 409], ['booking com', 409], ['MMT!', 400], ['MMT', 409], ['Goibibo', 409], ['<b>', 400], ['Vrbo', 201], ['vrbo', 409]]) assert.equal((await add(n)).status, s, n)
  assert.equal((await overview()).channels.find(c => c.key === 'own:Vrbo').own, true)
  const { isPublicIp } = await import('../src/modules/channels/channel.ical.js')
  for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fe80::1', 'fd00::1', '2002:7f00:1::']) assert.equal(isPublicIp(ip), false, ip)
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(isPublicIp(ip), true, ip)
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'Own Farm' })).body.data.id, link = o => a.post(`${C}/links`).send({ provider: 'ical', channel: 'own:Vrbo', propertyId: f, ...o })
  for (const u of ['http://vrbo.com/x.ics', 'https://169.254.169.254/x', 'https://[::1]/x', 'https://localhost/x', 'https://a:b@vrbo.com/x']) assert.equal((await link({ importUrl: u })).status, 400, u)
  const r = await link({ importUrl: 'https://localhost.localdomain/x' }); assert.equal(r.status, 422, 'leads to this machine or nowhere')
  assert.equal((await link({ channel: 'own:Nobody' })).status, 400)
  ics.own = cal([['v1', day(20), day(22), 'Blocked']])
  assert.equal((await link({ importUrl: `http://127.0.0.1:${port}/ics/own` })).status, 201)
  const l = (await overview()).links.find(x => x.channel === 'own:Vrbo'); await S.pullCalendar({ linkId: l.id }); await S.pullCalendar({ linkId: l.id })
  const b = await online(f); assert.deepEqual(b.map(x => [x.source, x.checkIn, x.checkOut]), [['Vrbo', day(20), day(22)]]); assert.ok((await site(f)).bookedDates.includes(day(21)))
  assert.equal((await a.delete(`${C}/sites/Vrbo`)).status, 409, 'still connected'); await a.delete(`${C}/links/${l.id}`); assert.equal((await a.delete(`${C}/sites/Vrbo`)).status, 204)
  assert.equal((await online(f)).length, 1, 'its bookings stay')
  // a site that is connected inside Channex is recognised by its title
  await add('Expedia'); cx.channels = [{ channel: 'EXP', title: 'Expedia Gurgaon', is_active: true, properties: [PROP] }]; await a.put(`${C}/accounts/channex`).send({ apiKey: KEY })
  assert.equal((await overview()).accounts.channex.channels[0].key, 'own:Expedia')
})

test('dates blocked by hand here close every connected site, and open again there when opened here', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'Block Farm' })).body.data.id
  ics.airbnb = ics.booking = cal([])
  for (const k of ['airbnb', 'booking']) assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: k, propertyId: f, importUrl: `http://127.0.0.1:${port}/ics/${k}` })).status, 201)
  const links = (await overview()).links.filter(l => l.propertyId === f), read = async l => (await request(app).get(new URL(l.exportUrl).pathname)).text, start = `DTSTART;VALUE=DATE:${day(9).replaceAll('-', '')}`
  const set = async b => assert.equal((await a.patch(`/api/v1/admin/properties/${f}/availability`).send(b)).status, 200)
  await set({ block: [day(9)] })
  assert.deepEqual((await logs(`property=${f}`)).filter(l => /blocked by hand/.test(l.action)).map(l => l.target).sort(), ['Airbnb', 'Booking.com'])
  for (const l of links) assert.ok((await read(l)).includes(start))
  await set({ unblock: [day(9)] }); for (const l of links) assert.ok(!(await read(l)).includes(start))
})

test('MakeMyTrip calendar: single nights become stays; a calendar that is not open yet is no booking; nothing is lost beside it', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'MMT Farm' })).body.data.id, nn = (x, y) => nights(day(x), day(y)).map(d => [`u${d}`, d, nights(d, day(400))[1], 'Ingoibibo (Not Available)'])
  await offline({ propertyId: f, checkIn: day(3), checkOut: day(4) }) // the owner had closed this night there by hand
  ics.mmt = cal([...nn(3, 3), ...nn(5, 6), ...nn(40, 129)])
  assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'makemytrip', propertyId: f, importUrl: `http://127.0.0.1:${port}/ics/mmt` })).status, 201)
  const L = async () => (await overview()).links.find(l => l.propertyId === f), id = (await L()).id, pull = () => S.pullCalendar({ linkId: id })
  const got = async () => (await online(f)).filter(b => b.status === 'confirmed').map(b => [b.source, b.checkIn, b.checkOut]).sort((x, y) => x[1].localeCompare(y[1])), m = (x, y) => ['MakeMyTrip', day(x), day(y)]
  await pull(); await pull(); assert.deepEqual(await got(), [m(5, 7)]); assert.deepEqual((await L()).notCopied, [{ from: day(40), to: day(130) }])
  assert.ok(!(await site(f)).bookedDates.includes(day(50)), 'the website stays open there'); assert.ok((await site(f)).bookedDates.includes(day(6))); assert.equal((await overview()).conflicts.filter(c => c.propertyId === f).length, 0)
  // sold right before the closed stretch, one night more beside a known stay; the closed stretch grows at its far end
  ics.mmt = cal([...nn(3, 3), ...nn(5, 7), ...nn(38, 131)]); await pull(); await pull(); assert.deepEqual(await got(), [m(5, 7), m(7, 8), m(38, 40)])
  // the calendar opens there, then one of those nights is sold
  ics.mmt = cal([...nn(5, 7), ...nn(38, 39), ...nn(80, 131)]); await pull(); ics.mmt = cal([...nn(5, 7), ...nn(38, 39), ...nn(60, 60), ...nn(80, 131)]); await pull(); assert.deepEqual((await got()).at(-1), m(60, 61))
  // partly given back, and cancelled: after two looks; removed here stays removed
  ics.mmt = cal([...nn(6, 7), ...nn(60, 60)]); await pull(); assert.equal((await got()).length, 4); await pull(); assert.deepEqual(await got(), [m(6, 7), m(7, 8), m(60, 61)])
  await a.delete(`${P}/${(await online(f)).find(b => b.checkIn === day(60)).id}`); await pull(); assert.deepEqual(await got(), [m(6, 7), m(7, 8)])
  // sold there on a night that is taken here since: both are kept and the admin is warned
  await offline({ propertyId: f, checkIn: day(20), checkOut: day(21) }); ics.mmt = cal([...nn(6, 7), ...nn(20, 20), ...nn(60, 60)]); await pull(); assert.equal((await overview()).conflicts.filter(c => c.propertyId === f)[0].day, day(20))
})

test('closed for long on a site but open here: shown until it is closed here too; listed on a site without a connection is shown', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'Long Farm', listings: [{ platform: 'airbnb', url: 'https://www.airbnb.com/rooms/1' }, { platform: 'mmt', url: 'https://www.makemytrip.com/x' }, { platform: 'agoda', url: 'https://agoda.com/x', hidden: true }] })).body.data.id
  const nn = (x, y) => nights(day(x), day(y)).map(d => [`u${d}`, d, nights(d, day(800))[1], 'Ingoibibo (Not Available)']), // without the failed sends of the tests above: they are tried again in the background, so their number changes
    alerts = async () => { for (;;) { const f = (await overview()).failed, n = (await a.get(`${C}/alerts`)).body.data.count; if ((await overview()).failed === f) return n - f } }
  const stat = async () => (await a.get('/api/v1/admin/dashboard')).body.data.propertyStats.find(p => p.id === f), before = await alerts()
  assert.deepEqual((await stat()).channelIssues, ['Listed on MakeMyTrip, but its calendar is not connected', 'Listed on Airbnb, but its calendar is not connected'])
  assert.deepEqual((await overview()).properties.find(p => p.id === f).listedOn, ['Airbnb', 'MakeMyTrip'])
  ics.long = cal([...nn(37, 125), ...nn(300, 400)]) // the second one is far away: that calendar is just not open yet
  const r = await a.post(`${C}/links`).send({ provider: 'ical', channel: 'makemytrip', propertyId: f, importUrl: `http://127.0.0.1:${port}/ics/long` }); assert.equal(r.status, 201, JSON.stringify(r.body)); await S.pullCalendar({ linkId: r.body.data.id })
  const mine = async () => (await overview()).closedThere.filter(x => x.propertyId === f).map(x => [x.site, x.from, x.to]), dmy = d => d.split('-').reverse().join('/')
  assert.deepEqual(await mine(), [['MakeMyTrip', day(37), day(126)]]); assert.equal(await alerts(), before + 1); assert.ok((await stat()).channelIssues.includes(`Closed on MakeMyTrip from ${dmy(day(37))}, open again ${dmy(day(126))}, but open on the website`))
  await a.patch(`/api/v1/admin/properties/${f}/availability`).send({ block: nights(day(37), day(125)) }); assert.deepEqual(await mine(), []); assert.equal(await alerts(), before)
})

// Basera and the four sites, all by calendar link, like an owner without a channel manager
async function fiveWay(title) {
  const f = (await a.post('/api/v1/admin/properties').send({ title })).body.data.id, sites = { makemytrip: 'MakeMyTrip', booking: 'Booking.com', agoda: 'Agoda', airbnb: 'Airbnb' }, ids = {}
  for (const k of Object.keys(sites)) { ics[k] = cal([]); const r = await a.post(`${C}/links`).send({ provider: 'ical', channel: k, propertyId: f, importUrl: `http://127.0.0.1:${port}/ics/${k}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); ids[k] = r.body.data.id }
  const links = (await overview()).links.filter(l => l.propertyId === f), path = k => new URL(links.find(l => l.channel === k).exportUrl).pathname
  const pull = (k, o = {}) => S.pullCalendar({ linkId: ids[k], ...o }); for (const k in sites) await pull(k)
  // what a site sells: closed on the days its own calendar or ours says so
  const shut = async (k, d) => (await request(app).get(path(k))).text.includes(`DTSTART;VALUE=DATE:${d.replaceAll('-', '')}`), here = async d => (await site(f)).bookedDates.includes(d)
  const word = { makemytrip: 'Ingoibibo (Not Available)', booking: 'CLOSED - Not available', agoda: 'Not available', airbnb: 'Reserved' }
  return { f, sites, ids, pull, shut, here, word }
}

test('all 20 directions: a booking anywhere closes everywhere else once, comes back as nothing new, and its cancellation opens everywhere', async () => {
  const { f, sites, pull, shut, here, word } = await fiveWay('Five Way Farm'), keys = Object.keys(sites), checked = []
  for (const [i, from] of keys.entries()) {
    const d = day(20 + i * 5), e = day(21 + i * 5), own = [`own-${from}`, d, e, word[from]]
    ics[from] = cal([own]); await pull(from); assert.ok(await here(d), `${from} → website`); checked.push(`${from}>basera`)
    for (const to of keys.filter(k => k !== from)) { assert.ok(await shut(to, d), `${from} → ${to}`); checked.push(`${from}>${to}`) }
    assert.ok(!(await shut(from, d)), 'the site is not told its own booking')
    // every other site now repeats our closed night in its own calendar: no loop, nothing new
    for (const to of keys.filter(k => k !== from)) { ics[to] = cal([[`echo-${to}`, d, e, to === 'airbnb' ? 'Airbnb (Not available)' : word[to]]]); await pull(to); await pull(to) }
    assert.equal((await online(f)).filter(b => b.status === 'confirmed').length, 1, 'one booking, not five')
    ics[from] = cal([]); await pull(from); await pull(from)
    assert.ok(!(await here(d))); for (const to of keys) assert.ok(!(await shut(to, d)), `opened again: ${from} → ${to}`)
    for (const to of keys) { await pull(to); ics[to] = cal([]); await pull(to); await pull(to) }
    assert.equal((await online(f)).filter(b => b.status === 'confirmed').length, 0, 'the old closed nights of the others are no booking')
  }
  // from here: offline booking, and a night taken twice stays closed when one of the two goes
  const b = await offline({ propertyId: f, checkIn: day(50), checkOut: day(51) }); for (const to of keys) { assert.ok(await shut(to, day(50)), `basera → ${to}`); checked.push(`basera>${to}`) }
  assert.equal(new Set(checked).size, 20)
  ics.agoda = cal([['late', day(50), day(52), word.agoda]]); await pull('agoda')
  assert.equal((await a.patch(`${B}/${b.id}/status`).send({ status: 'cancelled' })).status, 200); assert.ok(await here(day(51))); assert.ok(!(await here(day(50)))); assert.ok(await shut('airbnb', day(51)))
  // two sites sell the same night before either knows: both kept, shown as double booking
  ics.makemytrip = cal([['m', day(60), day(61), word.makemytrip]]); ics.booking = cal([['b', day(60), day(61), word.booking]])
  const { conflicts } = (await Promise.all([pull('makemytrip'), pull('booking')]), await overview()); assert.equal(conflicts.filter(c => c.propertyId === f && c.day === day(60)).length, 1)
})

test('two MakeMyTrip accounts of one property: a booking in one closes the website and the other, both ways', async () => {
  const f = (await a.post('/api/v1/admin/properties').send({ title: 'Two Account Farm' })).body.data.id, url = k => `http://127.0.0.1:${port}/ics/${k}`, W = 'Blocked'
  const add = async b => a.post(`${C}/links`).send({ provider: 'ical', channel: 'makemytrip', propertyId: f, ...b }), pull = id => S.pullCalendar({ linkId: id }), own = b => cal(b)
  ics.mmt1 = ics.mmt2 = ics.mmt3 = ics.air = cal([])
  const one = (await add({ importUrl: url('mmt1') })).body.data.id
  assert.equal((await add({})).status, 409, 'the same account twice'); assert.equal((await add({ newAccount: true })).status, 400, 'an account needs a name')
  let r = await add({ newAccount: true, accountName: 'Second', importUrl: url('mmt1') }); assert.equal(r.status, 409); assert.match(JSON.stringify(r.body), /already used here for MakeMyTrip/)
  r = await add({ newAccount: true, accountName: 'Second', importUrl: url('mmt2') }); assert.equal(r.status, 201, JSON.stringify(r.body)); const two = r.body.data.id
  assert.equal((await add({ newAccount: true, accountName: 'second' })).status, 409, 'a name once'); assert.equal((await add({ account: 'nope' })).status, 400)
  assert.equal((await a.patch(`${C}/links/${two}`).send({ importUrl: url('mmt1') })).status, 409)
  const air = (await a.post(`${C}/links`).send({ provider: 'ical', channel: 'airbnb', propertyId: f, importUrl: url('air') })).body.data.id
  const L = async id => (await overview()).links.find(l => l.id === id), shut = async (id, d) => { const t = (await request(app).get(new URL((await L(id)).exportUrl).pathname)).text; return [...t.matchAll(/DTSTART;VALUE=DATE:(\d+)\r\nDTEND;VALUE=DATE:(\d+)/g)].some(m => m[1] <= d.replaceAll('-', '') && d.replaceAll('-', '') < m[2]) }
  assert.notEqual((await L(one)).exportUrl, (await L(two)).exportUrl); for (const id of [one, two, air]) { await pull(id); await shut(id, day(1)) }
  const live = async () => (await online(f)).filter(b => b.status === 'confirmed')

  // each account in turn sells a night
  for (const [i, [from, k, other, ko]] of [[one, 'mmt1', two, 'mmt2'], [two, 'mmt2', one, 'mmt1']].entries()) {
    const d = day(20 + i * 5), e = day(21 + i * 5)
    ics[k] = own([['s', d, e, W]]); await pull(from)
    assert.ok((await site(f)).bookedDates.includes(d), 'website'); assert.equal((await live()).length, 1); assert.equal((await live())[0].source, 'MakeMyTrip')
    const waiting = (await logs(`property=${f}&status=pending`)).map(l => l.target).sort(); assert.deepEqual(waiting, ['Airbnb', i ? 'MakeMyTrip' : 'MakeMyTrip (Second)'], 'only the others are told')
    assert.ok(await shut(other, d), 'the other account'); assert.ok(await shut(air, d)); assert.equal(await shut(from, d), false, 'not told its own')
    ics[ko] = own([['echo', d, e, W]]); await pull(other); await pull(other); await pull(from); assert.equal((await live()).length, 1, 'comes back as nothing new')
    // cancelled there: opens everywhere
    ics[k] = cal([]); await pull(from); await pull(from); assert.equal((await live()).length, 0); assert.equal((await site(f)).bookedDates.includes(d), false); assert.equal(await shut(other, d), false); assert.equal(await shut(air, d), false)
    ics[ko] = cal([]); await pull(other); await pull(other); assert.equal((await live()).length, 0)
  }
  // website → both accounts
  const b = await offline({ propertyId: f, checkIn: day(40), checkOut: day(41) }); assert.ok(await shut(one, day(40)) && await shut(two, day(40)))
  assert.equal((await a.patch(`${B}/${b.id}/status`).send({ status: 'cancelled' })).status, 200); assert.ok(!(await shut(one, day(40))) && !(await shut(two, day(40))))
  // both sell the same night before either knows: a real double booking, never taken for one booking
  ics.mmt1 = own([['p', day(60), day(61), W]]); ics.mmt2 = own([['q', day(60), day(61), W]]); await Promise.all([pull(one), pull(two)])
  assert.equal((await live()).length, 2); assert.equal((await overview()).conflicts.filter(c => c.propertyId === f).length, 1)
  // one of the two is cancelled: the night stays closed for the other booking
  ics.mmt2 = cal([]); await pull(two); await pull(two); assert.equal((await live()).length, 1); assert.ok((await site(f)).bookedDates.includes(day(60))); assert.ok(await shut(two, day(60))); assert.equal(await shut(one, day(60)), false)

  // renamed; then only the first one is removed: the second goes on
  const acc = (await L(two)).account; assert.equal((await L(one)).account, ''); assert.ok(acc)
  assert.equal((await a.post(`${C}/platforms/account/name`).send({ propertyId: f, channel: 'makemytrip', account: '', name: 'Second' })).status, 409)
  assert.equal((await a.post(`${C}/platforms/account/name`).send({ propertyId: f, channel: 'makemytrip', account: '', name: 'First' })).status, 200); assert.equal((await L(one)).accountName, 'First')
  assert.equal((await a.post(`${C}/platforms/account/remove`).send({ propertyId: f, channel: 'makemytrip', account: '' })).status, 200)
  assert.equal(await L(one), undefined); assert.ok(await L(two)); assert.equal((await live()).length, 1, 'its booking stays'); assert.ok(await shut(two, day(60)))
  const three = (await add({ newAccount: true, accountName: 'Third', importUrl: url('mmt3') })).body.data.id; assert.notEqual((await L(three)).account, ''); await pull(three); await pull(three); assert.equal((await live()).length, 1, 'a new account does not cancel bookings of the old one')
  assert.equal((await a.post(`${C}/platforms/remove`).send({ propertyId: f, channel: 'makemytrip' })).status, 200); assert.equal((await overview()).links.filter(l => l.propertyId === f && l.channel === 'makemytrip').length, 0)
})

test('an existing database gets the new rule: the connection stays, a second account can be added', async () => {
  const db = await import('../src/config/db.js'), f = (await a.post('/api/v1/admin/properties').send({ title: 'Old Database Farm' })).body.data.id
  const id = (await a.post(`${C}/links`).send({ provider: 'ical', channel: 'agoda', propertyId: f })).body.data.id, link = async () => (await overview()).links.find(l => l.id === id), before = await link()
  await sql('DROP INDEX channel_links_account_idx'); await sql('DELETE FROM channel_links WHERE account <> $1', ['']); await sql('ALTER TABLE channel_links DROP COLUMN account, DROP COLUMN "accountName"')
  await sql('ALTER TABLE channel_links ADD CONSTRAINT "channel_links_propertyId_room_channel_key" UNIQUE ("propertyId", room, channel)') // as on the live website today
  await db.connectDB(process.env.DATABASE_URL); await db.connectDB(process.env.DATABASE_URL)
  assert.deepEqual(await link(), before); assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'agoda', propertyId: f, newAccount: true, accountName: 'Two' })).status, 201)
})

test('Airbnb: dates closed there by hand close the others; its own settings and quick looks do not mislead', async () => {
  const { f, pull, shut, here } = await fiveWay('Hand Farm'), no = (x, y) => [`n${x}`, day(x), day(y), 'Airbnb (Not available)'], res = ['r1', day(20), day(22), 'Reserved']
  // advance notice from today, two nights of preparation around a reservation, a short gap, and a calendar open for 100 days only
  ics.airbnb = cal([no(0, 2), res, no(18, 20), no(22, 24), ['r2', day(27), day(28), 'Reserved'], no(24, 27), no(100, 300)]); await pull('airbnb')
  const got = async () => (await online(f)).filter(b => b.status === 'confirmed').map(b => [b.checkIn, b.checkOut, b.guestName]).sort()
  assert.deepEqual((await got()).map(x => x.slice(0, 2)), [[day(20), day(22)], [day(27), day(28)]])
  const hand = no(40, 43); ics.airbnb = cal([res, no(22, 24), hand, no(100, 300)]); await pull('airbnb', { quick: true })
  assert.deepEqual((await got()).at(-1), [day(40), day(43), 'Airbnb (dates closed there)']); assert.ok(await here(day(41))); assert.ok(await shut('booking', day(40))); assert.equal((await got()).length, 3, 'a quick look never cancels')
  for (let i = 0; i < 4; i++) await pull('airbnb', { quick: true }); assert.equal((await got()).length, 3)
  await pull('airbnb'); await pull('airbnb'); assert.deepEqual((await got()).map(x => x[0]), [day(20), day(40)], 'r2 cancelled after two full looks')
  ics.airbnb = cal([res]); await pull('airbnb'); await pull('airbnb'); assert.ok(!(await here(day(41))), 'opened there, open everywhere'); assert.ok(await here(day(20)))
  // moved by the guest
  ics.airbnb = cal([['r1', day(21), day(24), 'Reserved']]); await pull('airbnb', { quick: true }); assert.ok(!(await here(day(20)))); assert.ok(await shut('makemytrip', day(21)))
})

test('rooms per night: five rooms are counted, one Airbnb listing is one of them; testing a connection stores nothing', async () => {
  const h = (await a.post('/api/v1/admin/properties').send({ title: 'Count Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'Deluxe', count: 2 }, { name: 'New', count: null }] })).body.data.id, inv = async () => (await a.get(`${C}/inventory/${h}?from=${day(10)}&days=3`)).body.data
  for (const k of ['booking', 'agoda']) { const r = await a.post(`${C}/links`).send({ provider: 'ical', channel: k, propertyId: h, room: 'Deluxe' }); assert.equal(r.status, 400); assert.match(r.body.error, /only for room types with one room/) }
  ics.airbnb = cal([['q', day(10), day(11), 'Reserved']]); const r = await a.post(`${C}/links`).send({ provider: 'ical', channel: 'airbnb', propertyId: h, room: 'Deluxe', importUrl: `http://127.0.0.1:${port}/ics/airbnb` }); assert.equal(r.status, 201)
  const id = r.body.data.id, t = await a.post(`${C}/links/${id}/test`); assert.equal(t.status, 200); assert.equal(t.body.data.nights, 1); assert.equal((await online(h)).length, 0)
  await S.pullCalendar({ linkId: id }); let x = await inv(); assert.deepEqual(x.rooms[0].days[0], { day: day(10), booked: 1, blocked: 0, free: 1, sources: { Airbnb: 1 } }); assert.equal(x.rooms[0].days[1].free, 2); assert.equal(x.rooms[1].total, null)
  const out = async () => (await request(app).get(new URL((await overview()).links.find(l => l.id === id).exportUrl).pathname)).text.includes('DTSTART'); assert.equal(await out(), false, 'one room is still free')
  for (let i = 0; i < 2; i++) assert.equal((await a.post(P).send({ propertyId: h, room: 'Deluxe', rooms: 1, platform: 'MakeMyTrip', guestName: `G${i}`, checkIn: day(11), checkOut: day(12), amount: 1 })).status, 201)
  assert.equal(await out(), true, 'sold out: closed on Airbnb'); x = await inv(); assert.deepEqual(x.rooms[0].days[1], { day: day(11), booked: 2, blocked: 0, free: 0, sources: { MakeMyTrip: 2 } })
  ics.status = 503; assert.equal((await a.post(`${C}/links/${id}/test`)).status, 422); ics.status = 200
  assert.equal((await a.get(`${C}/inventory/nope`)).status, 404); assert.equal((await request(app).get(`${C}/inventory/${h}`)).status, 401); assert.ok((await overview()).links.find(l => l.id === id).triedAt)
})

test('platforms are taken off and put back per property; both links can be seen and changed by the admin only', async () => {
  const { f, ids, pull } = await fiveWay('List Farm'), url = `http://127.0.0.1:${port}/ics/booking`, L = async k => (await overview()).links.find(l => l.id === ids[k])
  assert.equal((await a.get(`${C}/links/${ids.booking}/import`)).body.data.url, url); assert.equal(JSON.stringify(await overview()).includes('/ics/'), false)
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'Look Only', username: 'looker', email: 'l@test.com', password: 'Viewer12345', role: 'viewer' })).status, 201)
  const v = request.agent(app); assert.equal((await v.post('/api/admin/login').send({ username: 'looker', password: 'Viewer12345' })).status, 200)
  assert.equal((await v.get(`${C}/links/${ids.booking}/import`)).status, 403); assert.equal((await v.post(`${C}/platforms/remove`).send({ propertyId: f, channel: 'agoda' })).status, 403); assert.equal((await request(app).get(`${C}/links/${ids.booking}/import`)).status, 401)
  // our link: a new one, the old one is dead
  const old = new URL((await L('booking')).exportUrl).pathname; assert.equal((await request(app).get(old)).status, 200); assert.equal((await a.post(`${C}/links/${ids.booking}/new-link`)).status, 200)
  assert.equal((await request(app).get(old)).status, 404); const now = await L('booking'); assert.equal(now.sentAt, null); assert.equal((await request(app).get(new URL(now.exportUrl).pathname)).status, 200)
  // their link: taken away, bookings stay; a wrong one is not saved
  ics.booking = cal([['s', day(9), day(10), 'CLOSED - Not available']]); await pull('booking'); assert.equal((await online(f)).length, 1)
  assert.equal((await a.patch(`${C}/links/${ids.booking}`).send({ importUrl: 'https://evil.com/x.ics' })).status, 400); assert.equal((await L('booking')).hasImport, true)
  assert.equal((await a.patch(`${C}/links/${ids.booking}`).send({ importUrl: '' })).status, 200); assert.equal((await L('booking')).hasImport, false); assert.equal((await a.get(`${C}/links/${ids.booking}/import`)).body.data.url, ''); assert.deepEqual(await pull('booking'), { nothing: true }); assert.equal((await online(f)).length, 1)
  // off the list with its connection, only here; adding it by name or connecting it brings it back
  const hidden = async () => (await overview()).hidden.filter(x => x.propertyId === f).map(x => x.channel)
  assert.equal((await a.post(`${C}/platforms/remove`).send({ propertyId: f, channel: 'booking' })).status, 200); assert.deepEqual(await hidden(), ['booking']); assert.equal(await L('booking'), undefined); assert.equal((await online(f)).length, 1); assert.ok(await L('agoda'))
  assert.equal((await a.post(`${C}/sites`).send({ name: 'booking.com' })).status, 409); assert.equal((await a.post(`${C}/sites`).send({ name: 'booking.com', propertyId: f })).status, 201); assert.deepEqual(await hidden(), [])
  await a.post(`${C}/platforms/remove`).send({ propertyId: f, channel: 'booking' }); assert.equal((await a.post(`${C}/platforms/add`).send({ propertyId: f, channel: 'booking' })).status, 200); assert.deepEqual(await hidden(), [])
  await a.post(`${C}/platforms/remove`).send({ propertyId: f, channel: 'booking' }); assert.equal((await a.post(`${C}/links`).send({ provider: 'ical', channel: 'booking', propertyId: f })).status, 201); assert.deepEqual(await hidden(), [])
  for (const b of [{ propertyId: f, channel: 'own:Nope' }, { propertyId: 'zzz', channel: 'booking' }]) assert.equal((await a.post(`${C}/platforms/remove`).send(b)).status, 400)
})

test('a platform of my own can have a logo: only a small PNG', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', logo = async n => (await overview()).channels.find(c => c.name === n)?.logo
  for (const bad of ['https://evil.com/x.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,PHN2Zz4=', 'x', png + 'A'.repeat(100_000)]) assert.equal((await a.post(`${C}/sites`).send({ name: 'Logo Site', logo: bad })).status, 400)
  assert.equal((await a.post(`${C}/sites`).send({ name: 'Logo Site', logo: png })).status, 201); assert.equal(await logo('Logo Site'), png); assert.equal(await logo('Airbnb'), '')
  assert.equal((await a.put(`${C}/sites/Logo%20Site/logo`).send({ logo: 'x' })).status, 400); assert.equal((await a.put(`${C}/sites/Logo%20Site/logo`).send({ logo: '' })).status, 200); assert.equal(await logo('Logo Site'), ''); assert.equal((await a.put(`${C}/sites/Nope/logo`).send({ logo: png })).status, 404); assert.equal((await request(app).put(`${C}/sites/Logo%20Site/logo`).send({ logo: png })).status, 401)
  await a.delete(`${C}/sites/Logo%20Site`)
})

test('dates that came from a calendar: guest, email, number and amount are filled in later and stay', async () => {
  const { f, pull } = await fiveWay('Later Farm'); ics.makemytrip = cal([['d', day(14), day(16), 'Blocked']]); await pull('makemytrip')
  const [b] = await online(f), row = async () => (await a.get('/api/v1/admin/platform-bookings/of/' + f)).body.data.find(x => x.id === b.id), put = o => a.put(`/api/v1/admin/platform-bookings/${b.id}`).send({ propertyId: f, platform: 'MakeMyTrip', guestName: b.guestName, checkIn: day(14), checkOut: day(16), amount: 0, ...o })
  assert.match(b.guestName, /^MakeMyTrip \(dates /); assert.ok((await site(f)).bookedDates.includes(day(14)))
  assert.equal((await put({ email: 'nope' })).status, 400); assert.equal((await put({ checkOut: day(17) })).status, 400)
  assert.equal((await put({ email: 'guest@example.test' })).status, 200) // one thing now, the rest later
  assert.equal((await put({ guestName: 'Asha Rao', email: 'guest@example.test', phone: '9876543210', reference: 'NH123', amount: 9000 })).status, 200)
  assert.equal((await put({ reference: 'OTHER' })).status, 400, 'a number that is there is not changed')
  await pull('makemytrip'); await pull('makemytrip'); const r = await row(); assert.deepEqual([r.guestName, r.ref, r.amount, r.details.email, r.details.phone, r.status], ['Asha Rao', 'NH123', 9000, 'guest@example.test', '9876543210', 'confirmed']); assert.equal((await online(f)).length, 1)
  ics.makemytrip = cal([]); await pull('makemytrip'); await pull('makemytrip'); assert.equal((await row()).status, 'cancelled'); assert.equal((await row()).guestName, 'Asha Rao')
})
