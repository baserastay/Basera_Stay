// Bookings → By booking date: a month, today, and payment reminders on WhatsApp and by email.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true })

test('bookings by booking date: month, today, reminders to pay', async () => {
  const api = await adminApi(), id = (await api.content()).properties[0].id, now = isoDay(0), d = new Date(), last = new Date(d.getFullYear(), d.getMonth() - 1, 15).toLocaleDateString('en-CA')
  const make = async x => { const r = await api.post('/api/v1/admin/bookings', { propertyId: id, bookingDate: now, guestName: 'Asha Today', phone: '9876543210', email: 'asha@example.test', checkIn: '2035-05-10', checkInTime: '13:00', checkOut: '2035-05-11', checkOutTime: '11:00', visitors: 3, staying: 2, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'Net', wifiPassword: 'pass1234', caretakerName: 'Ramesh', caretakerPhone: '9000000009', rules: ['No smoking'], upiId: 'basera@okaxis', upiName: 'Basera Stay', allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  const asha = await make(); await make({ guestName: 'Ravi Paid', tokenAmount: 20000 }); await make({ guestName: 'Meera Earlier', bookingDate: last, upiId: '', upiName: '', morePhones: ['98111 11111'] })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: 'By booking date' }).click(); await page.getByRole('button', { name: 'Month', exact: true }).click()
  // this month, then the one before
  const day = k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const mine = page.getByRole('list', { name: `Booked on ${day(now)}` }); await mine.getByText('Asha Today').waitFor(); assert.equal(await mine.getByRole('listitem').count(), 2); assert.equal(await page.getByText('Meera Earlier').count(), 0); assert.ok(await page.getByRole('button', { name: 'Next month' }).isDisabled()); await shot(page, 'r-month.png')
  await page.getByRole('button', { name: 'Previous month' }).click(); await page.getByRole('list', { name: `Booked on ${day(last)}` }).getByText('Meera Earlier').waitFor(); assert.equal(await page.getByText('Asha Today').count(), 0)
  await page.getByRole('button', { name: 'Booked today' }).click(); await page.getByText('Ravi Paid').waitFor(); assert.equal(await page.getByText('Meera Earlier').count(), 0); await shot(page, 'r-today.png')
  // reminders: only who still has to pay
  await page.getByRole('button', { name: 'Payment reminders' }).click(); const one = page.getByRole('listitem', { name: 'Asha Today' }), two = page.getByRole('listitem', { name: 'Meera Earlier' })
  await one.getByText('₹15,000 left').waitFor(); assert.equal(await page.getByText('Ravi Paid').count(), 0); await two.getByText(/No UPI ID or QR code in this booking/).waitFor(); assert.match(await two.getByRole('link', { name: 'WhatsApp to 98111 11111' }).getAttribute('href'), /api\.whatsapp\.com\/send\?phone=919811111111&/)
  const wa = one.getByRole('link', { name: 'Remind on WhatsApp' }), url = new URL(await wa.getAttribute('href')); assert.equal(url.searchParams.get('phone'), '919876543210'); assert.ok(url.searchParams.get('text').includes(asha.links.pay)); assert.match(url.searchParams.get('text'), /Payment Reminder[\s\S]*₹15,000/)
  const [tab] = await Promise.all([page.waitForEvent('popup'), wa.click()]); await tab.close(); await one.getByText(/WhatsApp opened with the reminder/).waitFor(); await one.getByText(/^Payment reminder opened in WhatsApp \d/).waitFor()
  await one.getByRole('button', { name: 'Remind by email' }).click(); await one.getByText(/Not emailed: Email sending is not set up/).waitFor(); await shot(page, 'r-due.png')
  // paid meanwhile: gone when the admin comes back to this tab
  await api.post(`/api/v1/admin/bookings/${asha.id}/payments`, { amount: 15000, date: now, mode: 'UPI' }); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await one.waitFor({ state: 'detached' })
  // a booking opens, and Back leads here again
  await two.getByRole('button', { name: 'Meera Earlier' }).click(); await page.getByRole('button', { name: '← All bookings' }).click(); await two.waitFor()
  await page.setViewportSize(MOBILE.viewport); for (const [n, k] of [['Payment reminders', 'due'], ['Month', 'month']]) { await page.getByRole('button', { name: n, exact: true }).click(); await page.waitForTimeout(400); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), n + ' fits a phone'); await shot(page, `r-${k}-m.png`) }
  await page.getByRole('button', { name: 'By property' }).click(); await page.getByRole('group', { name: 'Properties', exact: true }).waitFor(); assert.deepEqual(page.errors, []); await page.context().close()
})
