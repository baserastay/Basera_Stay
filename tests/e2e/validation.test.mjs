// Wrong values typed in the admin forms are stopped with a message, and what Google sees names the type as guests know it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const tab = (page, name) => page.locator('nav.adm-tabs button', { hasText: name }).first().click()

test('property form: letters stay out of number boxes; a wrong caretaker number is never saved', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(10_000)
  await uiLogin(page); await tab(page, 'Properties'); await page.getByRole('button', { name: /^Edit/ }).first().click()
  const f = l => page.getByLabel(l, { exact: true }), before = (await api.content()).version
  await f('Bedrooms').fill('3'); await f('Bedrooms').press('End'); await page.keyboard.type('a'); assert.equal(await f('Bedrooms').inputValue(), '3', 'a letter does not empty the box')
  for (const v of ['2.5', '-2', 'abc']) { await f('Bedrooms').fill(v); assert.equal(await f('Bedrooms').inputValue(), v, 'stays as typed, never another number'); await page.getByText(/whole number, for example 2|minus sign is not allowed/).first().waitFor() }
  await page.locator('button.hb-save').click(); await page.getByText(/Not saved — .*whole numbers/).first().waitFor(); await f('Bedrooms').fill('99999'); assert.equal(await f('Bedrooms').inputValue(), '100')
  const care = f('Caretaker number'); await care.fill('Ramesh 98765'); assert.equal((await care.inputValue()).trim(), '98765')
  await page.getByText('Enter a number with at least 10 digits.').waitFor()
  await page.locator('button.hb-save').click(); await page.getByText(/Not saved — .*Caretaker number/).first().waitFor()
  assert.equal((await api.content()).version, before, 'nothing was saved')
  await care.fill('98765 43210 / 91234 56789'); await f('Bedrooms').fill('4'); await page.locator('button.hb-save').click(); await page.getByText('Saved ✓').waitFor()
  assert.ok((await api.content()).properties.some(p => p.caretakerPhone === '98765 43210 / 91234 56789' && p.bedrooms === 4))
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('add property: clicking a label goes to its box and never changes the number', async () => {
  const page = await newPage(); page.setDefaultTimeout(10_000); await uiLogin(page); await tab(page, 'Properties'); await page.getByRole('button', { name: '+ Add New Property' }).first().click()
  for (const [id, text, one] of [['bedrooms', 'Bedrooms', 'bedroom'], ['bathrooms', 'Bathrooms', 'bathroom'], ['beds', 'Beds', 'bed']]) {
    const box = page.locator(`#wz-${id}`); await box.fill('3'); await page.locator(`label[for=wz-${id}]`).click({ position: { x: 10, y: 8 } })
    assert.equal(await box.inputValue(), '3', text); assert.ok(await box.evaluate(e => e === document.activeElement), text)
    await page.getByRole('button', { name: `One ${one} more`, exact: true }).click(); assert.equal(await box.inputValue(), '4'); await page.getByRole('button', { name: `One ${one} less`, exact: true }).click(); assert.equal(await box.inputValue(), '3')
  }
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('review rating and contact numbers take numbers only', async () => {
  const api = await adminApi(); await api.saveContent(c => { if (!c.reviews.items.length) c.reviews.items = [{ id: 1, source: 'Google', reviewer: 'Asha', reviewText: 'Good', rating: 4, image: '', photos: [] }]; if (!c.contact.phones.length) c.contact.phones = [{ number: '+91 98765 43210', whatsapp: '919876543210' }] })
  const page = await newPage(); page.setDefaultTimeout(10_000); await uiLogin(page)
  await tab(page, 'What Our Guests Say'); const r = page.getByLabel('Rating (1–5)').first()
  for (const [typed, want] of [['abc', ''], ['3x', '3'], ['9', ''], ['-2', '2']]) { await r.fill(typed); assert.equal(await r.inputValue(), want, typed) }
  await r.fill(''); await r.blur(); assert.equal(await r.inputValue(), '2', 'left empty: the last rating comes back')
  await tab(page, 'Send Us'); await page.getByRole('button', { name: 'Continue without saving' }).click(); const n = page.getByLabel('Phone 1: number shown to guests'); await n.fill('call +91 98765-43210'); assert.equal((await n.inputValue()).trim(), '+91 98765-43210')
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('booking form: caretaker number and payment date are checked; an old copy never overwrites a new payment', async () => {
  const api = await adminApi(), p = (await api.content()).properties.find(x => !x.roomTypes?.length)
  const made = await api.post('/api/v1/admin/bookings', { propertyId: p.id, bookingDate: isoDay(0), guestName: 'Old Copy', phone: '9876543210', email: 'o@example.test', checkIn: isoDay(300), checkInTime: '13:00', checkOut: isoDay(301), checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 10000, tokenAmount: 1000, extras: [], wifiName: 'w', wifiPassword: 'p', caretakerName: 'c', caretakerPhone: '9876543210', rules: ['r'] })
  assert.equal(made.status, 201, JSON.stringify(made.body)); const id = made.body.data.booking.id
  const page = await newPage(); page.setDefaultTimeout(10_000); await uiLogin(page); await tab(page, 'Bookings')
  await page.getByText('Old Copy').first().click(); await page.getByRole('button', { name: /^Edit/ }).first().click()
  const f = l => page.getByLabel(l, { exact: true }), save = () => page.locator('main form button[type=submit], main form button.ab-primary').last().click()
  await f('Caretaker number *').fill('abc'); assert.equal(await f('Caretaker number *').inputValue(), ''); await f('Caretaker number *').fill('98765'); await save()
  await page.getByText(/Caretaker number: enter a number with at least 10 digits/).first().waitFor(); await f('Caretaker number *').fill('9876543210')
  await page.getByRole('button', { name: '+ Add payment' }).click(); const pay = page.getByRole('group', { name: 'Payment 1' }); await pay.getByLabel('Amount (₹)').fill('100'); await pay.getByLabel('Date').fill(isoDay(5)); await save()
  await page.getByText(/payment date is in the future/).first().waitFor(); await pay.getByLabel('Date').fill(isoDay(0))
  assert.equal((await api.post(`/api/v1/admin/bookings/${id}/payments`, { amount: 500, date: isoDay(0), mode: 'Cash' })).status, 201) // someone else, meanwhile
  await save(); await page.getByText(/changed by someone else/).first().waitFor()
  assert.equal((await api.get(`/api/v1/admin/bookings/${id}`)).body.data.paid, 1500, 'the other payment is still there')
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('Google title and description: the type guests know, never the stored code; no id twice on the stays page', async () => {
  const api = await adminApi()
  await api.saveContent(c => {
    const extra = c.stayTypes.extra ?? []; if (!extra.some(e => e.id === 'tag:hotel')) c.stayTypes.extra = [...extra, { id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🏨', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }]
    Object.assign(c.properties[0], { propertyType: 'tag:hotel', title: 'Rose Stay', code: '' }); Object.assign(c.properties[1], { propertyType: 'Hotel', title: 'Lily Flat', code: '' })
  })
  const { properties: [h, b], stayTypes } = await api.content()
  for (const [p, word] of [[h, 'Hotel'], [b, stayTypes.hotel?.one || 'Airbnb']]) {
    const html = await (await fetch(`${BASE}/property/${p.id}`)).text(), head = [html.match(/<title>(.*?)<\/title>/)[1], html.match(/name="description" content="(.*?)"/)[1]]
    for (const t of head) { assert.ok(!t.includes('tag:'), t); assert.match(t, new RegExp(word, 'i')) }
  }
  const page = await newPage(); await page.goto(`${BASE}/farmhouses-in-gurgaon`)
  assert.deepEqual(await page.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return ids.filter((x, i) => ids.indexOf(x) !== i) }), [])
  await page.context().close()
})
