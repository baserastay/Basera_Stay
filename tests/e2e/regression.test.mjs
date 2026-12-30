// The faults found and fixed in the QA audit of 26 Dec 2026 (see BUG_TRACKER.md): each test fails without its fix.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, closeBrowser, adminApi, isoDay, uniq } from './helpers.mjs'

after(closeBrowser)
const PNG = { name: 'qa.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }
const tab = (page, name) => page.locator('nav.adm-tabs button', { hasText: name }).first().click()
const open = async name => { const page = await newPage(); page.setDefaultTimeout(12_000); await uiLogin(page); await tab(page, name); return page }
/** Uploads wait until release() is called: "typed while the photo is still uploading", without guessing times */
async function heldUpload(page) {
  let release, seen
  const go = new Promise(r => (release = r)), started = new Promise(r => (seen = r))
  await page.route('**/api/upload*', async route => { seen(); await go; await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ urls: ['/Images/Basera_logo.png'], url: '/Images/Basera_logo.png' }) }) })
  return { started, release }
}
const ask = page => page.locator('dialog.ask')

test('BAS-QA-001: text typed while a photo uploads stays (property editor, hero slide)', async () => {
  const page = await open('Properties')
  let up = await heldUpload(page)
  await page.locator('.adm-card').first().getByRole('button', { name: 'Edit property' }).click()
  const title = page.getByLabel(/^Property name/)
  await title.waitFor()
  await page.locator('label.up-btn', { hasText: '+ Add photos' }).last().locator('input').setInputFiles(PNG)
  await up.started; await title.fill('Typed during upload'); up.release()
  await page.locator('label.up-btn[aria-disabled=true], label.up-btn:has-text("Uploading")').waitFor({ state: 'detached' })
  assert.equal(await title.inputValue(), 'Typed during upload')
  await page.unroute('**/api/upload*'); await page.reload(); await tab(page, 'Hero')
  up = await heldUpload(page)
  const hero = page.getByLabel('Hero title')
  await page.locator('label.up-btn input').first().setInputFiles(PNG)
  await up.started; await hero.fill('Hero typed during upload'); up.release()
  await page.locator('label.up-btn:has-text("Uploading")').waitFor({ state: 'detached' })
  assert.equal(await hero.inputValue(), 'Hero typed during upload')
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('BAS-QA-002: add property — a number typed while a photo uploads stays, and Esc keeps it as a draft', async () => {
  const page = await open('Properties'), up = await heldUpload(page)
  await page.getByRole('button', { name: /Add property|New property/i }).first().click()
  const wz = page.getByRole('dialog', { name: 'Add new property' })
  await wz.getByRole('radio', { name: /Hotel/ }).last().click()
  await wz.getByRole('button', { name: /Photos/ }).click()
  await wz.locator('input[type=file]').setInputFiles(PNG); await up.started
  await wz.getByRole('button', { name: /Basics/ }).click()
  const rooms = wz.getByLabel('Deluxe number of rooms', { exact: true })
  await rooms.fill('33')
  await rooms.press('Escape'); await ask(page).getByText('Close without these photos?').waitFor() // the photo is still on its way
  await ask(page).getByRole('button', { name: 'Keep editing' }).click(); up.release()
  await wz.getByRole('button', { name: /Next/ }).and(page.locator(':enabled')).waitFor()
  assert.equal(await rooms.inputValue(), '33')
  // only the Photos step shows what is still uploading
  await wz.getByRole('button', { name: /Photos/ }).click(); await wz.locator('input[type=file]').waitFor({ state: 'attached' }); await wz.locator('.upj').first().waitFor({ state: 'detached' })
  await wz.getByRole('button', { name: /Basics/ }).click(); await rooms.press('Escape'); await wz.waitFor({ state: 'detached' })
  await tab(page, 'Draft'); await page.getByRole('button', { name: /^Continue/ }).first().click(); await rooms.waitFor()
  assert.equal(await rooms.inputValue(), '33', 'Esc never throws the form away by itself')
  await page.context().close()
})

test('BAS-QA-003: a filled booking form asks before Back, another tab or Log out; an empty one does not', async () => {
  const page = await open('Bookings')
  const name = page.getByLabel('Guest name *', { exact: true })
  await page.getByRole('button', { name: /New booking/ }).first().click(); await name.waitFor()
  await page.getByRole('button', { name: '← Back' }).click(); await page.getByRole('button', { name: /New booking/ }).first().click()
  await name.fill('Half Typed')
  for (const leave of [() => page.getByRole('button', { name: '← Back' }).click(), () => tab(page, 'Enquiries'), () => page.getByRole('button', { name: /log ?out/i }).first().click()]) {
    await leave(); await ask(page).getByRole('button', { name: 'Keep editing' }).click(); await ask(page).waitFor({ state: 'detached' })
    assert.equal(await name.inputValue(), 'Half Typed')
  }
  await tab(page, 'Enquiries'); await ask(page).getByRole('button', { name: 'Leave' }).click(); await name.waitFor({ state: 'detached' })
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('BAS-QA-004: a booking that was deleted elsewhere says so, not that the server is missing', async () => {
  const api = await adminApi(), page = await open('Bookings'), guest = uniq('Gone').replace(/[^a-z]/gi, '')
  const farm = (await api.content()).properties.find(p => p.code?.startsWith('FM'))
  const made = await api.post('/api/v1/admin/bookings', { propertyId: farm.id, bookingDate: isoDay(0), guestName: guest, phone: '9876543210', email: 'gone@example.test', checkIn: isoDay(330), checkInTime: '13:00', checkOut: isoDay(331), checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 1000, tokenAmount: 0, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'Ram', caretakerPhone: '9000000009', rules: ['R'], notes: '', allowOverlap: true })
  assert.ok(made.status < 300, JSON.stringify(made.body))
  await page.reload(); await tab(page, 'Bookings')
  const row = page.getByRole('button', { name: new RegExp(guest) }).first(); await row.waitFor()
  const gone = await api.del(`/api/v1/admin/bookings/${(made.body.data.booking ?? made.body.data).id}`); assert.equal(gone.status, 204, JSON.stringify(gone.body))
  await row.click()
  await page.getByText('Booking not found').waitFor()
  assert.equal(await page.getByText(/not reachable|not connected|MongoDB/).count(), 0)
  await page.context().close()
})

test('BAS-QA-005: deleting a property with a booking ahead says so first', async () => {
  const api = await adminApi(), page = await open('Properties'), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM'))
  const card = page.locator('.adm-card', { hasText: farm.title })
  const b = await api.post('/api/v1/admin/platform-bookings', { propertyId: farm.id, platform: 'Airbnb', checkIn: isoDay(340), checkOut: isoDay(341), guestName: 'Ahead Guest', amount: 5000, allowOverlap: true })
  assert.ok(b.status < 300, JSON.stringify(b.body))
  await page.reload(); await page.getByRole('button', { name: /log ?out/i }).first().waitFor(); await tab(page, 'Properties')
  await card.first().getByRole('button', { name: 'Delete' }).click()
  await page.getByText(/current or upcoming booking.*does not cancel/).waitFor()
  await page.getByRole('button', { name: 'Cancel' }).last().click()
  await api.del(`/api/v1/admin/platform-bookings/${b.body.data.id}`); await page.context().close()
})

test('BAS-QA-006: a busy server on reload is not a logout', async () => {
  const page = await open('Overview')
  await page.route(/\/api\/(admin\/login|content)/, r => (r.request().method() === 'GET' ? r.fulfill({ status: 429, contentType: 'application/json', body: '{"success":false,"error":"Too many requests."}' }) : r.continue()))
  await page.reload()
  await page.getByText(/Couldn.t load the website content/).waitFor()
  assert.equal(await page.locator('#adm-pw').count(), 0)
  await page.unroute(/\/api\/(admin\/login|content)/); await page.getByRole('button', { name: /Retry/ }).click()
  await page.locator('nav.adm-tabs').waitFor(); await page.context().close()
})

test('BAS-QA-007: the property type cards on Overview work with the Space key', async () => {
  const page = await open('Overview'), kind = page.locator('main div[role=button], div[role=button]').filter({ hasText: 'Farmhouse' }).first()
  await kind.waitFor(); await kind.press('Space'); await page.getByText(/Showing only farmhouses/).waitFor()
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('BAS-QA-013: just after midnight in India, yesterday is no longer an "upcoming" booked date', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM')), day = isoDay(3)
  await api.saveContent(c => { c.properties.find(p => p.id === farm.id).bookedDates = [day] })
  const next = new Date(`${day}T00:00:00Z`); next.setUTCHours(19, 30) // 01:00 in India on the day after
  const page = await newPage({ timezoneId: 'Asia/Kolkata' }); page.setDefaultTimeout(12_000)
  await page.clock.setFixedTime(next); await uiLogin(page); await tab(page, 'Properties')
  await page.locator('.adm-card', { hasText: farm.title }).first().getByText('All upcoming dates available').waitFor()
  await api.saveContent(c => { c.properties.find(p => p.id === farm.id).bookedDates = [] }); await page.context().close()
})
