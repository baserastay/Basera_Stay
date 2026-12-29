// The steps of the QA report of 26 Dec 2026: a wrong value is never changed into another one or saved, it gets a message.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const tab = (page, name) => page.locator('nav.adm-tabs button', { hasText: name }).first().click()
const open = async name => { const page = await newPage(); page.setDefaultTimeout(10_000); await uiLogin(page); await tab(page, name); return page }
const saveAll = page => page.locator('button.hb-save').click()

test('new booking: decimals and minus signs, blank names, short numbers, too many guests and the ID', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM') && /15/.test(p.guests)), count = async () => (await api.get('/api/v1/admin/bookings')).body.meta.total, before = await count()
  const page = await open('Bookings'); await page.getByRole('button', { name: /New booking/ }).first().click()
  const f = l => page.getByLabel(l, { exact: true }), save = () => page.locator('main form button[type=submit], main form button.ab-primary').last().click(), says = re => page.getByText(re).first().waitFor()
  await f('Property name and code *').selectOption(farm.id)
  const good = [['Guest name *', 'Asha Qa'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'qa@example.test'], ['Aadhaar number *', '123456789012'], ['Check-in date *', isoDay(200)], ['Check-out date *', isoDay(201)], ['People coming *', '4'], ['People staying *', '4'], ['Final amount (₹) *', '20000'], ['Token amount received (₹) *', '5000'], ['Wi-Fi name *', 'w'], ['Wi-Fi password *', 'p'], ['Caretaker name *', 'c'], ['Caretaker number *', '9876543210']]
  for (const [l, v] of good) await f(l).fill(v)
  for (const [label, bad, kept, message, ok] of [
    ['Final amount (₹) *', '1500.50', '1500.50', /whole rupees, without paise/, '20000'], ['Final amount (₹) *', '-500', '-500', /minus sign is not allowed/, '20000'], ['Token amount received (₹) *', '100.5', '100.5', /whole rupees, without paise/, '5000'],
    ['People coming *', '2.5', '2.5', /whole number/, '4'], ['People coming *', '500', '500', /at most 15 guests/, '4'], ['People coming *', '0', '0', /cannot be more than people coming|At least 1 person/, '4'],
    ['Guest name *', '     ', '     ', /guest name in letters/, 'Asha Qa'], ['Guest name *', '12345', '12345', /guest name in letters/, 'Asha Qa'], ['Mobile number (WhatsApp) *', '123', '123', /at least 10 digits/, '9876543210'], ['Aadhaar number *', '000000000000', '0000 0000 0000', /real Aadhaar/, '123456789012']]) {
    await f(label).fill(bad); assert.equal(await f(label).inputValue(), kept, label); await save(); await says(message); assert.equal(await count(), before, `${label} ${bad}: nothing is saved`); await f(label).fill(ok)
  }
  await f('Final amount (₹) *').fill('₹ 20,000'); assert.equal(await f('Final amount (₹) *').inputValue(), '20000', 'commas are fine')
  await f('ID type').selectOption('Passport'); await f('Passport number *').fill('n1234567'); await f('ID type').selectOption('Collect later'); assert.equal(await page.getByLabel(/Aadhaar number|Passport number/).count(), 0)
  await save(); await page.getByText('Not given yet. Click Edit to add it.').waitFor(); assert.equal(await count(), before + 1)
  // a payment in the saved booking
  await f('Amount received (₹)').fill('1500.50'); await page.getByRole('button', { name: 'Add payment', exact: true }).click(); await says(/whole rupees, without paise/); assert.equal(await f('Amount received (₹)').inputValue(), '1500.50')
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('platform booking, expense and diesel: the same rules; a date far away asks first', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM') && /15/.test(p.guests))
  const own = await api.post('/api/v1/admin/platform-bookings', { propertyId: farm.id, platform: 'Airbnb', guestName: 'Diesel Dev', checkIn: isoDay(0), checkOut: isoDay(1), amount: 5000, allowOverlap: true }); assert.equal(own.status, 201)
  const page = await open('Properties'); await page.getByRole('button', { name: /^Edit/ }).first().click()
  await page.getByRole('button', { name: '+ Add platform booking' }).click(); const d = page.getByRole('dialog'), f = l => d.getByLabel(l, { exact: true })
  await f('Property *').selectOption(farm.id); await f('Platform *').selectOption('Airbnb'); await f('Check-in *').fill(isoDay(210)); await f('Check-out *').fill(isoDay(211)); await f('Guest name *').fill('Ravi'); await f('Booking amount (₹) *').fill('1500.50')
  assert.equal(await f('Booking amount (₹) *').inputValue(), '1500.50'); await d.getByRole('button', { name: 'Save booking' }).click(); await d.getByText(/whole rupees/).first().waitFor()
  await f('Booking amount (₹) *').fill('1500'); await f('Number of guests').fill('999'); await d.getByText(/at most 15 guests/).first().waitFor(); await d.getByRole('button', { name: 'Save booking' }).click(); assert.ok(await d.isVisible())
  await f('Number of guests').fill('2'); await f('Mobile number').fill('12'); await d.getByRole('button', { name: 'Save booking' }).click(); await d.getByText(/at least 10 digits, or leave it empty/).waitFor(); await f('Mobile number').fill('')
  await d.getByRole('button', { name: 'Save booking' }).click(); await d.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'All properties' }).click()
  // diesel beside a stay
  await tab(page, 'Revenue'); await page.locator('button.rv-card', { hasText: farm.code }).click(); const row = page.getByRole('listitem').filter({ hasText: 'Diesel Dev' }); await row.getByRole('button', { name: /add$/ }).click()
  await row.getByLabel('Diesel amount (₹)').fill('150.75'); await row.getByLabel('Diesel amount (₹)').press('Enter'); await row.getByText(/whole rupees/).waitFor(); assert.equal(await row.getByLabel('Diesel amount (₹)').inputValue(), '150.75')
  // expense
  await tab(page, 'Notes & Finance'); await page.locator('button.rv-card', { hasText: farm.code }).click(); await page.getByRole('button', { name: '+ Add expense' }).click(); const x = page.locator('dialog.pfd'), g = l => x.getByLabel(l, { exact: true })
  await g('Category *').selectOption('Electricity')
  await g('Amount (₹) *').fill('99.99'); await x.getByRole('button', { name: /^Save/ }).click(); await x.getByText(/whole rupees/).first().waitFor(); assert.equal(await g('Amount (₹) *').inputValue(), '99.99')
  await g('Amount (₹) *').fill('100'); await g('Date *').fill('2090-01-01'); await x.getByRole('button', { name: /^Save/ }).click(); const q = page.getByRole('dialog', { name: 'Is this date right?' }); await q.getByRole('button', { name: 'Go back' }).click(); await q.waitFor({ state: 'detached' })
  assert.equal((await api.get('/api/v1/admin/finance/entries?year=2090')).body.data.length, 0); await g('Date *').fill(isoDay(0)); await x.getByRole('button', { name: /^Save/ }).click(); await x.waitFor({ state: 'detached' })
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('property editor: broken values stop the save; Undo all keeps the property open; past dates say so', async () => {
  const api = await adminApi(); await api.saveContent(c => { const p = c.properties.find(x => x.code?.startsWith('FM')); Object.assign(p, { bedrooms: 1, bathrooms: 1 }) })
  const { version, properties } = await api.content(), farm = properties.find(x => x.bedrooms === 1 && x.code?.startsWith('FM'))
  const page = await open('Properties'), f = l => page.getByLabel(l, { exact: true })
  const card = page.locator('.adm-card').filter({ hasText: farm.code }); assert.match(await card.innerText(), /1 Bedroom\b[\s\S]*1 Bath\b/); await card.getByRole('button', { name: /^Edit/ }).click()
  await page.getByText(/1 Bedroom · 1 Bathroom/).waitFor()
  const price = f('Price (shown with /night)'), map = page.getByLabel(/^Google Maps link/), was = await price.inputValue()
  await price.fill('free!!'); await saveAll(page); await page.getByText(/Not saved — .*price needs a number/).first().waitFor(); await price.fill(was)
  await map.fill('javascript:x'); await saveAll(page); await page.getByText(/Not saved — .*must start with https/).first().waitFor(); await map.fill('')
  await f('Guests').fill('lots'); await saveAll(page); await page.getByText(/Not saved — .*maximum number of guests/).first().waitFor()
  // past dates, then the button on top
  await f('From').fill('2025-01-01'); await f('To').fill('2025-01-03'); await page.getByRole('button', { name: 'Block these dates' }).click(); await page.getByText('These dates are in the past. Choose today or a later date.').waitFor()
  await f('From').fill(isoDay(220)); await f('To').fill(isoDay(221)); await page.getByRole('button', { name: 'Block these dates' }).click()
  await page.locator('.adm-status-btn').click(); await page.getByText('Refreshed ✓').waitFor(); assert.equal(await price.inputValue(), was, 'the property is still open'); assert.equal(await f('Guests').inputValue(), farm.guests)
  assert.equal((await api.content()).version, version, 'nothing was saved'); assert.deepEqual(page.errors, []); await page.context().close()
})

test('hotel rooms need a price, a number of rooms and guests; a review needs a name and a text', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.properties.push({ ...c.properties[0], id: '77', code: '', slug: '', title: 'Qa Hotel', cardTitle: 'Qa Hotel', propertyType: 'tag:hotel', roomTypes: [{ name: 'Deluxe', price: 2000, count: 2, guests: 2, features: '', images: [], amenities: [], bookedDates: [] }] }); const e = c.stayTypes.extra ?? []; if (!e.some(x => x.id === 'tag:hotel')) c.stayTypes.extra = [...e, { id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🏨', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }] })
  const page = await open('Properties'); await page.locator('.adm-card').filter({ hasText: 'Qa Hotel' }).getByRole('button', { name: /^Edit/ }).click(); const f = l => page.getByLabel(l)
  for (const [label, bad, re, ok] of [['Number of rooms', '0', /number of rooms/, '2'], ['Guests per room', '0', /guests per room/, '2']]) { await f(label).first().fill(bad); await saveAll(page); await page.getByText(new RegExp(`Not saved — .*${re.source}`)).first().waitFor(); await f(label).first().fill(ok) }
  // the price is only shown here; it is changed in Pricing, and cannot be emptied there
  const rooms = page.getByRole('group', { name: 'Room categories' }); await rooms.getByText('₹2,000', { exact: true }).waitFor(); assert.equal(await rooms.getByLabel(/price/i).count(), 0); assert.equal(await f('Price (shown with /night)').getAttribute('readonly'), '')
  if (process.env.STRICT_SHOT) await rooms.screenshot({ path: `${process.env.STRICT_SHOT}/hotel-edit.png` })
  await page.locator('.adm-status-btn').click(); await page.getByText('Refreshed ✓').waitFor(); await rooms.getByRole('button', { name: 'Change prices in Pricing' }).click()
  const pc = page.getByRole('region', { name: 'Qa Hotel', exact: true }), rate = pc.getByLabel('Weekday price per night'); await rate.waitFor(); assert.equal(await page.locator('.pr-card').count(), 1)
  for (const bad of ['', '1500.50']) { await rate.fill(bad); await saveAll(page); await page.getByText(/Not saved — .*price per night/).first().waitFor(); assert.ok(await rate.isVisible(), 'stays in Pricing'); await rate.fill('2000') }
  await page.locator('.adm-status-btn').click(); await page.getByText('Refreshed ✓').waitFor()
  await tab(page, 'What Our Guests Say'); await page.getByRole('button', { name: '+ Add review' }).click(); await saveAll(page); await page.getByText(/Not saved — Review \d+ needs the reviewer name/).first().waitFor()
  await page.getByLabel('Reviewer name').last().fill('Meena'); await saveAll(page); await page.getByText(/Not saved — Review \d+ needs the review text/).first().waitFor()
  await page.getByLabel('Rating (1–5)').last().fill('4.7'); await page.getByText(/Only whole stars/).waitFor(); assert.equal(await page.getByLabel('Rating (1–5)').last().inputValue(), '5')
  assert.deepEqual(page.errors, []); await page.context().close()
})
