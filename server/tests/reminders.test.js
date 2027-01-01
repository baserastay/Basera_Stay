// Bookings by the day they were made, and reminders to pay the balance.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-reminders-'))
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
    NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'b'.repeat(48), UPLOAD_DIR: uploadDir, CORS_ORIGINS: 'http://site.test',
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

test('bookings by the day they were made; reminders to pay: who, what they say, sent and noted', async () => {
  const B = '/api/v1/admin/bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Reminder Farm' })).body.data.id
  const make = async x => { const r = await a.post(B).send(body({ propertyId: p, allowOverlap: true, upiId: 'pay@okaxis', upiName: 'Basera Stay', extras: [], ...x })); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  const b = await make({ guestName: 'Owes Money', bookingDate: '2029-03-31', moreEmails: ['cc@site.test'] }), paid = await make({ guestName: 'Paid All', bookingDate: '2029-03-02', tokenAmount: 20000 }), off = await make({ guestName: 'Cancelled One', bookingDate: '2029-04-01' })
  const over = await make({ guestName: 'Stay Over', bookingDate: '2020-01-01', checkIn: '2020-01-05', checkOut: '2020-01-06' }), noUpi = await make({ guestName: 'No Upi', upiId: '', upiName: '' })
  await a.patch(`${B}/${off.id}/status`).send({ status: 'cancelled' })
  // made in the month, whenever the stay is; an online booking counts on the day it came in (India)
  const made = async m => (await a.get(`/api/v1/admin/platform-bookings/booked?month=${m}`)).body.data
  assert.deepEqual((await made('2029-03')).map(x => [x.guestName, x.bookedOn]), [['Owes Money', '2029-03-31'], ['Paid All', '2029-03-02']]); assert.deepEqual((await made('2029-04')).map(x => x.status), ['cancelled'])
  const online = await a.post('/api/v1/admin/platform-bookings').send({ propertyId: p, platform: 'Airbnb', guestName: 'Online Guest', checkIn: '2031-01-01', checkOut: '2031-01-02', amount: 9000, commission: 900, allowOverlap: true }); assert.equal(online.status, 201, JSON.stringify(online.body))
  const { indiaToday } = await import('../src/utils/dates.js'), now = indiaToday(); assert.equal((await made(now.slice(0, 7))).find(x => x.guestName === 'Online Guest').bookedOn, now)
  for (const bad of ['2029-13', '2029', '']) assert.equal((await a.get(`/api/v1/admin/platform-bookings/booked?month=${bad}`)).status, 400)
  // who still has to pay
  const due = async () => (await a.get(`${B}/due`)).body.data.filter(x => x.propertyId === p), one = async id => (await due()).find(x => x.id === id)
  assert.deepEqual((await due()).map(x => x.guestName), ['Stay Over', 'Owes Money', 'No Upi']); const d = await one(b.id); assert.deepEqual([d.balance, d.paid, d.total, d.remindedAt, d.upi], [15000, 5000, 20000, null, true])
  assert.ok(!JSON.stringify(await due()).match(/123456789012|pdfToken|idToken|aadhaar/)); assert.equal(d.money.link, b.links.pay); assert.equal(d.money.upi, 'pay@okaxis (Basera Stay)'); assert.deepEqual([d.money.total, d.money.token, d.money.balance], [20000, 5000, 15000]); assert.deepEqual(d.money.price.at(-1), ['Remaining Balance', '₹15,000'])
  const o = await one(over.id); assert.equal(o.money.link, '', 'the payment page is closed 7 days after the stay'); assert.match(o.money.upi, /pay@okaxis/); const n = await one(noUpi.id); assert.equal(n.upi, false); assert.deepEqual([n.money.link, n.money.upi], ['', ''])
  // email: sent now, To and CC, without PDF; the booking itself is not changed by it
  const was = mails.length, before = (await a.get(`${B}/${b.id}`)).body.data
  assert.deepEqual((await a.post(`${B}/${b.id}/reminder/email`)).body.data, { sent: true, to: 'guest@site.test', cc: ['cc@site.test'], refused: [] }); assert.equal(mails.length, was + 1); assert.ok(!/application\/pdf/.test(mails.at(-1))); assert.match(mails.at(-1), /^Cc: cc@site\.test\r$/m)
  const after = (await a.get(`${B}/${b.id}`)).body.data; assert.equal(after.updatedAt, before.updatedAt); assert.equal(after.emailedAt, null, 'not the booking email'); assert.deepEqual([(await one(b.id)).remindedVia, !!(await one(b.id)).remindedAt], ['email', true])
  // WhatsApp: only noted
  assert.equal((await a.post(`${B}/${noUpi.id}/reminder/whatsapp`)).status, 200); assert.equal((await one(noUpi.id)).remindedVia, 'whatsapp'); assert.equal(mails.length, was + 1)
  for (const x of [paid, off]) for (const via of ['email', 'whatsapp']) assert.equal((await a.post(`${B}/${x.id}/reminder/${via}`)).status, 400)
  assert.equal((await a.post(`${B}/${b.id}/reminder/sms`)).status, 400); assert.equal(mails.length, was + 1); assert.equal((await request(app).get(`${B}/due`)).status, 401)
  const { reminderMessages } = await import('../src/modules/bookings/booking.messages.js'); assert.ok(!reminderMessages({ ...before, guestName: '<img src=x>' }, { pay: '', upiId: '' }).email.body.includes('<img src=x'))
})

test('check-ins from a day on, details noted as sent, guest details of a property: saved, checked, never public', async () => {
  const B = '/api/v1/admin/bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Arrival Farm' })).body.data.id
  const make = async x => { const r = await a.post(B).send(body({ propertyId: p, upiId: 'pay@okaxis', extras: [], ...x })); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  const one = await make({ guestName: 'Comes First', checkIn: '2033-02-01', checkOut: '2033-02-02', morePhones: ['98111 11111'] }), paid = await make({ guestName: 'Paid Guest', checkIn: '2033-02-05', checkOut: '2033-02-06', tokenAmount: 20000 }), off = await make({ guestName: 'Off Guest', checkIn: '2033-02-10', checkOut: '2033-02-11' })
  await a.patch(`${B}/${off.id}/status`).send({ status: 'cancelled' })
  const site = (await a.post('/api/v1/admin/platform-bookings').send({ propertyId: p, platform: 'Airbnb', guestName: 'Site Guest', phone: '9800000001', guests: 4, checkIn: '2033-02-03', checkOut: '2033-02-04', amount: 9000, commission: 900, paymentStatus: 'Pay at the property' })).body.data
  const list = async from => (await a.get(`${B}/arrivals?from=${from}`)).body.data.filter(b => b.propertyId === p)
  const all = await list('2033-02-01'); assert.deepEqual(all.map(b => b.guestName), ['Comes First', 'Site Guest', 'Paid Guest'])
  assert.equal(all[0].balance, 15000); assert.equal(all[0].money.balance, 15000); assert.deepEqual(all[0].morePhones, ['98111 11111']); assert.equal(all[2].money.balance, 0); assert.equal(all[1].money, null); assert.equal(all[1].phone, '9800000001'); assert.equal(all[1].details.paymentStatus, 'Pay at the property'); assert.ok(!JSON.stringify(all).includes('1234'), 'no ID number')
  assert.deepEqual((await list('2033-02-02')).map(b => b.guestName), ['Site Guest', 'Paid Guest']); assert.equal((await a.get(`${B}/arrivals?from=soon`)).status, 400)
  assert.equal((await a.post(`${B}/${one.id}/details-sent`)).status, 200); assert.equal((await a.post(`/api/v1/admin/platform-bookings/${site.id}/details-sent`)).status, 200); assert.equal((await a.post(`${B}/${site.id}/details-sent`)).status, 404)
  const after = await list('2033-02-01'); assert.ok(after[0].detailsSentAt && after[1].detailsSentAt && !after[2].detailsSentAt)
  // "Mark as sent": only after the chat was opened, can be undone, starts again when the chat is opened again
  const S = '/api/v1/admin/platform-bookings', mark = (url, id, what, sent = true) => a.patch(`${url}/${id}/sent`).send({ what, sent }), row = async n => (await list('2033-02-01')).find(b => b.guestName === n)
  assert.deepEqual([after[0].detailsDoneAt, after[0].remindedDoneAt], [null, null]); assert.equal((await mark(B, paid.id, 'details')).status, 400, 'never opened'); assert.equal((await mark(B, one.id, 'reminder')).status, 400)
  const changed = (await a.get(`${B}/${one.id}`)).body.data.updatedAt; assert.equal((await mark(B, one.id, 'details')).status, 200); assert.equal((await mark(S, site.id, 'details')).status, 200); assert.ok((await row('Comes First')).detailsDoneAt && (await row('Site Guest')).detailsDoneAt); assert.equal((await a.get(`${B}/${one.id}`)).body.data.updatedAt, changed, 'no change of the booking')
  assert.equal((await mark(B, one.id, 'details', false)).status, 200); assert.equal((await row('Comes First')).detailsDoneAt, null); assert.ok((await row('Comes First')).detailsSentAt)
  await a.post(`${B}/${one.id}/reminder/whatsapp`); assert.equal((await mark(B, one.id, 'reminder')).status, 200); assert.ok((await row('Comes First')).remindedDoneAt); assert.ok((await a.get(`${B}/due`)).body.data.find(b => b.id === one.id).remindedDoneAt)
  await a.post(`${B}/${one.id}/reminder/whatsapp`); assert.equal((await row('Comes First')).remindedDoneAt, null, 'opened again: not sent yet')
  assert.deepEqual([(await mark(S, site.id, 'reminder')).status, (await mark(B, site.id, 'details')).status, (await mark(B, one.id, 'other')).status, (await request(app).patch(`${B}/${one.id}/sent`).send({ what: 'details', sent: true })).status], [400, 404, 400, 401])
  // another check-in day: the guest has the wrong day now, so the details count as not sent
  const { id: _i, ...stay } = { id: 1, propertyId: p, platform: 'Airbnb', guestName: 'Site Guest', phone: '9800000001', guests: 4, checkIn: '2033-02-08', checkOut: '2033-02-09', amount: 9000, commission: 900 }; assert.equal((await a.put(`/api/v1/admin/platform-bookings/${site.id}`).send(stay)).status, 200)
  assert.equal((await list('2033-02-01')).find(b => b.guestName === 'Site Guest').detailsSentAt, null); assert.equal((await row('Site Guest')).detailsDoneAt, null)
  // details of the property
  const stayInfo = { address: 'Plot No. 7A', mapUrl: 'https://share.google/abc', speaker: 'Aravali Music Box', note: '' }, put = (id, x) => a.put(`${B}/stay-details/${id}`).send(x)
  const r = await put(p, { wifiName: 'SecretNet', stayInfo }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.data.fields.wifiName, 'SecretNet'); assert.equal(Number(r.body.data.version), Number(r.body.data.from) + 1)
  const mine = async () => (await a.get('/api/content')).body.properties.find(x => x.id === p)
  assert.deepEqual((await mine()).stayInfo, stayInfo); assert.equal((await mine()).caretakerName, 'Ramesh', 'what was not sent stays')
  assert.equal((await put(p, { stayInfo: { ...stayInfo, mapUrl: 'javascript:alert(1)' } })).status, 400); assert.equal((await put(p, { caretakerPhone: '12' })).status, 400); assert.equal((await put(p, { title: 'x' })).status, 400); assert.equal((await put('99999', { stayInfo })).status, 404)
  // a page opened before this field existed saves everything without it: it stays
  const c = (await a.get('/api/content')).body; c.properties.forEach(x => { delete x.stayInfo }); const s = await a.put('/api/content').send(c); assert.equal(s.status, 200, JSON.stringify(s.body)); assert.deepEqual((await mine()).stayInfo, stayInfo)
  const visitor = await request(app).get('/api/content'), text = JSON.stringify(visitor.body); assert.ok(visitor.body.properties.some(x => x.id === p)); assert.ok(!/stayInfo|SecretNet|Aravali Music Box|share\.google/.test(text))
  assert.equal((await request(app).get(`${B}/arrivals?from=2033-02-01`)).status, 401); assert.equal((await request(app).put(`${B}/stay-details/${p}`).send({ stayInfo })).status, 401)
  assert.ok(paid.id)
})

test("the owner's own QR picture: payment page, reminder email, never public, never with another UPI", async () => {
  const B = '/api/v1/admin/bookings', P = '/api/v1/admin/properties', qr = '/uploads/qr-test.webp', p = (await a.post(P).send({ title: 'QR Farm' })).body.data.id
  const set = async x => { const c = (await a.get('/api/content')).body; Object.assign(c.properties.find(z => z.id === p), x); const r = await a.put('/api/content').send(c); assert.equal(r.status, 200, JSON.stringify(r.body)) }
  const make = async x => { const r = await a.post(B).send(body({ propertyId: p, extras: [], ...x })); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  const pay = async b => (await request(app).get(`/api/v1/bookings/pay/${b.links.pay.split('/').pop()}`)).body.data, due = async b => (await a.get(`${B}/due`)).body.data.find(x => x.id === b.id)
  await set({ upiQr: qr })
  const only = await make({ guestName: 'Qr Only', upiId: '', checkIn: '2034-02-01', checkOut: '2034-02-02' }), d = await pay(only)
  assert.deepEqual([d.state, d.qr, d.ownQr, d.link, d.upiId], ['due', qr, true, '', '']); const o = await due(only); assert.deepEqual([o.upi, o.money.qr, o.money.link, o.money.upi], [true, qr, only.links.pay, ''])
  const n = mails.length; assert.equal((await a.post(`${B}/${only.id}/reminder/email`)).body.data.sent, true); assert.equal(mails.length, n + 1); assert.match(mails.at(-1).replace(/=\r\n/g, ''), /qr-test\.webp/)
  assert.equal((await a.get(`${B}/${only.id}/pdf`)).status, 200)
  const other = await make({ guestName: 'Other Upi', upiId: 'someone@okaxis', checkIn: '2034-02-05', checkOut: '2034-02-06' }), e = await pay(other); assert.equal(e.ownQr, false); assert.match(e.qr, /^data:image/); const u = (await due(other)).money.qr; assert.match(u, /\/qr\.png$/)
  const png = await request(app).get(u); assert.deepEqual([png.status, png.headers['content-type']], [200, 'image/png'])
  const red = await request(app).get(`/api/v1/bookings/pay/${only.links.pay.split('/').pop()}/qr.png`); assert.equal(red.status, 302); assert.match(red.headers.location, /qr-test\.webp$/)
  assert.match((await a.get(`${B}/${other.id}`)).body.data.messages.emailHtml, /qr\.png/)
  const num = await make({ guestName: 'Upi Number', upiId: '9876543210', checkIn: '2034-02-11', checkOut: '2034-02-12' }); assert.equal((await due(num)).money.qr, ''); assert.equal((await request(app).get(`/api/v1/bookings/pay/${num.links.pay.split('/').pop()}/qr.png`)).status, 404)
  assert.ok(!JSON.stringify((await request(app).get('/api/content')).body).includes('qr-test'), 'not public')
  // the account of the property changes with a booking: the old picture goes
  await set({ upiId: 'old@okaxis' }); await make({ guestName: 'New Account', upiId: 'new@okaxis', keepUpi: true, checkIn: '2034-02-08', checkOut: '2034-02-09' })
  const now = (await a.get('/api/content')).body.properties.find(x => x.id === p); assert.deepEqual([now.upiId, now.upiQr], ['new@okaxis', ''])
})

test('messages to guests: added, changed, deleted, back to the original', async () => {
  const M = '/api/v1/admin/bookings/messages', list = async () => (await a.get(M)).body.data; assert.deepEqual(await list(), [])
  const r = await a.post(M).send({ name: ' Check-out ', text: ' Bye {Guest name} ' }); assert.equal(r.status, 201, JSON.stringify(r.body)); const { id } = r.body.data; assert.deepEqual(await list(), [{ id, name: 'Check-out', text: 'Bye {Guest name}' }])
  for (const bad of [{ name: 'CHECK-OUT', text: 'x' }, { name: 'payment Reminder', text: 'x' }, { name: '', text: 'x' }, { name: 'x', text: ' ' }, { name: 'x', text: 'y'.repeat(3001) }, { name: 'x', text: 'y', id: 'z' }]) assert.equal((await a.post(M).send(bad)).status, 400)
  assert.equal((await a.put(`${M}/${id}`).send({ name: 'Check-out', text: 'New' })).status, 200); assert.equal((await a.put(`${M}/payment`).send({ name: 'Payment reminder', text: 'Pay {Balance}' })).status, 200); assert.equal((await list()).length, 2); assert.equal((await list())[0].text, 'New')
  assert.equal((await a.put(`${M}/other`).send({ name: 'q', text: 'x' })).status, 400); assert.equal((await a.delete(`${M}/${id}`)).status, 204); assert.equal((await a.put(`${M}/${id}`).send({ name: 'q', text: 'x' })).status, 404)
  assert.equal((await a.delete(`${M}/payment`)).status, 204); assert.deepEqual(await list(), []); assert.equal((await request(app).get(M)).status, 401)
  const many = []; for (let i = 0; i < 21; i++) many.push((await a.post(M).send({ name: `m${i}`, text: 'x' })).status)
  assert.deepEqual([many.filter(x => x === 201).length, many.at(-1)], [20, 400])
})

test('guest of another site: stay details by email, nothing about money; refused when it makes no sense', async () => {
  const S = '/api/v1/admin/platform-bookings', p = (await a.post('/api/v1/admin/properties').send({ title: 'Mail Farm – Basera', location: 'Sohna', code: 'FM077', houseRules: ['Music off at 10'], caretakerName: 'Ramesh', caretakerPhone: '90000 00009', wifiName: 'Farm', wifiPassword: 'pool-1', upiId: 'pay@okaxis', stayInfo: { address: 'Plot 7', speaker: 'JBL <Box>', note: 'Gate closes at 11', mapUrl: 'https://maps.app.goo.gl/own' } })).body.data.id
  const make = async x => { const r = await a.post(S).send({ propertyId: p, platform: 'Airbnb', guestName: 'Site Guest', email: 'relay@guest.test', reference: 'HM123', guests: 4, checkIn: '2034-02-03', checkOut: '2034-02-05', amount: 9100, commission: 910, allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data }
  const b = await make({}), n = mails.length, row = async id => (await a.get(`/api/v1/admin/bookings/arrivals?from=2020-01-01`)).body.data.find(x => x.id === id)
  // rules to choose from: what the guest owes is settled on the other site, so that one starts unticked
  const { rules } = (await a.get(`${S}/${b.id}/email`)).body.data; assert.deepEqual(rules.find(r => /final amount/i.test(r.text))?.on, false); assert.deepEqual(rules.filter(r => /Music|vomiting/.test(r.text)).map(r => r.on), [true, true])
  const add = { rules: ['Music off at 10 <b>', 'No pets'], note: 'Check-in from 1 PM\nCall before you come' }, page = { text: (await a.post(`${S}/${b.id}/email/preview`).send(add)).body.data.html }; assert.equal(mails.length, n, 'looking sends nothing')
  for (const x of ['Music off at 10 &#60;b&#62;', 'No pets', 'Gate closes at 11<br><br>Check-in from 1 PM<br>Call before you come']) assert.ok(page.text.includes(x), x)
  const plain = (await a.post(`${S}/${b.id}/email/preview`)).body.data.html; assert.ok(!/>Rules</.test(plain)); assert.equal((await a.post(`${S}/${b.id}/email/preview`).send({ note: 'x'.repeat(2001) })).status, 400)
  for (const x of ['Site Guest', 'Mail Farm', '3 February 2034', '5 February 2034', 'HM123', 'Plot 7', 'Ramesh, 90000 00009', 'pool-1', 'JBL &#60;Box&#62;', 'Gate closes at 11', 'https://maps.app.goo.gl/own', 'relay@guest.test']) assert.ok(page.text.includes(x), x)
  assert.ok(!/₹|9,?100|910\b|pay@okaxis|UPI|guest-id|Attached|undefined|null/.test(page.text.replace(/data:image[^"]+/g, '')), 'no money, PDF or ID link')
  assert.equal((await row(b.id)).details.emailedAt, null)
  assert.deepEqual((await a.post(`${S}/${b.id}/email`).send(add)).body.data, { sent: true, to: 'relay@guest.test', cc: [], refused: [] }); assert.equal(mails.length, n + 1); assert.ok(!/application\/pdf/.test(mails.at(-1))); assert.match(mails.at(-1), /No pets/)
  assert.ok((await row(b.id)).details.emailedAt); assert.equal(+new Date((await a.get(`${S}/of/${p}`)).body.data.find(x => x.id === b.id).details.updatedAt), +new Date(b.updatedAt), 'the booking is not changed by it')
  // other dates: the details have to go again
  const { id: _i, ...now } = b; assert.equal((await a.put(`${S}/${b.id}`).send({ ...Object.fromEntries(['propertyId', 'platform', 'guestName', 'email', 'reference', 'guests', 'amount', 'commission'].map(k => [k, now[k]])), checkIn: '2034-02-04', checkOut: '2034-02-05', allowOverlap: true })).status, 200); assert.equal((await row(b.id)).details.emailedAt, null)
  const m = mails.length, no = async (x, why) => { const r = await a.post(`${S}/${x.id}/email`); assert.equal(r.status, 400); assert.match(r.body.message ?? r.body.error, why) }
  await no(await make({ email: '' }), /no email address/); await no(await make({ checkIn: '2020-01-01', checkOut: '2020-01-02' }), /stay is over/)
  const off = await make({}); await a.patch(`${S}/${off.id}/status`).send({ status: 'cancelled' }); await no(off, /closed/); assert.equal(mails.length, m)
  assert.equal((await request(app).post(`${S}/${b.id}/email`)).status, 401); assert.equal((await request(app).get(`${S}/${b.id}/email`)).status, 401)
})
