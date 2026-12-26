// UPI in New booking: "Fixed" switch, Make Payment link in the messages, and the page the guest opens.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name) })

test('UPI: fixed / only this booking, message link, guest page on a phone', async () => {
  const api = await adminApi(); await api.saveContent(c => Object.assign(c.properties[0], { wifiName: 'Net', wifiPassword: 'pass1234', caretakerName: 'Ramesh', caretakerPhone: '9000000009', strictRules: ['No smoking'], upiId: '', upiName: '' }))
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: '+ New booking' }).click()
  await page.getByLabel('Property name and code *').selectOption({ index: 1 })
  const s = page.getByRole('region', { name: 'UPI for payment' }), id = s.getByLabel('UPI ID or UPI number'), fixed = s.getByRole('checkbox'), news = s.getByRole('status')
  assert.equal(await fixed.count(), 0, 'nothing to keep yet')
  await id.fill('wrong'); await s.getByText(/Enter a UPI ID like/).waitFor()
  await id.fill('9876543210'); await s.getByText(/With a number the guest copies it/).waitFor()
  await id.fill('Basera@okaxis'); await s.getByLabel(/Name on the account/).fill('Basera Stay')
  assert.ok(await fixed.isChecked()); await s.getByText(/the next bookings of FM001 start with basera@okaxis/).waitFor(); await fixed.uncheck(); assert.match(await news.innerText(), /Only in this booking/); await fixed.check()
  await s.scrollIntoViewIfNeeded(); await s.evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 220)); await shot(page, 'u-form.png')
  for (const [l, v] of [['Guest name *', 'Upi Asha'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'asha@example.test'], ['Aadhaar number *', '123456789012'], ['Check-in date *', '2035-05-10'], ['Check-out date *', '2035-05-11'], ['People coming *', '3'], ['People staying *', '2'], ['Final amount (₹) *', '20000'], ['Token amount received (₹) *', '5000']]) await page.getByLabel(l, { exact: true }).fill(v)
  await page.getByRole('button', { name: 'Create booking and PDF' }).click(); await page.getByText(/Booking saved and PDF ready/).waitFor()
  const link = await page.getByLabel('Make Payment link', { exact: true }).inputValue(); assert.match(link, /\/pay\/[\w-]{32}$/)
  assert.equal((await api.content()).properties[0].upiId, 'basera@okaxis')
  // the next booking starts with it; another one is only for that booking until "Fixed" is on
  await page.getByRole('button', { name: '← All bookings' }).click(); await page.getByRole('button', { name: '+ New booking' }).first().click(); await page.getByLabel('Property name and code *').selectOption({ index: 1 })
  assert.equal(await id.inputValue(), 'basera@okaxis'); assert.ok(await fixed.isChecked()); await id.fill('other@ybl'); assert.ok(!(await fixed.isChecked())); assert.match(await news.innerText(), /Only in this booking. The next ones start with basera@okaxis/)
  // email preview: button beside the location
  const prev = await page.context().newPage(), bid = (await (await page.request.get(BASE + '/api/v1/admin/bookings?search=Upi+Asha')).json()).data[0].id; await prev.goto(`${BASE}/api/v1/admin/bookings/${bid}/message/email`)
  assert.equal(await prev.getByRole('link', { name: 'Make Payment' }).getAttribute('href'), link); if (process.env.STRICT_SHOT) await prev.screenshot({ path: path.join(process.env.STRICT_SHOT, 'u-mail.png'), fullPage: true }); await prev.close()
  // the guest, not logged in, on a phone
  const g = await newPage({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }); await g.goto(link)
  await g.getByText('₹15,000', { exact: true }).waitFor(); assert.match(await g.getByRole('link', { name: 'Pay ₹15,000 with a UPI app' }).getAttribute('href'), /^upi:\/\/pay\?pa=basera@okaxis&/)
  const qr = g.getByAltText(/QR code/); assert.ok(await qr.evaluate(e => e.complete && e.naturalWidth > 0)); assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll')
  assert.equal(await g.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow'); assert.match(await g.getByRole('link', { name: /screenshot on WhatsApp/ }).getAttribute('href'), /^https:\/\/wa\.me\/919000000001/)
  await g.waitForTimeout(300); if (process.env.STRICT_SHOT) await g.screenshot({ path: path.join(process.env.STRICT_SHOT, 'u-pay.png'), fullPage: true })
  assert.deepEqual(page.errors, []); assert.deepEqual(g.errors, []); await g.context().close(); await page.context().close()
})
