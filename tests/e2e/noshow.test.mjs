// "Guest did not come": from the property's Availability, the monthly report and the booking itself.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const tab = (page, t) => page.locator('nav.adm-tabs button', { hasText: t }).first()
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }

test('no-show: dates free again, report counts the kept money, undo', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.properties[0].bookedDates = [] }); const id = (await api.content()).properties[0].id
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  const post = (url, body) => page.evaluate(async ([u, b]) => (await (await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json()), [url, body])
  await post('/api/v1/admin/platform-bookings', { propertyId: id, platform: 'Airbnb', guestName: 'Ravi', checkIn: iso(0), checkOut: iso(2), amount: 12000, commission: 2000 })
  await post('/api/v1/admin/bookings', { propertyId: id, bookingDate: iso(-1), guestName: 'Neha Late', phone: '9876543210', email: 'asha@example.test', checkIn: iso(0), checkInTime: '13:00', checkOut: iso(1), checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', rules: ['R'], notes: '', allowOverlap: true })
  await page.reload()
  const nights = async () => (await (await fetch(`${BASE}/api/content`)).json()).properties[0].bookedDates
  assert.deepEqual(await nights(), [iso(0), iso(1)])
  const pop = page.getByRole('dialog', { name: 'Guest did not come?' }), kept = pop.getByLabel('Amount you keep (₹)')
  // Availability
  await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).first().click()
  const row = page.getByRole('list', { name: 'Booked and blocked dates' }).getByRole('listitem').filter({ hasText: 'Ravi' })
  await row.getByRole('button', { name: 'Guest did not come' }).click(); assert.equal(await kept.inputValue(), '10000', 'amount minus commission')
  await kept.click(); await kept.fill('99999'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await pop.getByText(/cannot be more than the booking amount/).waitFor()
  await kept.fill('3000'); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ns-pop.png') })
  await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await row.waitFor({ state: 'detached' }); assert.deepEqual(await nights(), [iso(0)], 'only the other booking is left')
  await page.getByRole('button', { name: 'All properties' }).click()
  // the booking itself
  await tab(page, 'Bookings').click(); await page.getByRole('region', { name: 'Future bookings' }).getByText('Neha Late').click(); await page.getByRole('button', { name: 'Guest did not come' }).click()
  assert.equal(await kept.inputValue(), '5000', 'the token'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await page.getByText('no-show', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Guest ID link').count(), 0); assert.deepEqual(await nights(), [])
  await page.getByRole('button', { name: '← All bookings' }).click(); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: /FM001/ }).click(); await page.getByRole('button', { name: /^Cancelled and no-show/ }).click(); await page.getByRole('list', { name: /^Cancelled and no-show/ }).getByRole('listitem').filter({ hasText: 'Neha Late' }).filter({ hasText: '₹5,000' }).getByText('No-show').waitFor()
  // report: 3,000 + 5,000, no nights; undo brings the dates back
  await tab(page, 'Overview').click(); const rep = page.getByRole('region', { name: 'Monthly report' })
  await rep.getByText('2 no-show', { exact: true }).waitFor(); await rep.getByText('₹8,000').first().waitFor()
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ns-report.png'), fullPage: true })
  await rep.getByRole('button', { name: 'Undo no-show: Ravi' }).click(); await rep.getByText('1 no-show', { exact: true }).waitFor(); assert.equal(await page.getByRole('button', { name: /Guest did not come/ }).count(), 0, 'not in the Overview'); assert.deepEqual(await nights(), [iso(0), iso(1)])
  // leave nothing behind for the other tests
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/platform-bookings/report?year=' + new Date().getFullYear())).json(); for (const b of data.filter(b => ['Ravi', 'Neha Late'].includes(b.guestName))) await fetch(`/api/v1/admin/${b.kind === 'platform' ? 'platform-bookings' : 'bookings'}/${b.id}`, { method: 'DELETE' }) })
  assert.deepEqual(page.errors, []); await page.context().close()
})
