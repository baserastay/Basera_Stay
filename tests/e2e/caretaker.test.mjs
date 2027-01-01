// Booking page → "Message for caretaker": dates, times, stay, money to take, extras, UPI and QR code, in Hindi and English.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)

test('message for the caretaker: Hindi and English, nothing to pay, no number', async () => {
  const api = await adminApi(), p = (await api.content()).properties[0]
  const make = async x => { const r = await api.post('/api/v1/admin/bookings', { propertyId: p.id, bookingDate: '2026-12-01', guestName: 'Asha *Verma*', phone: '9876543210', email: 'a@example.test', checkIn: '2035-01-10', checkInTime: '13:00', checkOut: '2035-01-12', checkOutTime: '11:30', visitors: 4, staying: 4, idType: 'Collect later', finalAmount: 20000, tokenAmount: 5000, extras: [{ name: 'Bonfire', price: '₹1,500', time: '7 PM to 12 AM', qty: 2 }, { name: 'Barbecue', price: '₹900', time: '' }], wifiName: 'Net', wifiPassword: 'pass1234', caretakerName: 'Ramesh', caretakerPhone: '90000 00009 / 98111 22222', rules: ['Be nice'], upiId: 'pay@okaxis', upiName: 'Basera', allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  const b = await make({}); await make({ guestName: 'Paid Guest', tokenAmount: 20000, extras: [], checkIn: '2035-02-10', checkOut: '2035-02-11', caretakerName: 'Demo Caretaker', caretakerPhone: '0000000000' })
  await make({ guestName: 'No Upi', upiId: '', upiName: '', checkIn: '2035-03-10', checkOut: '2035-03-11' })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  const open = async name => { await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByLabel('Search bookings').fill(name); await page.getByRole('group', { name: 'Bookings found' }).getByRole('button', { name: new RegExp(name) }).click() }
  const box = page.getByRole('region', { name: 'Message for caretaker' }), send = box.getByRole('link', { name: 'Send to caretaker (Ramesh)' }), said = async l => new URL(await l.getAttribute('href')).searchParams
  await open('Asha'); await send.waitFor()
  // Hindi first
  const hi = await said(send); assert.equal(hi.get('phone'), '919000000009'); assert.equal((await said(box.getByRole('link', { name: 'Caretaker on 98111 22222' }))).get('phone'), '919811122222')
  const qr = /https?:\S+$/.exec(hi.get('text'))[0], img = await page.request.get(qr); assert.equal(img.status(), 200); assert.match(img.headers()['content-type'], /^image\//)
  assert.equal(hi.get('text'), [`🏡 *${b.propertyCode} – ${p.title}*\n👤 मेहमान: *Asha Verma*\n📞 मेहमान का नंबर: 9876543210`, '🟢 *चेक-इन (मेहमान आएँगे)*\n📅 बुधवार, 10 जनवरी 2035\n⏰ दोपहर 1 बजे', '🔴 *चेक-आउट (मेहमान जाएँगे)*\n📅 शुक्रवार, 12 जनवरी 2035\n⏰ सुबह 11:30 बजे', '🌙 *कितने दिन रुकेंगे*\n2 रात', '🎁 *अलग से सुविधाएँ*\n• बोनफ़ायर (आग जलाना) × 2 – शाम 7 बजे से रात 12 बजे तक', '💰 *मेहमान से पैसे लेने हैं*\n👉 *₹18,000*', '📲 *UPI से पैसे लेने के लिए*\npay@okaxis\nनाम: Basera', `📷 *QR कोड – खोलकर मेहमान को दिखाएँ*\n${qr}`].join('\n\n'))
  if (process.env.STRICT_SHOT) await box.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ct-hi.png') })
  await box.getByRole('button', { name: 'English' }).click(); const en = (await said(send)).get('text')
  for (const x of ['Guest: *Asha Verma*\n📞 Guest number: 9876543210', 'Wednesday, 10 January 2035\n⏰ 1:00 PM', 'Friday, 12 January 2035\n⏰ 11:30 AM', '2 nights', '• Bonfire × 2 – 7 PM to 12 AM', '*₹18,000*', 'pay@okaxis\nName: Basera', qr]) assert.ok(en.includes(x), x)
  assert.ok(!/[\u0900-\u097F]|Barbecue|undefined/.test(en), 'only English; no amenity that was not taken')
  if (process.env.STRICT_SHOT) await box.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ct-en.png') })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t } } })); await box.getByRole('button', { name: 'Copy caretaker message' }).click(); await box.getByText('Message copied.').waitFor(); assert.equal(await page.evaluate(() => window.__copied), en)
  // only UPI / QR: both, or one of them, as in the booking
  const only = box.getByRole('button', { name: 'UPI / QR only' }), msg = async () => (await said(send)).get('text')
  await only.click(); assert.equal(await msg(), `📲 *UPI for payment*\npay@okaxis\nName: Basera\n\n📷 *QR code – open it and show the guest*\n${qr}`)
  if (process.env.STRICT_SHOT) await box.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ct-pay.png') })
  await box.getByLabel('Send QR code').uncheck(); assert.ok(!(await msg()).includes(qr)); assert.equal(await box.getByRole('button', { name: 'Copy QR' }).count(), 0)
  await box.getByLabel('Send UPI ID').uncheck(); await box.getByText('Choose the UPI ID, the QR code or both.').waitFor(); assert.equal(await send.count(), 0)
  await box.getByLabel('Send QR code').check(); assert.ok((await msg()).includes(qr) && !(await msg()).includes('pay@okaxis'))
  assert.ok(await box.getByRole('img', { name: 'QR code for payment' }).evaluate(async i => { await i.decode(); return i.naturalWidth > 0 }), 'the QR picture shows')
  await only.click(); assert.equal(await msg(), en, 'the whole message again')
  // paid in full, demo caretaker: no money, UPI or QR, and it says that the number is missing. The language stays
  await page.reload(); await open('Paid Guest'); await box.getByText('No caretaker number in this booking').waitFor(); assert.equal(await box.getByRole('link').count(), 0)
  assert.equal(await only.count(), 0, 'nothing to pay')
  const paid = await box.getByLabel('Caretaker message', { exact: true }).innerText(); assert.match(paid, /1 night\n[\s\S]*Extra amenities\nNone[\s\S]*Fully paid\nDo not take any money/); assert.ok(!/UPI|QR|₹/.test(paid))
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone')
  // a booking without UPI: says so
  await page.setViewportSize({ width: 1366, height: 900 }); await page.reload(); await open('No Upi'); await page.setViewportSize({ width: 390, height: 844 }); await only.click(); await box.getByText('This booking has no UPI and no QR code').waitFor(); assert.equal(await send.count(), 0); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(page.errors, [])
})
