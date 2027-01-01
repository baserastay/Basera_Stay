// Booking from another site: "Send email" with rules, own words and preview, in the check-ins list and in the booking itself.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)

test('email to a guest of another site: seen first, sent, only with an address', async () => {
  const api = await adminApi(), p = (await api.content()).properties[0], S = '/api/v1/admin/platform-bookings'
  const make = async x => { const r = await api.post(S, { propertyId: p.id, platform: 'Airbnb', guestName: 'Mail Guest', phone: '9876543210', email: 'relay@guest.test', reference: 'HM1', guests: 4, checkIn: isoDay(0), checkOut: isoDay(1), amount: 9000, commission: 900, allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)) }
  await make({}); await make({ guestName: 'No Mail', email: '' })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click()
  await page.getByRole('button', { name: 'By booking date' }).click()
  const row = page.getByRole('listitem', { name: 'Mail Guest' }); await row.waitFor(); assert.equal(await page.getByRole('listitem', { name: 'No Mail' }).getByRole('button', { name: 'Send email' }).count(), 0)
  const win = page.getByRole('dialog', { name: 'Email to the guest' }), seen = page.frameLocator('iframe[title="Email as the guest gets it"]'), go = win.getByRole('button', { name: 'Send now' })
  await row.getByRole('button', { name: 'Send email' }).click(); await seen.getByText('Here are the details for your stay').waitFor()
  assert.ok(await win.getByRole('checkbox', { name: 'No loud music after 10 PM' }).isChecked()); assert.ok(!(await win.getByRole('checkbox', { name: /final amount must be paid/ }).isChecked())); await seen.getByText('No loud music after 10 PM').waitFor()
  await win.getByRole('checkbox', { name: 'No loud music after 10 PM' }).uncheck(); await seen.getByText('No loud music after 10 PM').waitFor({ state: 'detached' }); await win.getByRole('checkbox', { name: 'No loud music after 10 PM' }).check()
  await win.getByLabel('Anything else to add').fill('Check-in from 1 PM'); await seen.getByText('Check-in from 1 PM').waitFor(); assert.ok(!/final amount/.test(await seen.locator('body').innerText()))
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'pe-win.png') })
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await win.evaluate(d => d.scrollWidth <= d.clientWidth)); assert.ok(await go.isVisible()); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'pe-win-m.png') }); await page.setViewportSize({ width: 1366, height: 900 })
  // no mail account in these tests: it says so and the text stays
  await go.click(); await win.getByText(/Not emailed: Email sending is not set up/).waitFor(); assert.equal(await win.getByLabel('Anything else to add').inputValue(), 'Check-in from 1 PM')
  // the answer of a working mail server
  let sent; await page.route('**/platform-bookings/*/email', r => { if (r.request().method() !== 'POST') return r.continue(); sent = r.request().postDataJSON(); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { sent: true, to: 'relay@guest.test', cc: [], refused: [] } }) }) })
  await go.click(); await row.getByText('Email sent to relay@guest.test.').waitFor(); await win.waitFor({ state: 'detached' }); await row.getByRole('button', { name: 'Send email again' }).waitFor(); assert.equal(sent.note, 'Check-in from 1 PM'); assert.ok(sent.rules.includes('No loud music after 10 PM'))
  // in the booking itself, beside the usual email with the PDF
  await row.getByRole('button', { name: 'Mail Guest' }).click(); await page.getByRole('heading', { name: /Mail Guest/ }).waitFor(); const mail = page.getByRole('region', { name: 'Send to guest' })
  await mail.getByRole('button', { name: 'Send email', exact: true }).waitFor(); await mail.getByRole('button', { name: 'Email without price' }).click(); await page.keyboard.press('Escape'); await win.waitFor({ state: 'detached' }); await mail.getByRole('button', { name: 'Email without price' }).click(); await go.click(); await mail.getByText('Email sent to relay@guest.test.').waitFor()
  assert.deepEqual(page.errors, [])
})
