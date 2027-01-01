// Bookings: saving, PDF, email, the guests' ID link, and that nothing private leaks.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-booking-'))
let request, app, disconnectDB, sql, a, smtp, pid
const mails = []

before(async () => {
  // tiny mail server on this machine: the test never sends a real email
  smtp = net.createServer(s => {
    let data = false, buf = ''
    s.write('220 test\r\n')
    s.on('error', () => {})
    s.on('data', d => {
      buf += d
      if (data) { if (buf.includes('\r\n.\r\n')) { mails.push(buf); buf = ''; data = false; s.write('250 ok\r\n') } return }
      while (buf.includes('\r\n') && !data) {
        const line = buf.slice(0, buf.indexOf('\r\n')); buf = buf.slice(line.length + 2)
        if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n') } else if (/^QUIT/i.test(line)) s.end('221 bye\r\n'); else s.write('250 ok\r\n')
      }
    })
  })
  await new Promise(r => smtp.listen(0, '127.0.0.1', r))
  Object.assign(process.env, {
    NODE_ENV: 'test', API_LIMIT: '5000', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'b'.repeat(48), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), MAIL_FROM: 'stay@site.test',
  })
  ;({ default: request } = await import('supertest'))
  const db = await import('../src/config/db.js'); sql = db.query; disconnectDB = db.disconnectDB
  const { createApp } = await import('../src/app.js')
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
  const p = await a.post('/api/v1/admin/properties').send({ title: 'Hero Farm', location: 'Gurgaon', price: '₹1', caretakerPhone: '+91 90000 00009' })
  assert.equal(p.status, 201, JSON.stringify(p.body)); pid = p.body.data.id
})
after(async () => { await disconnectDB(); smtp.close(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const body = extra => ({
  propertyId: pid, bookingDate: '2030-01-01', guestName: 'राहुल Sharma', phone: '9876543210', email: 'guest@site.test', checkIn: '2030-01-10', checkInTime: '13:00', checkOut: '2030-01-11', checkOutTime: '11:00',
  visitors: 12, staying: 10, aadhaar: '1234 5678 9012', finalAmount: 20000, tokenAmount: 5000, extras: [{ name: 'Bonfire', price: '₹1,500' }], wifiName: 'Hero', wifiPassword: 'pool123',
  caretakerName: 'Ramesh', caretakerPhone: '90000 00009', rules: ['No glass near the pool', ''], notes: 'कृपया समय पर आएं', ...extra,
})
const photo = () => sharp({ create: { width: 2400, height: 1500, channels: 3, background: '#88aacc' } }).withExif({ IFD0: { Make: 'GPSPHONE' } }).jpeg().toBuffer()
const tokenOf = link => link.split('/').pop()
const isPdf = r => { assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'application/pdf'); assert.equal(r.body.subarray(0, 5).toString(), '%PDF-') }

test('create: saved, balance worked out, Aadhaar encrypted; the email goes only when sent, first address To and the others CC', async () => {
  const r = await a.post('/api/v1/admin/bookings').send(body())
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const { booking: b } = r.body.data
  assert.ok(!('email' in r.body.data)); assert.equal(mails.length, 0, 'nothing is sent by itself'); assert.equal(b.balance, 15000); assert.equal(b.aadhaar, '123456789012'); assert.equal(b.ref, 'FM001-JAN-001'); assert.ok(!b.emailedAt)
  const send = async () => (await a.post(`/api/v1/admin/bookings/${b.id}/email`)).body.data; assert.deepEqual(await send(), { sent: true, to: 'guest@site.test', cc: [], refused: [] }); assert.ok(!/^Cc:/m.test(mails[0]))
  assert.equal(b.propertyCode, 'FM001'); assert.deepEqual(b.rules, ['No glass near the pool'])
  assert.match(b.links.ids, /^http:\/\/site\.test\/guest-id\/[\w-]{32}$/); assert.notEqual(tokenOf(b.links.ids), tokenOf(b.links.pdf))
  assert.ok(!('pdfToken' in b) && !('idToken' in b))
  assert.equal(mails.length, 1); assert.match(mails[0], /application\/pdf/); assert.ok(!mails[0].includes('123456789012')); assert.match(mails[0], /text\/html/); assert.match(mails[0], /Content-Id: <logo>/i)
  assert.match(b.messages.subject, /^Booking Confirmed – .* \| 10–11 Jan 2030 \| FM001-JAN-001$/); assert.ok(b.messages.whatsapp.includes(b.links.ids) && b.messages.emailText.includes(b.links.pdf))
  for (const k of ['whatsapp', 'email']) { const p = await a.get(`/api/v1/admin/bookings/${b.id}/message/${k}`); assert.equal(p.status, 200); assert.match(p.headers['content-type'], /text\/html/); assert.match(p.text, /राहुल Sharma/); assert.ok(p.text.includes(b.links.ids)); assert.equal((await request(app).get(`/api/v1/admin/bookings/${b.id}/message/${k}`)).status, 401) }
  assert.equal((await a.get(`/api/v1/admin/bookings/${b.id}/message/sms`)).status, 400)
  const row = (await sql('SELECT * FROM bookings')).rows[0]
  assert.ok(!row.aadhaar.toString('latin1').includes('123456789012')); assert.ok(!JSON.stringify(row.details).includes('123456789012'))
  isPdf(await a.get(`/api/v1/admin/bookings/${b.id}/pdf`).buffer(true).parse((res, cb) => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))) }))
  const list = await a.get('/api/v1/admin/bookings?search=fm001-jan-001')
  assert.equal(list.body.data.length, 1); assert.ok(!('aadhaar' in list.body.data[0]))
  assert.equal((await a.get('/api/v1/admin/bookings?search=nobody')).body.data.length, 0)
  // more people: blanks, repeats and the first one again are left out; an edit without the fields keeps them
  const put = async x => a.put(`/api/v1/admin/bookings/${b.id}`).send(body(x)), more = r => [r.body.data.moreEmails, r.body.data.morePhones]
  const want = [['two@site.test', 'three@site.test'], ['98111 11111']]
  assert.deepEqual(more(await put({ moreEmails: ['Two@site.test', '', 'three@site.test', 'two@site.test', 'GUEST@site.test'], morePhones: ['98111 11111', '+91 98765 43210', ' '] })), want); assert.deepEqual(more(await put({})), want)
  assert.deepEqual(await send(), { sent: true, to: 'guest@site.test', cc: want[0], refused: [] }); assert.match(mails[1], /^To: guest@site\.test\r$/m); assert.match(mails[1], /^Cc: two@site\.test, three@site\.test\r$/m)
  assert.match((await a.get(`/api/v1/admin/bookings/${b.id}/message/email`)).text, /<dt>Cc<\/dt><dd>two@site\.test, three@site\.test/); assert.equal((await a.get('/api/v1/admin/bookings?search=three@site')).body.data.length, 1)
  for (const bad of [{ moreEmails: ['nope'] }, { morePhones: ['123'] }, { moreEmails: Array.from({ length: 31 }, (_, i) => `a${i}@b.co`) }]) assert.equal((await put(bad)).status, 400)
  assert.deepEqual(more(await put({ moreEmails: [], morePhones: [] })), [[], []])
})

test('bad details are refused; edit works', async () => {
  for (const [bad, msg] of [[{ aadhaar: '123' }, /12 digits/], [{ tokenAmount: 30000 }, /Token/], [{ checkOut: '2030-01-09' }, /Check-out/], [{ phone: '12' }, /mobile/], [{ propertyId: '999' }, /does not exist/], [{ guestName: '' }, /guest name/]]) {
    const r = await a.post('/api/v1/admin/bookings').send(body(bad)); assert.equal(r.status, 400); assert.match(r.body.error, msg)
  }
  const id = (await a.get('/api/v1/admin/bookings')).body.data[0].id
  const r = await a.put(`/api/v1/admin/bookings/${id}`).send(body({ tokenAmount: 20000 }))
  assert.equal(r.status, 200); assert.equal(r.body.data.balance, 0)
})

test('ID link: guests upload, only the admin sees the photos', async () => {
  const b = (await a.get('/api/v1/admin/bookings')).body.data[0], t = tokenOf(b.links.ids), url = `/api/v1/bookings/ids/${t}`
  const page = await request(app).get(url)
  assert.deepEqual(page.body.data, { property: 'Hero Farm', checkIn: '2030-01-10', checkOut: '2030-01-11', expected: 12, received: 0 })
  assert.match(page.headers['x-robots-tag'], /noindex/)
  const post = async (f, front) => { const r = request(app).post(url).field({ name: 'Asha', phone: '98765 43210', idType: 'Aadhaar', consent: 'yes', ...f }); if (front) r.attach('front', front, { filename: 'id.jpg', contentType: 'image/jpeg' }); return r }
  assert.equal((await post({}, await photo())).status, 201)
  assert.match((await post({})).body.error, /front/)
  for (const [bad, msg] of [[{ phone: '' }, /mobile number/], [{ phone: '12345' }, /valid mobile/], [{ email: 'asha@' }, /valid email, or leave/]]) { const r = await post(bad, await photo()); assert.equal(r.status, 400); assert.match(r.body.error, msg) }
  assert.match((await post({ consent: 'no' }, await photo())).body.error, /consent/)
  assert.match((await post({}, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).body.error, /could not be read/)
  assert.equal((await request(app).get(url)).body.data.received, 1)

  const d = (await a.get(`/api/v1/admin/bookings/${b.id}`)).body.data
  assert.equal(d.guestIds.length, 1); assert.deepEqual([d.guestIds[0].name, d.guestIds[0].phone, d.guestIds[0].email], ['Asha', '98765 43210', '']); assert.equal(d.guestIds[0].hasBack, false)
  const img = `/api/v1/admin/bookings/${b.id}/ids/${d.guestIds[0].id}/front`
  const got = await a.get(img); assert.equal(got.status, 200)
  const meta = await sharp(got.body).metadata(); assert.equal(meta.width, 1800); assert.equal(meta.exif, undefined)
  const raw = (await sql('SELECT front FROM booking_guest_ids')).rows[0].front
  assert.notEqual(raw.subarray(0, 2).toString('hex'), 'ffd8'); assert.equal(fs.readdirSync(uploadDir).length, 0)

  for (const u of [img, `/api/v1/admin/bookings`, `/api/v1/admin/bookings/${b.id}`, `/api/v1/admin/bookings/${b.id}/pdf`]) assert.equal((await request(app).get(u)).status, 401, u)
  // the group link must not open the booking PDF, and the other way round
  assert.equal((await request(app).get(`/api/v1/bookings/pdf/${t}`)).status, 404)
  assert.equal((await request(app).get(`/api/v1/bookings/ids/${tokenOf(b.links.pdf)}`)).status, 404)
  assert.equal((await request(app).get(`/api/v1/bookings/pdf/${tokenOf(b.links.pdf)}`)).status, 200)
  assert.ok(!('caretakerPhone' in (await request(app).get(`/api/v1/properties/${pid}`)).body.data))

  // cancelled or long over: the link is dead
  await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ status: 'cancelled' }))
  assert.equal((await request(app).get(url)).status, 404); assert.equal((await post({}, await photo())).status, 404)
  await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ bookingDate: '2019-12-30', checkIn: '2020-01-01', checkOut: '2020-01-02' }))
  assert.equal((await request(app).get(url)).status, 404); assert.equal((await request(app).get(`/api/v1/bookings/pdf/${tokenOf(b.links.pdf)}`)).status, 404)

  assert.equal((await a.delete(`/api/v1/admin/bookings/${b.id}`)).status, 204)
  assert.equal(Number((await sql('SELECT count(*) FROM booking_guest_ids')).rows[0].count), 0, 'photos are deleted with the booking')
})

test('confirmed bookings block their nights for visitors; cancel, move and delete free them; dates blocked by hand stay', async () => {
  const seen = async () => {
    const [one, list, content] = await Promise.all([request(app).get(`/api/v1/properties/${pid}`), request(app).get('/api/v1/properties'), request(app).get('/api/content')])
    const d = one.body.data.bookedDates
    assert.deepEqual(list.body.data.find(p => p.id === pid).bookedDates, d); assert.deepEqual(content.body.properties.find(p => p.id === pid).bookedDates, d)
    return d
  }
  await a.patch(`/api/v1/admin/properties/${pid}/availability`).send({ block: ['2030-03-05'] })
  const dates = { checkIn: '2030-03-05', checkOut: '2030-03-08', allowOverlap: true }
  const id = (await a.post('/api/v1/admin/bookings').send(body(dates))).body.data.booking.id, put = x => a.put(`/api/v1/admin/bookings/${id}`).send(body({ ...dates, ...x }))
  assert.deepEqual(await seen(), ['2030-03-05', '2030-03-06', '2030-03-07'], 'check-out day stays free')

  // the admin's own list has only the date blocked by hand, so a full save never turns booking dates into permanent ones
  const c = (await a.get('/api/content')).body
  assert.deepEqual(c.properties.find(p => p.id === pid).bookedDates, ['2030-03-05'])
  assert.equal((await a.put('/api/content').send(c)).status, 200)
  assert.equal((await a.get('/api/v1/admin/bookings/dates')).body.data[0].guestName, 'राहुल Sharma'); assert.equal((await request(app).get('/api/v1/admin/bookings/dates')).status, 401)

  await put({ status: 'cancelled' }); assert.deepEqual(await seen(), ['2030-03-05'])
  assert.match((await put({ checkIn: '2030-04-01', checkOut: '2030-04-01', checkOutTime: '20:00' })).body.error, /same date/); await put({ checkIn: '2030-04-01', checkOut: '2030-04-02' }); assert.deepEqual(await seen(), ['2030-03-05', '2030-04-01'])
  assert.match((await put({ checkOut: '2039-01-01' })).body.error, /365/)
  await a.delete(`/api/v1/admin/bookings/${id}`); assert.deepEqual(await seen(), ['2030-03-05'])

  const h = (await a.post('/api/v1/admin/properties').send({ title: 'City Hotel', propertyType: 'tag:hotel' })).body.data
  await a.post('/api/v1/admin/bookings').send(body({ ...dates, propertyId: h.id }))
  assert.deepEqual((await request(app).get(`/api/v1/properties/${h.id}`)).body.data.bookedDates, [], 'one booking does not close a whole hotel')
})

test('ID photos are deleted 30 days after check-out; the booking, names and newer photos stay', async () => {
  const { bookingService } = await import('../src/modules/bookings/booking.service.js')
  const day = n => new Date(Date.now() + 5.5 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10) // n days ago in India
  const make = async (ago, edited = '2 days') => {
    const b = (await a.post('/api/v1/admin/bookings').send(body({ allowOverlap: true }))).body.data.booking
    const r = await request(app).post(`/api/v1/bookings/ids/${tokenOf(b.links.ids)}`).field({ name: 'Asha', phone: '98765 43210', idType: 'Aadhaar', consent: 'yes' }).attach('front', await photo(), 'a.jpg').attach('back', await photo(), 'b.jpg')
    assert.equal(r.status, 201)
    await sql(`UPDATE bookings SET "checkIn" = $2, "checkOut" = $2, "updatedAt" = now() - $3::interval WHERE id = $1`, [b.id, day(ago), edited])
    return b.id
  }
  const [old, edge, recent, future, justEdited] = [await make(200), await make(30), await make(29), await make(-20), await make(200, '1 hour')]
  const see = async id => (await a.get(`/api/v1/admin/bookings/${id}`)).body.data
  assert.equal((await see(recent)).photosDeleteOn, day(-1))
  assert.equal(await bookingService.purgeOldPhotos(), 2)
  assert.equal(await bookingService.purgeOldPhotos(), 0, 'nothing left to do the second time')
  for (const id of [old, edge]) {
    const d = await see(id), g = d.guestIds[0]
    assert.equal(d.guestName, 'राहुल Sharma'); assert.equal(d.idCount, 1)
    assert.deepEqual([g.name, g.idType, g.hasPhotos, g.hasBack], ['Asha', 'Aadhaar', false, false])
    for (const side of ['front', 'back']) assert.equal((await a.get(`/api/v1/admin/bookings/${id}/ids/${g.id}/${side}`)).status, 404)
  }
  for (const id of [recent, future, justEdited]) {
    const g = (await see(id)).guestIds[0]
    assert.ok(g.hasPhotos && g.hasBack); assert.equal((await a.get(`/api/v1/admin/bookings/${id}/ids/${g.id}/front`)).status, 200)
  }
})

test('every field is needed (additional information is not); wrong numbers and dates are refused', async () => {
  const no = async (x, re) => { const r = await a.post('/api/v1/admin/bookings').send(body({ allowOverlap: true, ...x })); assert.equal(r.status, 400, JSON.stringify(x)); if (re) assert.match(r.body.error, re) }
  for (const k of ['bookingDate', 'guestName', 'phone', 'email', 'checkIn', 'checkInTime', 'checkOut', 'checkOutTime', 'visitors', 'staying', 'aadhaar', 'finalAmount', 'tokenAmount', 'wifiName', 'wifiPassword', 'caretakerName', 'caretakerPhone']) { await no({ [k]: '' }); await no({ [k]: '   ' }); await no({ [k]: undefined }) }
  await no({ visitors: 5, staying: 6 }, /staying cannot be more than people coming/)
  await no({ visitors: 0, staying: 0 }, /at least 1/); await no({ visitors: 201 }, /at most 200/); await no({ visitors: 2.5, staying: 1 }, /whole/); await no({ staying: -1 }); await no({ finalAmount: 0, tokenAmount: 0 }, /Final/)
  await no({ extras: [{ name: 'Bonfire', price: '' }] }, /charge/); await no({ extras: [{ name: ' ', price: '1' }] }, /name of every/); await no({ rules: ['  '] }, /at least one rule/)
  await no({ bookingDate: '2030-01-12' }, /booking date/); await no({ caretakerPhone: 'call' }, /caretaker number/)
  for (const x of [{ visitors: 5, staying: 5 }, { visitors: 5, staying: 0 }, { notes: '' }, { extras: [] }, { tokenAmount: 0 }, { tokenAmount: 20000 }]) {
    const r = await a.post('/api/v1/admin/bookings').send(body({ allowOverlap: true, ...x })); assert.equal(r.status, 201, JSON.stringify(r.body)); await a.delete(`/api/v1/admin/bookings/${r.body.data.booking.id}`)
  }
})

test('taken dates need a confirmation; the admin can open a booked date on the website and close it again', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Open Farm' })).body.data.id
  const seen = async () => (await request(app).get(`/api/v1/properties/${p}`)).body.data.bookedDates
  const make = x => a.post('/api/v1/admin/bookings').send(body({ propertyId: p, checkIn: '2030-05-01', checkOut: '2030-05-04', ...x }))
  const open = (dates, o) => a.post('/api/v1/admin/bookings/open-dates').send({ propertyId: p, dates, open: o })
  const r = await make(), id = r.body.data.booking.id; assert.equal(r.status, 201)
  const again = await make({ checkIn: '2030-05-03', checkOut: '2030-05-05' }); assert.equal(again.status, 409); assert.match(again.body.error, /already booked: FM\d+-MAY-001, राहुल Sharma, 01\/05\/2030 to 04\/05\/2030/)
  const next = await make({ checkIn: '2030-05-04', checkOut: '2030-05-05' }); assert.equal(next.status, 201, 'same-day turnover'); await a.delete(`/api/v1/admin/bookings/${next.body.data.booking.id}`)
  await a.patch(`/api/v1/admin/properties/${p}/availability`).send({ block: ['2030-06-01'] })
  assert.match((await make({ checkIn: '2030-06-01', checkOut: '2030-06-02' })).body.error, /blocked in the property's calendar/)
  await a.patch(`/api/v1/admin/properties/${p}/availability`).send({ unblock: ['2030-06-01'] })

  assert.equal((await request(app).post('/api/v1/admin/bookings/open-dates').send({ propertyId: p, dates: ['2030-05-02'], open: true })).status, 401)
  assert.equal((await open(['2030-05-02', '2030-07-01'], true)).status, 200); assert.deepEqual(await seen(), ['2030-05-01', '2030-05-03'])
  assert.equal((await make({ checkIn: '2030-05-02', checkOut: '2030-05-03' })).status, 409, 'an opened night is still booked for the admin')
  // a second booking on the opened night takes it again
  const two = (await make({ checkIn: '2030-05-02', checkOut: '2030-05-03', allowOverlap: true })).body.data.booking.id
  assert.deepEqual(await seen(), ['2030-05-01', '2030-05-02', '2030-05-03']); await a.delete(`/api/v1/admin/bookings/${two}`)
  // editing the name keeps it open and asks nothing; closing works; cancel + confirm starts closed
  const put = x => a.put(`/api/v1/admin/bookings/${id}`).send(body({ propertyId: p, checkIn: '2030-05-01', checkOut: '2030-05-04', ...x }))
  assert.equal((await put({ guestName: 'New Name' })).status, 200); assert.deepEqual(await seen(), ['2030-05-01', '2030-05-03'])
  await open(['2030-05-02'], false); assert.equal((await seen()).length, 3)
  await open(['2030-05-02'], true)
  const status = x => a.patch(`/api/v1/admin/bookings/${id}/status`).send(x)
  await sql(`UPDATE bookings SET email = '', details = details || '{"wifiName": ""}' WHERE id = $1`, [id]) // booking from before every field was needed
  assert.equal((await status({ status: 'cancelled' })).status, 200); assert.deepEqual(await seen(), [])
  const other = (await make()).body.data.booking.id
  assert.equal((await status({ status: 'confirmed' })).status, 409); await a.delete(`/api/v1/admin/bookings/${other}`)
  assert.equal((await status({ status: 'confirmed' })).status, 200); assert.equal((await seen()).length, 3)
})

test('farms start with the usual paid extras; a list emptied by the admin stays empty', async () => {
  const { fillFarmExtras, FARM_EXTRAS } = await import('../src/utils/strictRules.js')
  const make = async x => (await a.post('/api/v1/admin/properties').send(x)).body.data
  const extras = async id => (await a.get('/api/v1/admin/properties')).body.data.find(p => p.id === id).paidExtras
  const farm = await make({ title: 'Extra Farm' }), bnb = await make({ title: 'Extra Flat', propertyType: 'Hotel' }), own = await make({ title: 'Own Farm', paidExtras: [{ name: 'Tent', price: '₹900' }] })
  assert.deepEqual(farm.paidExtras, FARM_EXTRAS); assert.deepEqual(bnb.paidExtras, []); assert.equal(own.paidExtras.length, 1)
  await sql(`UPDATE properties SET "paidExtras" = '[]' WHERE "publicId" = $1`, [farm.id]) // a farm from before
  await fillFarmExtras(); assert.deepEqual(await extras(farm.id), FARM_EXTRAS); assert.deepEqual(await extras(bnb.id), []); assert.equal((await extras(own.id))[0].name, 'Tent')
  await sql(`UPDATE properties SET "paidExtras" = '[]' WHERE "publicId" = $1`, [farm.id]) // removed by the admin
  await fillFarmExtras(); assert.deepEqual(await extras(farm.id), [])
  assert.ok(!('paidExtras' in (await request(app).get(`/api/v1/properties/${farm.id}`)).body.data))
})

test('Wi-Fi and caretaker: the last change, in a booking or in the property, is used next time', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Wifi Farm', wifiName: 'Old', wifiPassword: 'old12345' })).body.data.id
  const now = async () => { const x = (await a.get('/api/v1/admin/properties')).body.data.find(q => q.id === p); return [x.wifiName, x.wifiPassword, x.caretakerName, x.caretakerPhone] }
  const version = async () => (await a.get('/api/content')).body.version
  const b1 = x => body({ propertyId: p, allowOverlap: true, wifiName: 'New', wifiPassword: 'new12345', caretakerName: 'Ramesh', caretakerPhone: '90000 00009', ...x })
  const v0 = await version()
  const r = (await a.post('/api/v1/admin/bookings').send(b1())).body.data, id = r.booking.id
  assert.deepEqual(await now(), ['New', 'new12345', 'Ramesh', '90000 00009'])
  assert.equal(r.propertyUpdate.from, v0); assert.equal(r.propertyUpdate.version, await version())
  assert.equal((await a.post('/api/v1/admin/bookings').send(b1())).body.data.propertyUpdate, null, 'same details: nothing to save')
  // changed in the property afterwards: editing something else in the old booking must not bring the old Wi-Fi back
  await a.patch(`/api/v1/admin/properties/${p}`).send({ wifiPassword: 'latest123' })
  const put = x => a.put(`/api/v1/admin/bookings/${id}`).send(b1(x))
  assert.equal((await put({ guestName: 'Someone' })).body.data.propertyUpdate, null); assert.equal((await now())[1], 'latest123')
  await put({ caretakerPhone: '91111 11111' }); assert.deepEqual(await now(), ['New', 'latest123', 'Ramesh', '91111 11111'])
  // an older booking keeps what its guest was sent; visitors see none of it
  assert.equal((await a.get(`/api/v1/admin/bookings/${id}`)).body.data.wifiPassword, 'new12345')
  assert.ok(!/latest123|91111 11111/.test(JSON.stringify((await request(app).get('/api/content')).body)))
})

test('once: empty Wi-Fi / caretaker of a property are filled from its latest booking', async () => {
  const { bookingService } = await import('../src/modules/bookings/booking.service.js')
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Fill Farm' })).body.data.id
  await a.post('/api/v1/admin/bookings').send(body({ propertyId: p, wifiName: 'Net' }))
  const reset = () => sql(`UPDATE properties SET "wifiName" = '', "wifiPassword" = 'mine', "caretakerName" = '' WHERE "publicId" = $1`, [p])
  const now = async () => (await sql('SELECT "wifiName", "wifiPassword", "caretakerName" FROM properties WHERE "publicId" = $1', [p])).rows[0]
  await reset(); await bookingService.fillPropertiesOnce(); assert.deepEqual(await now(), { wifiName: 'Net', wifiPassword: 'mine', caretakerName: 'Ramesh' })
  await reset(); await bookingService.fillPropertiesOnce(); assert.equal((await now()).wifiName, '', 'only once: emptied later stays empty')
})

test('bookings from other sites block dates, warn about clashes both ways and count in the report', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Platform Farm' })).body.data.id, P = '/api/v1/admin/platform-bookings'
  const pb = x => ({ propertyId: p, platform: 'Airbnb', guestName: 'Ravi', checkIn: '2031-03-10', checkOut: '2031-03-12', amount: 15000, commission: '2000', ...x })
  const nights = async () => (await request(app).get('/api/content')).body.properties.find(x => x.id === p).bookedDates
  assert.equal((await request(app).post(P).send(pb())).status, 401); assert.equal((await request(app).get(`${P}/report?year=2031`)).status, 401)
  for (const bad of [{ guestName: '' }, { amount: '' }, { commission: 20000 }, { checkOut: '2031-03-10' }, { platform: '' }, { phone: '12' }, { extra: 1 }]) assert.equal((await a.post(P).send(pb(bad))).status, 400, JSON.stringify(bad))
  const r = await a.post(P).send(pb()), id = r.body.data.id
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.data.createdBy, 'Admin'); assert.deepEqual(await nights(), ['2031-03-10', '2031-03-11'])
  assert.ok(!/Ravi/.test(JSON.stringify((await request(app).get('/api/content')).body)), 'visitors never see the guest')
  // clashes, both ways
  const own = x => body({ propertyId: p, bookingDate: '2031-01-01', checkIn: '2031-03-11', checkOut: '2031-03-13', ...x })
  const c = await a.post('/api/v1/admin/bookings').send(own()); assert.equal(c.status, 409); assert.match(c.body.error, /Airbnb, Ravi/)
  assert.equal((await a.post('/api/v1/admin/bookings').send(own({ checkIn: '2031-03-12' }))).body.data.booking.createdBy, 'Admin')
  assert.equal((await a.post(P).send(pb({ checkIn: '2031-03-12', checkOut: '2031-03-14' }))).status, 409)
  // opening a night and moving the booking
  const opened = await a.post('/api/v1/admin/bookings/open-dates').send({ propertyId: p, dates: ['2031-03-10'], open: true })
  assert.deepEqual(opened.body.data.find(x => x.id === id).openDates, ['2031-03-10']); assert.ok(!(await nights()).includes('2031-03-10'))
  assert.deepEqual((await a.put(`${P}/${id}`).send(pb({ amount: 16000 }))).body.data.openDates, ['2031-03-10'], 'only the amount changed')
  assert.equal((await a.put(`${P}/${id}`).send(pb({ amount: 16000 }))).body.data.noShowKept ?? null, null, 'an edit is not a no-show')
  assert.deepEqual((await a.put(`${P}/${id}`).send(pb({ checkIn: '2031-03-09', amount: 16000 }))).body.data.openDates, [])
  // dates blocked by hand: warning, unless the booking replaces the block
  await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: ['2031-04-01'] })
  const apr = pb({ checkIn: '2031-04-01', checkOut: '2031-04-02' })
  assert.equal((await a.post(P).send(apr)).status, 409); const apr2 = await a.post(P).send({ ...apr, replacesBlock: true }); assert.equal(apr2.status, 201)
  const rows = (await a.get(`${P}/report?year=2031`)).body.data.filter(x => x.propertyId === p)
  assert.deepEqual(rows.map(x => [x.kind, x.source, x.checkIn, x.amount, x.commission]), [['platform', 'Airbnb', '2031-03-09', 16000, 2000], ['direct', 'Offline', '2031-03-12', 20000, 0], ['platform', 'Airbnb', '2031-04-01', 15000, 2000]])
  const cal = async m => (await a.get(`${P}/calendar?month=${m}`)).body.data.filter(x => x.propertyId === p).map(x => x.checkIn)
  assert.deepEqual([await cal('2031-03'), await cal('2031-04'), await cal('2031-02')], [['2031-03-09', '2031-03-12'], ['2031-04-01'], []])
  const over = (await a.post(P).send(pb({ checkIn: '2031-04-30', checkOut: '2031-05-02' }))).body.data.id
  assert.deepEqual([(await cal('2031-04')).length, await cal('2031-05'), await cal('2031-06')], [2, ['2031-04-30'], []], 'a stay over two months is in both'); await a.delete(`${P}/${over}`)
  assert.equal((await a.get(`${P}/calendar?month=2031-13`)).status, 400); assert.equal((await request(app).get(`${P}/calendar?month=2031-03`)).status, 401)
  assert.equal((await a.delete(`${P}/${id}`)).status, 204); assert.equal((await a.delete(`${P}/${id}`)).status, 404); assert.ok(!(await nights()).includes('2031-03-11'))
})

test('an offline booking takes over the dates blocked by hand for it', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Hold Farm', location: 'Gurgaon', price: '₹1' })).body.data.id
  await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: ['2032-04-01', '2032-04-02', '2032-04-05'] })
  const hand = async () => (await sql('SELECT "bookedDates" FROM properties WHERE "publicId" = $1', [p])).rows[0].bookedDates
  const b = body({ propertyId: p, checkIn: '2032-04-01', checkOut: '2032-04-03' })
  assert.equal((await a.post('/api/v1/admin/bookings').send(b)).status, 409, 'without replacesBlock: a warning')
  assert.equal((await hand()).length, 3)
  const r = await a.post('/api/v1/admin/bookings').send({ ...b, replacesBlock: true })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.deepEqual(r.body.data.propertyUpdate.unblocked, ['2032-04-01', '2032-04-02']); assert.ok(!('bookedDates' in r.body.data.propertyUpdate.fields))
  assert.deepEqual(await hand(), ['2032-04-05'], 'other blocked dates stay')
  assert.deepEqual((await a.get(`/api/v1/admin/platform-bookings/blocked-by/${p}`)).body.data.map(x => x.day), ['2032-04-05'])
  // another booking on these nights still gets the warning
  assert.equal((await a.post('/api/v1/admin/bookings').send({ ...b, replacesBlock: true })).status, 409)
})

test('who blocked a date by hand is noted; other edits do not change it', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Who Hotel', propertyType: 'tag:hotel', code: '', roomTypes: [{ name: 'Deluxe', price: 1, count: 1, guests: 2, bookedDates: ['2031-05-02'] }] })).body.data.id
  const who = async () => (await a.get(`/api/v1/admin/platform-bookings/blocked-by/${p}`)).body.data.map(x => [x.room, x.day, x.by])
  assert.deepEqual(await who(), [['Deluxe', '2031-05-02', 'Admin']])
  await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: ['2031-05-01'] })
  await sql(`UPDATE blocked_by SET by = 'Someone' WHERE "propertyId" = $1`, [p])
  await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: ['2031-05-01', '2031-05-03'] })
  assert.deepEqual(await who(), [['', '2031-05-01', 'Someone'], ['Deluxe', '2031-05-02', 'Someone'], ['', '2031-05-03', 'Admin']])
  await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: ['2031-05-03'] }); assert.equal((await who()).length, 2, 'opened dates are forgotten')
})

test('guest did not come: dates are free, only the kept money counts, and it can be undone', async () => {
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'No Show Farm' })).body.data.id
  const nights = async () => (await request(app).get('/api/content')).body.properties.find(x => x.id === p).bookedDates
  const mine = body({ propertyId: p, bookingDate: day(-5), checkIn: day(0), checkOut: day(2) })
  const own = (await a.post('/api/v1/admin/bookings').send(mine)).body.data.booking
  const other = (await a.post('/api/v1/admin/platform-bookings').send({ propertyId: p, platform: 'Airbnb', guestName: 'Late', checkIn: day(3), checkOut: day(4), amount: 9000, commission: 1000 })).body.data
  for (const [url, b, total] of [['/api/v1/admin/bookings', own, 20000], ['/api/v1/admin/platform-bookings', other, 9000]]) {
    const mark = x => a.patch(`${url}/${b.id}/no-show`).send(x)
    if (b === other) { assert.equal((await mark({ kept: 0 })).status, 400, 'not before the check-in day'); await sql('UPDATE platform_bookings SET "checkIn" = $2, "checkOut" = $3 WHERE id = $1', [b.id, day(-1), day(1)]) }
    for (const kept of [-1, 1.5, total + 1, 'x']) assert.equal((await mark({ kept })).status, 400, String(kept))
    assert.ok((await nights()).includes(day(0)))
    assert.equal((await mark({ kept: null })).status, 400, 'nothing to undo'); assert.equal((await mark({ kept: 5000 })).body.data.noShowKept, 5000); assert.ok(!(await nights()).includes(day(0)))
    assert.equal((await mark({ kept: 1 })).status, 400, 'a second admin does not change the amount unseen')
    // given to someone else meanwhile: undoing asks first
    await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: [day(0)] }); assert.equal((await mark({ kept: null })).status, 409)
    await a.patch(`/api/v1/admin/properties/${p}`).send({ bookedDates: [] })
    if (b === own) {
      assert.equal((await request(app).get(`/api/v1/bookings/ids/${own.links.ids.split('/').pop()}`)).status, 404, 'ID link closed')
      assert.equal((await a.put(`${url}/${b.id}`).send({ ...mine, guestName: 'Renamed' })).body.data.noShowKept, 5000, 'editing the name keeps it')
      const row = (await a.get(`/api/v1/admin/platform-bookings/report?year=${day(0).slice(0, 4)}`)).body.data.find(x => x.id === b.id); assert.deepEqual([row.amount, row.noShowKept, row.received], [20000, 5000, 5000])
    }
    assert.equal((await mark({ kept: null })).body.data.noShowKept ?? null, null); assert.ok((await nights()).includes(day(0)))
    await mark({ kept: 0 })
  }
  assert.equal((await a.patch(`/api/v1/admin/bookings/${own.id}/status`).send({ status: 'cancelled' })).body.data.noShowKept ?? null, null)
  assert.equal((await a.patch(`/api/v1/admin/bookings/${own.id}/no-show`).send({ kept: 0 })).status, 400, 'cancelled')
  await sql(`UPDATE platform_bookings SET status = 'cancelled', "noShowKept" = NULL WHERE id = $1`, [other.id]); assert.equal((await a.patch(`/api/v1/admin/platform-bookings/${other.id}/no-show`).send({ kept: 0 })).status, 400, 'cancelled on the platform')
  assert.equal((await request(app).patch(`/api/v1/admin/platform-bookings/${other.id}/no-show`).send({ kept: 0 })).status, 401)
})

test('later payments: added, limited to what is left, kept by an edit, in the PDF; extra amenities go to the property', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Pay Farm' })).body.data.id
  const b = x => body({ propertyId: p, allowOverlap: true, checkIn: '2033-01-10', checkOut: '2033-01-11', payments: [{ amount: 1000, date: '2024-01-02', mode: 'Cash' }], ...x })
  const { booking, propertyUpdate } = (await a.post('/api/v1/admin/bookings').send(b({ extras: [{ name: 'Bonfire', price: '₹600', time: '8 PM to 11 PM' }] }))).body.data, u = `/api/v1/admin/bookings/${booking.id}`
  assert.deepEqual([booking.paid, booking.balance, booking.payments[0].by], [6000, 14000, 'Admin']); assert.deepEqual(propertyUpdate.fields.paidExtras, [{ name: 'Bonfire', price: '₹600', time: '8 PM to 11 PM' }])
  assert.deepEqual((await a.get('/api/v1/admin/properties')).body.data.find(x => x.id === p).paidExtras, propertyUpdate.fields.paidExtras)
  const add = x => a.post(`${u}/payments`).send({ amount: 4000, date: '2024-01-05', mode: 'UPI', ...x })
  for (const [x, m] of [[{ amount: 14001 }, /Only ₹14,000 is left/], [{ amount: 0 }, /Payment amount/], [{ mode: 'x' }, /how the payment/], [{ date: 'x' }, /payment date/]]) { const r = await add(x); assert.equal(r.status, 400); assert.match(r.body.error, m) }
  const two = await Promise.all([add({ amount: 9000 }), add({ amount: 9000 })]); assert.deepEqual(two.map(r => r.status).sort(), [201, 400], 'two at once: never more than the final amount')
  let d = (await a.get(u)).body.data; assert.deepEqual([d.paid, d.balance], [15000, 5000])
  const { payments: _left, ...plain } = b({}); d = (await a.put(u).send(plain)).body.data; assert.equal(d.paid, 15000, 'an edit without payments keeps them')
  assert.match((await a.put(u).send({ ...plain, finalAmount: 14999 })).body.error, /more than the total to pay/)
  d = (await a.put(u).send({ ...plain, payments: [{ ...d.payments[0], amount: 1500 }] })).body.data; assert.deepEqual([d.paid, d.payments.length, d.payments[0].by], [6500, 1, 'Admin'])
  assert.equal((await a.get('/api/v1/admin/platform-bookings/report?year=2033')).body.data.find(x => x.id === booking.id).received, 6500)
  isPdf(await a.get(`${u}/pdf`).buffer(true).parse((res, cb) => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))) }))
  const L = '/api/v1/admin/platform-bookings', has = async q => (await a.get(L + q)).body.data.some(x => x.id === booking.id)
  assert.deepEqual([await has('/upcoming?from=2033-01-10'), await has('/upcoming?from=2033-01-12'), await has(`/of/${p}`), await has('/of/none'), await has('/completed?to=2033-01-10'), await has('/completed?to=2033-01-11')], [true, false, true, false, false, true])
  const due = async () => { const x = (await a.get('/api/v1/admin/dashboard')).body.data; return [x.toCollect.amount, x.propertyStats.find(y => y.id === p).toCollect] }, [all0, mine] = await due(); assert.deepEqual(mine, { amount: 13500, bookings: 1 })
  assert.equal((await a.delete(`${u}/payments/${d.payments[0].id}`)).body.data.balance, 15000); assert.equal((await a.delete(`${u}/payments/${d.payments[0].id}`)).status, 404)
  await a.patch(`${u}/status`).send({ status: 'cancelled' }); assert.deepEqual(await due(), [all0 - 13500, { amount: 0, bookings: 0 }], 'cancelled: nothing to collect'); assert.deepEqual([await has('/upcoming?from=2033-01-10'), await has(`/of/${p}`)], [false, true])
  assert.equal((await request(app).get(`${L}/of/${p}`)).status, 401); assert.equal((await request(app).post(`${u}/payments`).send({})).status, 401)
})

test('once ever: bonfire / barbecue get their time, empty Wi-Fi and caretaker get demo details; own values stay', async () => {
  const { updateFarmExtras, fillDemoDetails, FARM_EXTRAS, DEMO_DETAILS } = await import('../src/utils/strictRules.js')
  const make = async d => (await a.post('/api/v1/admin/properties').send({ title: 'Once Farm', ...d })).body.data.id
  const old = await make({ paidExtras: [{ name: 'Bonfire', price: '₹700' }, { name: 'Barbecue', price: '₹1,500' }, { name: 'Tent', price: '₹900' }] }), empty = await make({ paidExtras: [], wifiName: 'Mine' })
  const get = async id => (await a.get('/api/v1/admin/properties')).body.data.find(x => x.id === id)
  await updateFarmExtras(); await fillDemoDetails()
  const t = FARM_EXTRAS[0].time
  assert.deepEqual((await get(old)).paidExtras, [{ name: 'Bonfire', price: '₹500', time: t }, { name: 'Barbecue', price: '₹1,500', time: t }, { name: 'Tent', price: '₹900' }]); assert.deepEqual((await get(empty)).paidExtras, FARM_EXTRAS.slice(0, 2))
  const e = await get(empty); assert.deepEqual([e.wifiName, e.wifiPassword, e.caretakerPhone], ['Mine', DEMO_DETAILS.wifiPassword, DEMO_DETAILS.caretakerPhone])
  await sql(`UPDATE properties SET "paidExtras" = '[]', "wifiName" = '' WHERE "publicId" = $1`, [empty]); await updateFarmExtras(); await fillDemoDetails()
  assert.deepEqual([(await get(empty)).paidExtras, (await get(empty)).wifiName], [[], ''], 'only once')
})

test('enquiries: read / unread, per property (by id or name), counts', async () => {
  const E = '/api/v1/admin/enquiries', p = (await a.post('/api/v1/admin/properties').send({ title: 'Read Farm' })).body.data.id
  const send = async b => (await request(app).post('/api/v1/enquiries').send({ phone: '9876543210', ...b })).body.data.id
  const x = await send({ name: 'By Id', propertyId: p }), y = await send({ name: 'By Name', propertyTitle: ' read farm ' }), z = await send({ name: 'General' })
  const names = async q => (await a.get(`${E}?${q}`)).body.data.map(e => e.name), count = async id => { const { total, unread } = (await a.get(`${E}/counts`)).body.data.find(c => c.propertyId === id); return [total, unread] }
  assert.deepEqual(await names(`property=${p}`), ['By Name', 'By Id']); assert.deepEqual(await count(p), [2, 2]); assert.ok((await names('property=other')).includes('General'))
  const set = async (id, b) => (await a.patch(`${E}/${id}`).send(b)).body.data
  assert.ok((await set(y, { read: true })).readAt); assert.deepEqual(await count(p), [2, 1])
  assert.deepEqual([await names(`property=${p}&read=no`), await names(`property=${p}&read=yes`), await names(`property=${p}`)], [['By Id'], ['By Name'], ['By Id', 'By Name']], 'unread first')
  assert.equal((await set(y, { read: false })).readAt, undefined); assert.equal((await set(y, { status: 'new' })).readAt, undefined)
  const at = (await set(y, { status: 'contacted' })).readAt; assert.ok(at, 'following up means read'); assert.equal((await set(y, { adminNote: 'Called' })).readAt, at, 'the first time is kept')
  assert.equal((await a.patch(`${E}/${z}`).send({ read: 'x' })).status, 400); assert.equal((await a.get(`${E}?read=x`)).status, 400); assert.equal((await request(app).get(`${E}/counts`)).status, 401)
  assert.equal((await a.patch(`${E}/${'0'.repeat(24)}`).send({ read: true })).status, 404)
  await a.delete(`/api/v1/admin/properties/${p}`); assert.equal((await names(`property=${p}`)).length, 0); assert.ok((await names('property=other')).includes('By Id'), 'a deleted property: under Other')
})

test('rules: fixed and property lists, one list in the PDF, kept for the next bookings only when asked', async () => {
  const { peopleRows } = await import('../src/modules/bookings/booking.pdf.js')
  assert.deepEqual(peopleRows({ propertyCode: 'HL001', visitors: 3, staying: 3 }), [['Number of people', 3]]); assert.deepEqual(peopleRows({ propertyCode: 'FM001', visitors: 3, staying: 0 }), [['People coming', 3], ['People staying', 'Day visit']])
  const { printedRules } = await import('../src/modules/bookings/booking.pdf.js')
  assert.deepEqual(printedRules({ rules: ['A rule.', 'Late'], propertyRules: ['late.', 'Own'] }), ['A rule.', 'Late', 'Own']); assert.deepEqual(printedRules({ rules: ['Old'] }), ['Old'])
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Rule Farm' })).body.data.id, B = '/api/v1/admin/bookings'
  const now = async () => { const c = (await a.get('/api/content')).body; return [c.strictRules.FM, c.properties.find(x => x.id === p).strictRules, c.version, c.strictRules.AB] }
  const b = x => body({ propertyId: p, allowOverlap: true, checkIn: '2033-02-10', checkOut: '2033-02-11', wifiName: 'W', ...x }), first = await now()
  let r = (await a.post(B).send(b({ rules: ['Fixed'], propertyRules: ['Own', ''] }))).body.data
  assert.deepEqual([r.booking.rules, r.booking.propertyRules], [['Fixed'], ['Own']]); assert.deepEqual((await now()).slice(0, 2), first.slice(0, 2), 'not ticked: nothing kept')
  r = (await a.put(`${B}/${r.booking.id}`).send(b({ rules: ['Fixed 2'], propertyRules: ['Own 2'], keepRules: { common: { was: first[0], now: ['Fixed 2'] }, own: { was: first[1], now: ['Own 2', 'own 2.'] } } }))).body.data
  const after = await now(); assert.deepEqual([after[0], after[1], after[3]], [['Fixed 2'], ['Own 2'], first[3]])
  assert.deepEqual([r.propertyUpdate.strictRules, r.propertyUpdate.fields.strictRules, r.propertyUpdate.version], [{ FM: ['Fixed 2'] }, ['Own 2'], String(after[2])]); assert.equal(Number(r.propertyUpdate.version) - Number(r.propertyUpdate.from), 1)
  assert.equal((await a.post(B).send(b({ rules: [], propertyRules: [] }))).status, 400); assert.equal((await a.post(B).send(b({ rules: [], propertyRules: ['Only own'] }))).status, 201)
  // two admins at once: a stale form keeps what the other one added; a cancelled booking changes the rules but not the Wi-Fi
  await a.post(B).send(b({ rules: ['x'], keepRules: { common: { was: ['Fixed 2'], now: ['Fixed 2', 'Added'] } } }))
  await a.post(B).send(b({ rules: ['x'], status: 'cancelled', wifiName: 'Other', keepRules: { common: { was: ['Fixed 2'], now: ['Third'] } } }))
  assert.deepEqual((await now())[0], ['Added', 'Third']); assert.notEqual((await a.get('/api/content')).body.properties.find(x => x.id === p).wifiName, 'Other')
  assert.equal((await a.post(B).send(b({ keepRules: { common: 'FM' } }))).status, 400)
  const { settingsRepository } = await import('../src/modules/settings/settings.repository.js'); await settingsRepository.update({ strictRules: { FM: first[0] } })
})

test('booking ID: property + month + next number, own number, duplicates and wrong ones refused, kept by an edit, old bookings stay BS-', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Id Farm' })).body.data, B = '/api/v1/admin/bookings', L = p.code
  const b = x => body({ propertyId: p.id, allowOverlap: true, ...x }), make = async x => (await a.post(B).send(b(x))).body
  const ref = async x => { const r = await make(x); return r.data?.booking.ref ?? r.error }, feb = { checkIn: '2030-02-10', checkOut: '2030-02-11' }
  assert.equal(await ref(), `${L}-JAN-001`); assert.equal(await ref(), `${L}-JAN-002`); assert.equal(await ref(feb), `${L}-FEB-001`)
  assert.equal(await ref({ checkIn: '2031-01-10', checkOut: '2031-01-11' }), `${L}-JAN-003`, 'next year goes on')
  assert.equal(await ref({ ref: ` ${L.toLowerCase()}-jan-0020 ` }), `${L}-JAN-020`); assert.equal(await ref(), `${L}-JAN-021`)
  assert.match(await ref({ ref: `${L}-JAN-2` }), new RegExp(`${L}-JAN-002 is already used by राहुल Sharma. Next free: ${L}-JAN-022`))
  assert.match(await ref({ ref: `${L}-FEB-050` }), /must start with/); assert.match(await ref({ ref: 'FM999-JAN-001' }), /must start with/)
  for (const bad of ['', 'BS-0001', `${L}-JAN-000`, `${L}-JAN-12345`, `${L}-XYZ-001`]) assert.match(await ref({ ref: bad }), /Booking ID/, bad)
  // saved at the same moment: never the same ID
  const many = await Promise.all(Array.from({ length: 6 }, () => ref(feb))); assert.deepEqual(many.sort(), [2, 3, 4, 5, 6, 7].map(n => `${L}-FEB-00${n}`))
  const twice = await Promise.all([1, 2].map(() => ref({ ...feb, ref: `${L}-FEB-030` }))); assert.equal(twice.filter(x => x === `${L}-FEB-030`).length, 1, JSON.stringify(twice)); assert.ok(twice.some(x => /already used/.test(x)))
  assert.equal(await ref({ ref: `${L}-JAN-9999` }), `${L}-JAN-9999`); assert.equal(await ref(), `${L}-JAN-004`, 'after 9999: a free number')
  // edit: the ID stays, also in another month; it changes only when asked
  const one = (await make(feb)).data.booking, put = async x => { const r = await a.put(`${B}/${one.id}`).send(b(x)); return r.body.data?.ref ?? r.body.error }, mar = { checkIn: '2030-03-10', checkOut: '2030-03-11' }
  assert.equal(await put(mar), one.ref); assert.equal(await put({ ...mar, ref: `${L}-MAR-001` }), `${L}-MAR-001`); assert.equal(await put({ ...mar, ref: `${L}-MAR-001` }), `${L}-MAR-001`)
  assert.match(await put({ ...feb, ref: `${L}-FEB-001` }), /already used/); assert.equal((await a.get(`${B}/${one.id}`)).body.data.checkIn, '2030-03-10', 'nothing half saved')
  // a cancelled booking keeps its number
  await a.patch(`${B}/${one.id}/status`).send({ status: 'cancelled' }); assert.equal(await ref(mar), `${L}-MAR-002`)
  // from before these IDs
  await sql('UPDATE bookings SET ref = NULL WHERE id = $1', [one.id]); const old = (await a.get(`${B}/${one.id}`)).body.data.ref; assert.match(old, /^BS-\d{4}$/); assert.equal(await put(mar), old)
  assert.equal((await a.get(`${B}?search=${old}`)).body.data.length, 1); assert.equal(await put({ ...mar, ref: `${L}-MAR-003` }), `${L}-MAR-003`)
  assert.ok((await a.get(`${B}/refs`)).body.data.some(x => x.ref === `${L}-MAR-003` && x.guestName)); assert.equal((await request(app).get(`${B}/refs`)).status, 401)
})

test('old bookings get an ID at start: oldest first, after the numbers in use, nothing else changes; the old number still finds them', async () => {
  const { giveOldRefs } = await import('../src/modules/bookings/booking.ref.js'), B = '/api/v1/admin/bookings'
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Old Farm' })).body.data, ids = []
  for (const m of ['01', '01', '02', '01']) ids.push((await a.post(B).send(body({ propertyId: p.id, allowOverlap: true, checkIn: `2030-${m}-10`, checkOut: `2030-${m}-11` }))).body.data.booking.id)
  await sql('UPDATE bookings SET ref = NULL WHERE id = ANY($1)', [ids.slice(0, 3)]); await sql(`UPDATE bookings SET ref = $2 WHERE id = $1`, [ids[3], `${p.code}-JAN-001`])
  const rows = async () => (await sql('SELECT * FROM bookings WHERE id = ANY($1) ORDER BY seq', [ids])).rows, before = await rows(), old = (await a.get(`${B}/${ids[0]}`)).body.data.ref; assert.match(old, /^BS-/)
  assert.equal(await giveOldRefs(), 3); const now = await rows(); assert.deepEqual(now.map(r => r.ref), ['JAN-002', 'JAN-003', 'FEB-001', 'JAN-001'].map(x => `${p.code}-${x}`))
  assert.deepEqual(now.map(({ ref, ...r }) => r), before.map(({ ref, ...r }) => r)); assert.equal(await giveOldRefs(), 0, 'again: nothing to do')
  assert.deepEqual((await a.get(`${B}?search=${old.toLowerCase()}`)).body.data.map(b => b.id), [ids[0]])
  await sql(`UPDATE bookings SET ref = NULL, "propertyCode" = '' WHERE id = $1`, [ids[0]]); assert.equal(await giveOldRefs(), 0, 'no property code: stays')
})

test('PDF: farms get the cards, Airbnb the ticket, hotels the bill; usual bookings fit one page (cards: two), long and old ones work too', async () => {
  const { bookingPdf, designOf } = await import('../src/modules/bookings/booking.pdf.js')
  assert.deepEqual(['FM001', 'HL001', 'AB001', '', undefined].map(propertyCode => designOf({ propertyCode })), ['cards', 'bill', 'ticket', 'bill', 'bill'])
  const base = { ...body(), ref: 'X-1', status: 'confirmed', propertyTitle: 'Hero Farm', aadhaar: '123456789012', payments: [{ amount: 1000, date: '2030-01-02', mode: 'UPI' }], balance: 14000, propertyRules: [] }
  const pages = async (code, x) => (await bookingPdf({ ...base, propertyCode: code, ...x }, { idLink: 'http://site.test/guest-id/abc', place: 'Gurgaon', mapUrl: 'https://maps.app.goo.gl/abc' })).toString('latin1').match(/\/Type \/Page\b(?!s)/g).length
  for (const code of ['FM001', 'AB001']) for (const [x, n] of [[{}, 1], [{ status: 'cancelled' }, 0], [{ noShowKept: 1 }, 0]]) assert.equal((await bookingPdf({ ...base, propertyCode: code, ...x }, { idLink: 'http://a.test', mapUrl: 'https://maps.app.goo.gl/abc' })).toString('latin1').split('maps.app.goo.gl/abc').length - 1, n, `${code} map link`)
  for (const code of ['FM001', 'AB001', 'HL001']) for (const [x, n, pay] of [[{}, 1], [{}, 0, null], [{ balance: 0 }, 0], [{ status: 'cancelled' }, 0], [{ noShowKept: 1 }, 0]]) assert.equal((await bookingPdf({ ...base, propertyCode: code, ...x }, { idLink: 'http://a.test', pay: pay === undefined ? { link: 'http://a.test/pay/t', upi: 'a@upi' } : pay })).toString('latin1').split('a.test/pay/t').length - 1, n, `${code} Make Payment ${JSON.stringify(x)}`)
  const rules = n => Array.from({ length: n }, (_, i) => `Rule ${i} ` + 'keep it clean '.repeat(6)), old = { rules: [], propertyRules: undefined, payments: undefined, extras: [], email: '', aadhaar: '', visitors: 0, staying: 0, wifiName: '', wifiPassword: '', caretakerName: '', caretakerPhone: '', notes: '' }
  for (const code of ['FM001', 'AB001', 'HL001', '']) {
    for (const x of [{}, { notes: 'Early check-in is fine.', rules: ['A', 'B', 'C', 'D', 'E'], extras: [1, 2, 3].map(n => ({ name: `Extra ${n}`, price: '₹500', time: '7 PM to 12 AM' })) }, { balance: 0 }, { status: 'cancelled' }, { noShowKept: 5000 }, old]) { const n = await pages(code, x); assert.ok(n === 1 || (code === 'FM001' && n === 2 && x !== old), `${code} ${n} ${JSON.stringify(x)}`) }
    const n = await pages(code, { rules: rules(100), notes: 'x\n'.repeat(1400), guestName: 'W'.repeat(100), extras: Array.from({ length: 50 }, () => ({ name: 'n'.repeat(200), price: 'p'.repeat(100) })), payments: Array.from({ length: 100 }, () => base.payments[0]) }); assert.ok(n > 5 && n < 80, `${code}: ${n} pages`)
  }
})

test('messages: only what is true for the booking; names are never read as HTML', async () => {
  const { bookingMessages, dateRange, previewPage, emailHtml } = await import('../src/modules/bookings/booking.messages.js')
  assert.deepEqual([['2026-12-24', '2026-12-30'], ['2026-11-28', '2026-12-02'], ['2026-12-30', '2027-01-02'], ['2026-12-24', '2026-12-24']].map(([x, y]) => dateRange(x, y)), ['24–30 Dec 2026', '28 Nov – 2 Dec 2026', '30 Dec 2026 – 2 Jan 2027', '24 Dec 2026'])
  const base = { ...body(), ref: 'FM001-DEC-001', status: 'confirmed', propertyTitle: "Aravali Farm – A Unit of Basera Stay's", balance: 10000 }, L = { pdf: 'http://site.test/pdf/x', ids: 'http://site.test/guest-id/y', map: 'https://maps.app.goo.gl/abc' }
  const all = (x, l = L) => { const m = bookingMessages({ ...base, ...x }, l); return [m.whatsapp, m.email.text, m.email.body] }
  for (const t of all({})) { assert.match(t, /₹10,000/); assert.ok(t.includes(L.ids) && t.includes(L.pdf) && t.includes(L.map)); assert.ok(!/undefined|null|123456789012|1234 5678/.test(t)) }
  for (const t of all({ balance: 0 })) { assert.match(t, /Paid in full/); assert.ok(!/Remaining/.test(t)) }
  for (const x of [{ status: 'cancelled' }, { noShowKept: 5000 }]) for (const t of all(x)) { assert.ok(!/guest-id|maps|Location|Remaining|confirm|look forward/i.test(t), t); assert.ok(t.includes(L.pdf)) }
  for (const t of all({}, { ...L, map: '' })) assert.ok(!/Location/.test(t))
  const { directionsTo: mapLinkOf } = await import('../src/utils/directions.js')
  assert.deepEqual(mapLinkOf({ mapUrl: ' https://maps.app.goo.gl/abc ', mapQuery: 'x' }), { url: 'https://maps.app.goo.gl/abc', exact: true })
  assert.deepEqual(mapLinkOf({ mapUrl: 'javascript:alert(1)', mapQuery: '', location: 'Sector 1 & 2' }), { url: 'https://www.google.com/maps/dir/?api=1&destination=Sector%201%20%26%202', exact: false })
  assert.equal(mapLinkOf(null).url, ''); assert.equal(mapLinkOf({ mapUrl: '', location: '' }).url, '')
  for (const t of all({}, { ...L, ids: '' })) assert.ok(!/guest-id|ID Submission/.test(t))
  assert.equal(bookingMessages(base, L).email.subject, 'Booking Confirmed – Aravali Farm | 10–11 Jan 2030 | FM001-DEC-001')
  // the end of the WhatsApp message: caretaker, Wi-Fi, speaker; the booking's own first, then the property's; never demo details
  const { stayLines } = await import('../src/modules/bookings/booking.messages.js'), prop = { caretakerName: 'Ramu', caretakerPhone: '98111 22222', wifiName: 'Farm', wifiPassword: 'pool-123', stayInfo: { speaker: 'JBL PartyBox' } }, none = { caretakerName: '', caretakerPhone: '', wifiName: '', wifiPassword: '' }
  const lines = ['📞 Caretaker: Ramu – 98111 22222', '📶 Wi-Fi Name: Farm', '🔑 Wi-Fi Password: pool-123', '🔊 Speaker Name: JBL PartyBox']
  assert.deepEqual(stayLines(none, prop), lines); assert.equal(stayLines({ ...none, wifiName: 'Mine', wifiPassword: '' }, prop).join().includes('pool-123'), false)
  assert.deepEqual(stayLines({ wifiName: 'Demo-WiFi', wifiPassword: 'demo12345', caretakerName: 'Demo Caretaker', caretakerPhone: '0000000000' }, null), [])
  const end = x => bookingMessages({ ...base, ...x }, { ...L, stay: lines }).whatsapp; assert.ok(end({}).includes(`🏡 *At the Property*\n${lines.join('\n')}\n\nWe look forward`)); assert.ok(!/Ramu|pool-123/.test(end({ status: 'cancelled' }) + end({ noShowKept: 1 })))
  const bad = { ...base, guestName: '<img src=x onerror=alert(1)>', propertyTitle: '$& <b>Farm</b>' }, m = bookingMessages(bad, L)
  for (const h of [emailHtml(m.email.body), previewPage(bad, m, 'email', '/x'), previewPage(bad, m, 'whatsapp', '/x')]) assert.ok(!h.includes('<img src=x') && !h.includes('<b>Farm</b>'))
})

test('diesel: kept beside a booking, never in its amount; only for admins', async () => {
  const b = (await a.post('/api/v1/admin/bookings').send(body({ guestName: 'Diesel Guest', checkIn: '2031-03-01', checkOut: '2031-03-02' }))).body.data.booking, url = `/api/v1/admin/bookings/${b.id}/diesel`
  const row = async () => (await a.get('/api/v1/admin/platform-bookings/report?year=2031')).body.data.find(x => x.id === b.id)
  assert.deepEqual([(await row()).diesel, (await row()).dieselMode], [0, ''])
  assert.equal((await a.patch(url).send({ amount: 1500, mode: 'Online' })).status, 200)
  // editing the booking keeps it
  assert.equal((await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ guestName: 'Diesel Guest 2', checkIn: '2031-03-01', checkOut: '2031-03-02' }))).status, 200)
  const r = await row(); assert.deepEqual([r.guestName, r.diesel, r.dieselMode, r.amount], ['Diesel Guest 2', 1500, 'Online', 20000]); assert.equal((await a.get(`/api/v1/admin/bookings/${b.id}`)).body.data.balance, 15000)
  for (const x of [{ amount: -1, mode: 'Cash' }, { amount: 1.5, mode: 'Cash' }, { amount: 5, mode: 'Card' }, { amount: '5', mode: 'Cash' }, {}]) assert.ok([400, 422].includes((await a.patch(url).send(x)).status), JSON.stringify(x))
  assert.equal((await request(app).patch(url).send({ amount: 1, mode: 'Cash' })).status, 401)
  assert.equal((await a.patch(url).send({ amount: 0, mode: 'Cash' })).body.data.dieselMode, '')
  const p = (await a.post('/api/v1/admin/platform-bookings').send({ propertyId: pid, platform: 'Airbnb', guestName: 'Site Guest', checkIn: '2031-04-01', checkOut: '2031-04-02', amount: 900 })).body.data
  assert.equal((await a.patch(`/api/v1/admin/platform-bookings/${p.id}/diesel`).send({ amount: 700, mode: 'Cash' })).status, 200)
  assert.equal((await a.get('/api/v1/admin/platform-bookings/report?year=2031')).body.data.find(x => x.id === p.id).diesel, 700)
})

test('extra amenities the guest takes are added to the amount to pay, everywhere', async () => {
  const { amountOf } = await import('../src/utils/extras.js')
  for (const [t, n] of [['₹500', 500], ['1200', 1200], ['₹1,500 per night', 1500], ['Rs. 700/-', 700], ['500.00', 500], ['₹1,500 per 2 hours', 1500], ['0', 0], ['On request', null], ['500-700', null], ['₹500 to ₹700', null], ['500/700', null], ['1.5k', null], ['2k', null], ['1 lakh', null], ['500.50', null], ['', null], ['-500', null]]) assert.equal(amountOf(t), n, t)
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Extras Farm' })).body.data.id, L = '/api/v1/admin/bookings'
  const fire = { name: 'Bonfire', price: '₹500 per night', time: '7 PM to 12 AM' }, bbq = { name: 'Barbecue', price: '₹1,200' }, cards = { name: 'Card games', price: 'On request' }
  const b = x => body({ propertyId: p, allowOverlap: true, bookingDate: '2024-01-01', checkIn: '2024-02-10', checkOut: '2024-02-12', extras: [{ ...fire, qty: 2 }, { ...bbq, qty: 1 }, cards], ...x })
  const made = await a.post(L).send(b({})), { booking, propertyUpdate } = made.body.data, u = `${L}/${booking.id}`
  assert.deepEqual([booking.finalAmount, booking.extrasAmount, booking.total, booking.paid, booking.balance], [20000, 2200, 22200, 5000, 17200])
  assert.deepEqual(propertyUpdate.fields.paidExtras, [fire, bbq, cards], 'what one guest takes is not kept for the next booking')
  assert.match(booking.messages.whatsapp, /Price Breakdown:\*\n• Booking Amount: ₹20,000\n• Extra Amenities – Bonfire × 2: ₹1,000\n• Extra Amenities – Barbecue: ₹1,200\n• Total Amount: ₹22,200\n• Token Amount Received: ₹5,000\n• Remaining Balance: \*₹17,200\*\n/)
  for (const t of [booking.messages.emailText, booking.messages.emailHtml]) for (const x of ['Price Breakdown', 'Bonfire × 2', '₹22,200', 'Token Amount Received', '₹17,200']) assert.ok(t.includes(x), x)
  const row = async () => (await a.get('/api/v1/admin/platform-bookings/report?year=2024')).body.data.find(x => x.id === booking.id), due = async () => (await a.get('/api/v1/admin/dashboard')).body.data.propertyStats.find(y => y.id === p).toCollect
  let r = await row(); assert.deepEqual([r.amount, r.extras, r.received, r.token], [22200, 2200, 5000, 5000]); assert.deepEqual(await due(), { amount: 17200, bookings: 1 })
  // payments go up to the total with extras, not further
  const pay = amount => a.post(`${u}/payments`).send({ amount, date: '2024-02-10', mode: 'UPI' })
  assert.match((await pay(17201)).body.error, /Only ₹17,200 is left/); assert.equal((await pay(17200)).body.data.balance, 0); assert.match((await pay(1)).body.error, /paid in full/)
  // an extra cannot be taken off again when its money is already in; one more of it opens a balance
  const { payments: _p, ...plain } = b({})
  assert.match((await a.put(u).send({ ...plain, extras: [fire, bbq, cards] })).body.error, /more than the total to pay/)
  let d = (await a.put(u).send({ ...plain, extras: [{ ...fire, qty: 3 }, { ...bbq, qty: 1 }, cards] })).body.data; assert.deepEqual([d.total, d.balance], [22700, 500])
  // guest did not come: up to the total can be kept; a lower total lowers it
  assert.equal((await a.patch(`${u}/no-show`).send({ kept: 22701 })).status, 400); assert.equal((await a.patch(`${u}/no-show`).send({ kept: 22700 })).status, 200)
  d = (await a.put(u).send({ ...plain, payments: [], extras: [{ ...bbq, qty: 1 }] })).body.data; assert.deepEqual([d.total, d.noShowKept], [21200, 21200])
  // refused / allowed
  const no = async (x, m) => { const q = await a.post(L).send(b(x)); assert.equal(q.status, 400, JSON.stringify(x)); assert.match(q.body.error, m) }
  await no({ extras: [{ ...cards, qty: 1 }] }, /charge of "Card games" as one amount/); await no({ extras: [{ ...fire, qty: -1 }] }, /negative/); await no({ extras: [{ ...fire, qty: 100 }] }, /at most 99/); await no({ extras: [{ ...fire, qty: 1.5 }] }, /whole/)
  await no({ extras: [{ name: 'X', price: '90000000', qty: 2 }] }, /cost too much/); await no({ tokenAmount: 22201 }, /more than the total to pay/)
  assert.equal((await a.post(L).send(b({ tokenAmount: 22200 }))).body.data.booking.balance, 0, 'the token may cover the extras too')
  assert.equal((await a.post(L).send(b({ extras: [{ ...fire, qty: 0 }] }))).body.data.booking.total, 20000)
})

test('check-in and check-out: every wrong pair is refused with its own message, in all three places', async () => {
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Date Farm' })).body.data.id
  const y = new Date().getFullYear() + 1, day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
  const own = (checkIn, checkOut) => a.post('/api/v1/admin/bookings').send(body({ propertyId: p, allowOverlap: true, bookingDate: '2020-01-01', checkIn, checkOut }))
  const site = (checkIn, checkOut) => a.post('/api/v1/admin/platform-bookings').send({ propertyId: p, platform: 'Airbnb', guestName: 'Dates', amount: 5000, commission: 0, allowOverlap: true, checkIn, checkOut })
  for (const send of [own, site]) {
    for (const [i, o, msg] of [
      ['2030-05-10', '2030-05-10', /cannot be on the same date/], ['2030-05-10', '2030-05-09', /must be after check-in/], ['2031-01-01', '2030-12-31', /must be after check-in/],
      ['', '2030-05-10', /Enter the check-in date/], ['2030-05-10', '', /Enter the check-out date/], [null, '2030-05-10', /Enter the check-in date/], ['2030-05-10', undefined, /Enter the check-out date/],
      ['2030-02-30', '2030-03-02', /check-in date is not valid/], ['2027-02-29', '2027-03-02', /check-in date is not valid/], ['2030-05-10', '2030-13-01', /check-out date is not valid/], ['10/05/2030', '2030-05-12', /check-in date is not valid/],
      ['2030-5-1', '2030-05-12', /check-in date is not valid/], ['0030-05-10', '2030-05-12', /check-in date is not valid/], ['2030-05-10T10:00', '2030-05-12', /check-in date is not valid/], [20300510, '2030-05-12', /Enter the check-in date/], ['2030-05-10', '2032-05-10', /at most 365/],
    ]) { const r = await send(i, o); assert.equal(r.status, 400, `${i} ${o}`); assert.match(r.body.error, msg, `${i} ${o}`) }
    // month end, year end, leap year, longest stay, an old booking written down later
    for (const [i, o] of [['2030-04-30', '2030-05-01'], ['2030-12-31', '2031-01-01'], ['2028-02-28', '2028-02-29'], ['2028-02-29', '2028-03-01'], ['2027-02-28', '2027-03-01'], ['2030-05-10', '2031-05-10'], ['2025-10-01', '2025-10-02']]) {
      const r = await send(i, o); assert.equal(r.status, 201, `${i} ${o} ${JSON.stringify(r.body)}`)
    }
  }
  const ask = (checkIn, checkOut) => request(app).post('/api/v1/enquiries').send({ name: 'Dates', phone: '9876500000', checkIn, checkOut })
  for (const [i, o, msg] of [[day(5), day(5), /same date/], [day(5), day(4), /after check-in/], [day(-3), day(2), /in the past/], [`${y}-02-30`, `${y}-03-04`, /Invalid check-in/], [day(5), 'tomorrow', /Invalid check-out/]]) {
    const r = await ask(i, o); assert.equal(r.status, 400, `${i} ${o}`); assert.match(r.body.error, msg)
  }
  assert.equal((await ask(`${y}-12-31`, `${y + 1}-01-01`)).status, 201)
})

test('"today" follows India, also when the server runs in UTC', async () => {
  const { indiaToday } = await import('../src/utils/dates.js')
  assert.equal(indiaToday(new Date('2030-12-31T18:29:00Z')), '2030-12-31'); assert.equal(indiaToday(new Date('2030-12-31T18:31:00Z')), '2031-01-01')
})

test('notes and finance: saved per property, wrong values refused, admins only, records outlive the property', async () => {
  const U = '/api/v1/admin/finance', p = (await a.post('/api/v1/admin/properties').send({ title: 'Ledger Farm' })).body.data
  const e = x => ({ kind: 'expense', propertyId: p.id, amount: 1500, date: '2031-03-05', category: 'Diesel', mode: 'Cash', details: '20 litres', ...x })
  const made = await a.post(`${U}/entries`).send(e()); assert.equal(made.status, 201, JSON.stringify(made.body)); const id = made.body.data.id
  assert.equal(made.body.data.propertyCode, p.code); assert.equal(made.body.data.createdBy, 'Admin')
  for (const [x, re] of [[{ amount: '' }, /Enter the amount/], [{ amount: 0 }, /more than 0/], [{ amount: -5 }, /more than 0/], [{ amount: 10.5 }, /whole rupees/], [{ amount: 'abc' }, /number/], [{ amount: 1e9 }, /too large/], [{ date: '' }, /Enter the date/], [{ date: '2031-02-30' }, /not valid/], [{ category: ' ' }, /category/], [{ kind: 'gift' }, /expense or income/], [{ mode: 'Card' }, /cash or online/], [{ propertyId: '99999' }, /does not exist/], [{ hack: 1 }, /./], [{ items: [{ name: '', qty: 1, price: 5 }] }, /name of every item/], [{ items: [{ name: 'Milk', qty: '', price: 5 }] }, /quantity of every item/], [{ items: [{ name: 'Milk', qty: 1, price: -5 }] }, /price/], [{ items: [{ name: 'Milk', qty: 1, price: 0 }] }, /more than 0/]]) {
    const r = await a.post(`${U}/entries`).send(e(x)); assert.equal(r.status, 400, JSON.stringify(x)); assert.match(r.body.error, re)
  }
  assert.equal((await a.post(`${U}/entries`).send(e({ kind: 'income', propertyId: '', category: 'Food', date: '2031-12-31' }))).status, 201)
  const list = [{ name: 'Milk', qty: 2.5, price: 60.5 }, { name: 'Chair', qty: 3, price: 0.1 }], g = await a.post(`${U}/entries`).send(e({ amount: 1, category: 'Groceries', paidTo: 'Ramesh', date: '2033-01-01', items: list }))
  assert.equal(g.status, 201, JSON.stringify(g.body)); assert.equal(g.body.data.amount, 152, 'the amount follows the list: 151.25 + 0.30'); assert.deepEqual(g.body.data.items, list); assert.equal(g.body.data.paidTo, 'Ramesh'); await a.delete(`${U}/entries/${g.body.data.id}`)
  // typed twice: asked first
  const again = await a.post(`${U}/entries`).send(e({ category: 'diesel' })); assert.equal(again.status, 409); assert.match(again.body.error, /already written down/)
  for (const x of [{ amount: 1501 }, { date: '2031-03-06' }, { propertyId: '' }, { details: 'van' }, { allowTwice: true }]) { const z = await a.post(`${U}/entries`).send(e(x)); assert.equal(z.status, 201, JSON.stringify(x)); await a.delete(`${U}/entries/${z.body.data.id}`) }
  assert.equal((await a.put(`${U}/entries/${id}`).send(e())).status, 200, 'saving a record again is not a double entry')
  const pay = x => a.post(`${U}/entries`).send(e({ category: 'Staff salary', paidTo: 'Rahul', amount: 10000, date: '2033-05-02', ...x })), first = await pay(); assert.equal(first.status, 201)
  const second = await pay({ paidTo: 'rahul', category: 'Caretaker salary', amount: 9000, date: '2033-05-20' }); assert.equal(second.status, 409); assert.match(second.body.error, /Rahul already got ₹10,000 salary this month, on 02\/05\/2033/)
  for (const x of [{ date: '2033-06-02' }, { paidTo: 'Arun' }, { category: 'Salary advance', date: '2033-05-09' }]) { const z = await pay(x); assert.equal(z.status, 201, JSON.stringify(x)); await a.delete(`${U}/entries/${z.body.data.id}`) }
  await a.delete(`${U}/entries/${first.body.data.id}`)
  const year = async y => (await a.get(`${U}/entries?year=${y}`)).body.data
  assert.deepEqual((await year(2031)).map(x => [x.kind, x.date, x.propertyId]), [['income', '2031-12-31', ''], ['expense', '2031-03-05', p.id]]); assert.deepEqual(await year(2032), [])
  assert.equal((await a.get(`${U}/entries?year=20`)).status, 400); assert.deepEqual((await a.get(`${U}/categories`)).body.data, [{ kind: 'expense', category: 'Diesel' }, { kind: 'income', category: 'Food' }])
  const n = await a.post(`${U}/notes`).send({ propertyId: p.id, title: 'Pay the pool man', body: 'Line 1\nLine 2', remindOn: '2031-01-01', pinned: true }); assert.equal(n.status, 201)
  assert.equal((await a.post(`${U}/notes`).send({ title: 'x'.repeat(121) })).status, 400); const blank = await a.post(`${U}/notes`).send({ title: '', body: 'only text' }); assert.equal(blank.status, 201); await a.delete(`${U}/notes/${blank.body.data.id}`); assert.equal((await a.post(`${U}/notes`).send({ title: 'x', remindOn: '2031-13-01' })).status, 400)
  const doneAt = async done => (await a.patch(`${U}/notes/${n.body.data.id}/done`).send({ done })).body.data.doneAt
  assert.ok(await doneAt(true)); assert.equal(await doneAt(false), null)
  // the property is gone: its records stay readable and can still be corrected
  await sql('DELETE FROM properties WHERE "publicId" = $1', [p.id])
  const fixed = await a.put(`${U}/entries/${id}`).send(e({ amount: 1600 })); assert.equal(fixed.status, 200, JSON.stringify(fixed.body)); assert.equal(fixed.body.data.amount, 1600); assert.equal(fixed.body.data.propertyCode, p.code)
  for (const m of ['entries?year=2031', 'notes', 'categories']) assert.equal((await request(app).get(`${U}/${m}`)).status, 401)
  assert.equal((await request(app).post(`${U}/entries`).send(e())).status, 401); assert.equal((await request(app).delete(`${U}/entries/${id}`)).status, 401)
  assert.equal((await a.delete(`${U}/entries/${id}`)).status, 204); assert.equal((await a.delete(`${U}/entries/${id}`)).status, 404); assert.equal((await a.put(`${U}/entries/${id}`).send(e({ propertyId: '' }))).status, 404); assert.equal((await a.delete(`${U}/notes/${n.body.data.id}`)).status, 204)
})

test('UPI: fixed per property or only for one booking; Make Payment in the messages and its page; never public', async () => {
  const B = '/api/v1/admin/bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Upi Farm' })).body.data.id
  const saved = async () => { const x = (await a.get('/api/v1/admin/properties')).body.data.find(q => q.id === p); return [x.upiId, x.upiName] }
  const make = async x => { const r = await a.post(B).send(body({ propertyId: p, allowOverlap: true, email: 'guest@site.test', ...x })); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data }
  const pay = async b => (await request(app).get(`/api/v1/bookings/pay/${tokenOf(b.links.pay)}`)).body.data
  // from before there was a UPI: nothing in the messages, the page says so; then it follows the property
  const old = (await make({})).booking; assert.ok(!/Make Payment/.test(old.messages.whatsapp + old.messages.emailHtml)); assert.equal((await pay(old)).state, 'none')
  const { booking: b, propertyUpdate } = await make({ upiId: ' Basera@OkAxis ', upiName: 'Basera Stay', keepUpi: true })
  assert.deepEqual(await saved(), ['basera@okaxis', 'Basera Stay']); assert.deepEqual(propertyUpdate.fields, { upiId: 'basera@okaxis', upiName: 'Basera Stay' }); assert.equal((await pay(old)).upiId, 'basera@okaxis')
  for (const t of [b.messages.whatsapp, b.messages.emailText, b.messages.emailHtml]) { assert.ok(t.includes(b.links.pay)); assert.match(t, /Make Payment/) }
  assert.ok(b.messages.emailHtml.indexOf('Make Payment') > b.messages.emailHtml.indexOf('Booking Details'))
  let d = await pay(b); assert.deepEqual([d.state, d.amount, d.total, d.received], ['due', 15000, 20000, 5000]); assert.equal(d.link, `upi://pay?pa=basera@okaxis&pn=Basera%20Stay&am=15000.00&cu=INR&tn=${b.ref}`); assert.match(d.qr, /^data:image\/svg/)
  assert.ok(!JSON.stringify(d).match(/9876543210|123456789012|guest@site|Sharma/), 'nothing about the guest')
  const pdfText = async x => (await a.get(`${B}/${x.id}/pdf`).buffer(true).parse((res, cb) => { const c = []; res.on('data', y => c.push(y)); res.on('end', () => cb(null, Buffer.concat(c))) })).body.toString('latin1'); assert.ok((await pdfText(b)).includes(b.links.pay), 'button in the PDF')
  // only this booking; a number has no app link; the property keeps its own
  const one = (await make({ upiId: '+91 98765 43210', keepUpi: false })).booking; assert.deepEqual(await saved(), ['basera@okaxis', 'Basera Stay']); d = await pay(one); assert.deepEqual([d.upiId, d.link, d.qr], ['9876543210', '', ''])
  assert.equal((await pay((await make({ upiId: '', keepUpi: false })).booking)).state, 'none')
  // an edit without the field keeps it; switch off on the saved UPI: the next bookings start without
  await a.put(`${B}/${one.id}`).send(body({ propertyId: p, allowOverlap: true })); assert.equal((await pay(one)).upiId, '9876543210')
  await make({ upiId: 'basera@okaxis', keepUpi: false }); assert.deepEqual(await saved(), ['', ''])
  for (const bad of ['abc', '12345', 'a b@', '@okaxis', 'x@y z&am=1', '1234567890']) assert.equal((await a.post(B).send(body({ propertyId: p, allowOverlap: true, upiId: bad }))).status, 400, bad)
  // always the amount left now; paid, cancelled and unknown links
  await a.post(`${B}/${b.id}/payments`).send({ amount: 5000, date: '2024-01-02', mode: 'UPI' }); assert.equal((await pay(b)).amount, 10000)
  const full = (await a.post(`${B}/${b.id}/payments`).send({ amount: 10000, date: '2024-01-02', mode: 'UPI' })).body.data; assert.equal((await pay(b)).state, 'paid'); assert.ok(!full.messages.whatsapp.includes('Make Payment'))
  await a.patch(`${B}/${one.id}/status`).send({ status: 'cancelled' }); d = await pay(one); assert.equal(d.state, 'closed'); assert.ok(!('upiId' in d))
  assert.equal((await request(app).get(`/api/v1/bookings/pay/${tokenOf(b.links.ids)}`)).status, 404)
  await a.put(`/api/v1/admin/properties/${p}`).send({ upiId: 'secret@upi' }); for (const u of ['/api/content', '/api/v1/properties', `/api/v1/properties/${p}`]) assert.ok(!(await request(app).get(u)).text.match(/secret@upi|upiId|upiName/), u)
})

test('map links: guests get the link the admin pasted, unchanged, everywhere; it cannot be emptied', async () => {
  const { directionsTo } = await import('../src/utils/directions.js'), url = 'https://share.google/two'
  for (const u of [url, 'https://www.google.com/maps/place/Aravali+Farm/@28.29,76.92,17z', 'https://maps.app.goo.gl/one']) assert.deepEqual(directionsTo({ mapUrl: u, mapQuery: 'Para , Manesar' }), { url: u, exact: true })
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Map Farm', location: 'Manesar', mapQuery: 'Near Manesar, Para', mapUrl: url })).body.data.id
  assert.equal((await request(app).get('/api/content')).body.properties.find(x => x.id === p).directionsUrl, url)
  const m = (await a.post('/api/v1/admin/bookings').send(body({ propertyId: p }))).body.data.booking; assert.deepEqual(m.map, { url, exact: true })
  for (const t of [m.messages.whatsapp, m.messages.emailText, m.messages.emailHtml]) { assert.ok(t.includes(url)); assert.ok(!t.includes('maps/dir')) }
  // the admin page sends directionsUrl back with a save: not stored, not refused
  const c = (await a.get('/api/content')).body; assert.equal((await a.put('/api/content').send(c)).status, 200)
  const bad = (await a.get('/api/content')).body; bad.properties.find(x => x.id === p).mapUrl = ''; assert.equal((await a.put('/api/content').send(bad)).status, 400)
  assert.equal((await a.patch(`/api/v1/admin/properties/${p}`).send({ mapUrl: '' })).status, 400)
})

test('dates blocked by hand become available from Bookings: only the dates sent, never a booking, admins only', async () => {
  const { propertyRepository } = await import('../src/modules/properties/property.repository.js')
  const U = '/api/v1/admin/platform-bookings/free-dates', body = { propertyId: '9301', dates: ['2036-02-02'] }
  await propertyRepository.create({ publicId: '9301', title: 'Free Dates', code: 'FM931', bookedDates: ['2036-02-01', '2036-02-02', '2036-02-03'], roomTypes: [{ name: 'Deluxe', bookedDates: ['2036-02-02', '2036-02-05'] }] })
  const now = async () => { const p = await propertyRepository.findByPublicId('9301'); return [p.bookedDates, p.roomTypes[0].bookedDates] }
  assert.equal((await request(app).post(U).send(body)).status, 401)
  for (const bad of [{ dates: [] }, { dates: ['2036-02-31'] }, { propertyId: '' }, { extra: 1 }]) assert.equal((await a.post(U).send({ ...body, ...bad })).status, 400, JSON.stringify(bad))
  assert.equal((await a.post(U).send({ ...body, propertyId: '999999' })).status, 404)
  const r = await a.post(U).send(body); assert.equal(r.status, 200); assert.deepEqual(r.body.data.unblocked, ['2036-02-02']); assert.equal(Number(r.body.data.version), Number(r.body.data.from) + 1)
  assert.deepEqual(await now(), [['2036-02-01', '2036-02-03'], ['2036-02-02', '2036-02-05']], 'the room keeps its own')
  assert.equal((await a.post(U).send(body)).status, 400, 'not blocked any more')
  assert.equal((await a.post(U).send({ ...body, room: 'Suite' })).status, 400, 'no such room')
  assert.equal((await a.post(U).send({ ...body, room: 'Deluxe' })).status, 200); assert.deepEqual(await now(), [['2036-02-01', '2036-02-03'], ['2036-02-05']])
  // two admins at the same moment: both dates go, nothing is written back
  const both = await Promise.all(['2036-02-01', '2036-02-03'].map(d => a.post(U).send({ ...body, dates: [d] }))); assert.deepEqual(both.map(x => x.status), [200, 200]); assert.deepEqual(await now(), [[], ['2036-02-05']])
})

test('cancelled bookings and no-shows of all properties, for admins only', async () => {
  const U = '/api/v1/admin/platform-bookings', names = async () => (await a.get(U + '/off')).body.data.map(b => [b.guestName, b.status, b.noShowKept]).filter(x => x[0].startsWith('Off '))
  assert.equal((await request(app).get(U + '/off')).status, 401)
  const own = (await a.post('/api/v1/admin/bookings').send(body({ guestName: 'Off Cancelled', checkIn: '2037-05-01', checkOut: '2037-05-02' }))).body.data.booking
  const add = x => a.post(U).send({ propertyId: pid, platform: 'Airbnb', amount: 5000, commission: 0, allowOverlap: true, ...x }), day = new Date(Date.now() - 864e5).toISOString().slice(0, 10), after = new Date().toISOString().slice(0, 10)
  const gone = (await add({ guestName: 'Off Missing', checkIn: day, checkOut: after })).body.data; assert.equal((await add({ guestName: 'Off Normal', checkIn: '2037-05-05', checkOut: '2037-05-06' })).status, 201)
  assert.deepEqual(await names(), [])
  assert.equal((await a.patch(`/api/v1/admin/bookings/${own.id}/status`).send({ status: 'cancelled' })).status, 200); assert.equal((await a.patch(`${U}/${gone.id}/no-show`).send({ kept: 700 })).status, 200)
  assert.deepEqual(await names(), [['Off Cancelled', 'cancelled', null], ['Off Missing', 'confirmed', 700]], 'latest check-in first')
  await a.patch(`${U}/${gone.id}/no-show`).send({ kept: null, allowOverlap: true }); assert.deepEqual((await names()).map(x => x[0]), ['Off Cancelled'])
})

test('platform booking: cancel keeps it, undo takes the dates again; one cancelled by the site itself stays cancelled', async () => {
  const U = '/api/v1/admin/platform-bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Undo Farm', location: 'Gurgaon', price: '₹1' })).body.data.id
  const add = x => a.post(U).send({ propertyId: p, platform: 'Airbnb', guestName: 'Undo Guest', checkIn: '2038-01-10', checkOut: '2038-01-12', amount: 5000, commission: 0, ...x })
  const nights = async () => (await request(app).get('/api/content')).body.properties.find(x => x.id === p).bookedDates, set = (id, b) => a.patch(`${U}/${id}/status`).send(b)
  const { id } = (await add()).body.data
  assert.equal((await request(app).patch(`${U}/${id}/status`).send({ status: 'cancelled' })).status, 401); assert.equal((await set(id, { status: 'x' })).status, 400); assert.equal((await set('0'.repeat(24), { status: 'cancelled' })).status, 404)
  const c = await set(id, { status: 'cancelled' }); assert.deepEqual([c.status, c.body.data.status, c.body.data.extFreed], [200, 'cancelled', false]); assert.deepEqual(await nights(), [])
  assert.equal((await set(id, { status: 'cancelled' })).status, 200, 'twice does no harm'); assert.equal((await a.patch(`${U}/${id}/no-show`).send({ kept: 0 })).status, 400)
  const two = (await add({ guestName: 'Second', checkIn: '2038-01-11' })).body.data
  assert.equal((await set(id, { status: 'confirmed' })).status, 409); assert.deepEqual(await nights(), ['2038-01-11'])
  assert.equal((await a.delete(`${U}/${two.id}`)).status, 204); assert.equal((await set(id, { status: 'confirmed' })).status, 200); assert.deepEqual(await nights(), ['2038-01-10', '2038-01-11'])
  // came in by itself: cancelled here = can be undone; cancelled there = not
  await sql(`UPDATE platform_bookings SET "extId" = 'ext-undo', "extProvider" = 'ical' WHERE id = $1`, [id])
  assert.equal((await set(id, { status: 'cancelled' })).body.data.extFreed, true); const back = (await set(id, { status: 'confirmed' })).body.data; assert.deepEqual([back.status, back.extFreed], ['confirmed', false])
  await sql(`UPDATE platform_bookings SET status = 'cancelled' WHERE id = $1`, [id]); const no = await set(id, { status: 'confirmed' }); assert.equal(no.status, 400); assert.match(JSON.stringify(no.body), /cancelled on Airbnb itself/)
})

test('a booking from another site is a full booking: one in the reports and calendar, both halves stay the same', async () => {
  const B = '/api/v1/admin/bookings', U = '/api/v1/admin/platform-bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Site Farm', location: 'Sohna', code: 'FM088' })).body.data.id
  const body = x => ({ propertyId: p, bookingDate: '2039-01-01', platform: 'Airbnb', reference: 'HM77', commission: 1500, siteNotes: 'secret for staff', guestName: 'Full Guest', checkIn: '2039-02-10', checkInTime: '13:00', checkOut: '2039-02-12', checkOutTime: '11:00', visitors: 4, staying: 4, idType: 'Collect later', finalAmount: 9000, tokenAmount: 0,
    extras: [{ name: 'Bonfire', price: '₹500', qty: 1 }], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', upiId: 'farm@okaxis', rules: ['R'], ...x })
  const report = async () => (await a.get(`${U}/report?year=2039`)).body.data, dates = async () => (await a.get(`${B}/dates`)).body.data.filter(x => x.propertyId === p), full = async id => (await a.get(`${B}/${id}`)).body.data
  // an offline booking still needs phone and email; the commission has a limit
  assert.equal((await a.post(B).send(body({ platform: undefined, reference: undefined, commission: undefined, siteNotes: undefined }))).status, 400)
  assert.match((await a.post(B).send(body({ commission: 9001 }))).body.error, /commission/); assert.match((await a.post(B).send(body({ phone: '12' }))).body.error, /mobile/i)
  const r = await a.post(B).send(body()); assert.equal(r.status, 201, JSON.stringify(r.body)); const b = r.body.data.booking
  assert.deepEqual([b.platform, b.reference, b.commission, b.total, b.paid, b.balance], ['Airbnb', 'HM77', 1500, 9500, 9000, 500], 'paid there, only the bonfire is left')
  // once everywhere, with what the owner keeps
  assert.deepEqual((await report()).map(x => [x.id, x.kind, x.source, x.ref, x.amount, x.commission, x.received, x.extras, x.details.balance]), [[b.platformId, 'platform', 'Airbnb', 'HM77', 9500, 1500, 7500, 500, 500]])
  assert.deepEqual((await dates()).map(x => [x.id, x.kind]), [[b.platformId, 'platform']]); assert.equal((await a.get(`${B}/arrivals?from=2039-02-01`)).body.data.filter(x => x.propertyId === p).length, 1)
  assert.equal((await a.get(`${B}/due`)).body.data.find(x => x.id === b.id).balance, 500); assert.equal((await a.get(`${B}?search=HM77`)).body.data[0].id, b.id)
  // the guest reads the platform and the PDF link, never the commission or the notes
  const all = JSON.stringify(b.messages); assert.match(all, /Paid on Airbnb: ₹9,000/); assert.match(all, /HM77/); assert.match(all, /bookings\/pdf\//); assert.ok(!/1,500|secret/.test(all))
  assert.equal((await a.get(`${B}/${b.id}/pdf`)).headers['content-type'], 'application/pdf')
  const guestPage = JSON.stringify([(await request(app).get(`/api/v1/bookings/pay/${b.links.pay.split('/').pop()}`)).body, (await request(app).get(`/api/v1/bookings/ids/${b.links.ids.split('/').pop()}`)).body]); assert.match(guestPage, /Site Farm/); assert.ok(!/commission|siteNotes|secret|1500|7500/i.test(guestPage), 'the pages of the guest know nothing of it')
  // the same nights again: asked about first, and nothing half is left
  assert.equal((await a.post(B).send(body({ guestName: 'Second' }))).status, 409); assert.equal((await report()).length, 1)
  // a payment for the bonfire counts
  assert.equal((await a.post(`${B}/${b.id}/payments`).send({ amount: 500, date: '2026-12-01', mode: 'Cash' })).status, 201); assert.equal((await report())[0].received, 8000)
  // changed in the full booking → the calendar; changed by the site → the full booking
  const seenAt = (await full(b.id)).updatedAt, e = await a.put(`${B}/${b.id}`).send(body({ seenAt, checkOut: '2039-02-13', paymentStatus: 'Pay at the property', phone: '9876543210' })); assert.equal(e.status, 200, JSON.stringify(e.body))
  assert.deepEqual([e.body.data.balance, (await dates())[0].checkOut, (await dates())[0].platform.phone], [9000, '2039-02-13', '9876543210'])
  assert.match(e.body.data.messages.whatsapp, /• Final Amount: ₹9,000\n• Extra Amenities – Bonfire: ₹500\n• Total Amount: ₹9,500\n• Payment Received [^\n]*₹500\n• Final Amount to be Paid: \*₹9,000\*/); assert.ok(!/1,500|7,500|commission/i.test(JSON.stringify(e.body.data.messages)))
  assert.equal((await a.put(`${B}/${b.id}`).send(body({ seenAt }))).status, 400, 'an old form'); assert.match((await a.put(`${B}/${b.id}`).send({ ...body({ phone: '9876543210', email: 'x@y.in' }), platform: undefined, reference: undefined, commission: undefined, siteNotes: undefined })).body.error, /cannot be changed from offline/)
  await sql(`UPDATE platform_bookings SET "guestName" = 'New Name', "checkIn" = '2039-02-11', "updatedAt" = now() WHERE id = $1`, [b.platformId]); assert.deepEqual([(await full(b.id)).guestName, (await full(b.id)).checkIn], ['New Name', '2039-02-11'])
  // cancel, undo, no-show (up to the amount with extras) from the full booking
  const status = s => a.patch(`${B}/${b.id}/status`).send({ status: s }); assert.equal((await status('cancelled')).body.data.status, 'cancelled'); assert.equal((await dates()).length, 0); assert.equal((await status('confirmed')).body.data.status, 'confirmed'); assert.equal((await dates()).length, 1)
  await sql(`UPDATE platform_bookings SET "checkIn" = '2026-01-05', "checkOut" = '2026-01-06' WHERE id = $1`, [b.platformId]); assert.equal((await a.patch(`${B}/${b.id}/no-show`).send({ kept: 9501 })).status, 400); assert.equal((await a.patch(`${B}/${b.id}/no-show`).send({ kept: 9500 })).body.data.noShowKept, 9500); assert.equal((await a.patch(`${B}/${b.id}/no-show`).send({ kept: null })).body.data.noShowKept, null)
  assert.equal((await a.delete(`${B}/${b.id}`)).status, 204); assert.equal((await a.get(`${B}/${b.id}`)).status, 404); assert.equal((await sql('SELECT 1 FROM platform_bookings WHERE id = $1', [b.platformId])).rowCount, 0)
  // one that is only a platform row (a calendar link, or from before): opened once, also with two clicks at the same time
  const old = (await a.post(U).send({ propertyId: p, platform: 'Agoda', guestName: 'Old Row', checkIn: '2039-03-01', checkOut: '2039-03-02', amount: 0 })).body.data, two = await Promise.all([1, 2].map(() => a.post(`${U}/${old.id}/open`)))
  assert.equal(two[0].status, 200, JSON.stringify(two[0].body)); assert.equal(two[0].body.data.id, two[1].body.data.id); const o = await full(two[0].body.data.id)
  assert.deepEqual([o.platform, o.guestName, o.balance, o.checkInTime], ['Agoda', 'Old Row', 0, '13:00']); assert.ok(!/Price Breakdown|₹0/.test(JSON.stringify(o.messages)), 'no amount known: no price'); assert.ok(o.rules.length)
  assert.equal((await request(app).post(`${U}/${old.id}/open`)).status, 401)
  assert.equal((await a.delete(`${U}/${old.id}`)).status, 204); assert.equal((await full(o.id)), undefined)
})
