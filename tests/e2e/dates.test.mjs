// Check-in and check-out in every form: the same date, a reversed pair, a changed check-in, odd dates and time zones.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser } from './helpers.mjs'
import { addDays, isDate, nightsBetween, outdated, stayProblems } from '../../lib/stayDates.ts'

after(closeBrowser)
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const shot = async (page, name) => { if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `dates-${name}.png`) }) }
const codes = (a, b, o) => stayProblems(a, b, o).map(x => `${x.field}:${x.code}`).join(' ')

test('the shared check', () => {
  assert.equal(codes('', ''), 'checkIn:missing checkOut:missing'); assert.equal(codes('2030-01-01', '2030-01-01'), 'checkOut:same'); assert.equal(codes('2030-01-02', '2030-01-01'), 'checkOut:order')
  assert.equal(codes('2030-01-01', '2030-01-02', { from: '2030-01-02' }), 'checkIn:past'); assert.equal(codes('2030-01-01', '2030-01-09', { to: '2030-01-05' }), 'checkOut:far')
  assert.equal(codes('2030-01-01', '2031-01-02'), 'checkOut:long'); assert.equal(codes('2030-01-01', '2031-01-01'), ''); assert.equal(codes('2030-01-01', '2030-03-20', { nights: 60 }), 'checkOut:long')
  for (const v of ['', '2027-02-29', '2030-02-30', '2030-13-01', '2030-1-1', '01/01/2030', '0002-01-01', '20300-01-01', 'abc']) assert.equal(isDate(v), false, v)
  for (const [v, next] of [['2028-02-28', '2028-02-29'], ['2027-02-28', '2027-03-01'], ['2028-02-29', '2028-03-01'], ['2030-04-30', '2030-05-01'], ['2030-12-31', '2031-01-01'], ['2026-03-28', '2026-03-29'], ['2026-10-31', '2026-11-01']]) {
    assert.equal(addDays(v, 1), next); assert.equal(nightsBetween(v, next), 1); assert.equal(codes(v, next), '')
  }
  assert.equal(outdated('0002-01-01', '0001-01-01'), false, 'a year still being typed changes nothing'); assert.equal(outdated('2030-01-02', '2030-01-02'), true); assert.equal(outdated('2030-01-02', ''), false)
})

for (const [name, url, inId, outId, send, inline] of [
  ['contact', '/contact', '#contact-checkInDate', '#contact-checkOutDate', 'form:has(#contact-checkInDate) button[type="submit"]', true],
  ['property', '/property/1', '#enquiry-checkInDate', '#enquiry-checkOutDate', 'form:has(#enquiry-checkInDate) button[type="submit"]', true],
  ['search', '/Gallery', '#gallery-check-in', '#gallery-check-out', 'form.search-form button[type="submit"]', false],
]) test(`website: ${name}`, async () => {
  for (const [size, opts] of [['d', {}], ['m', MOBILE]]) {
    const page = await newPage(opts); page.setDefaultTimeout(15000); const posts = []; page.on('request', r => { if (r.method() === 'POST' && /enquiries/.test(r.url())) posts.push(r.url()) })
    await page.goto(BASE + url); const a = page.locator(inId), b = page.locator(outId), err = (id, re) => inline ? page.locator(`${id}-error`).getByText(re).waitFor() : page.getByRole('alert').getByText(re).waitFor()
    await a.waitFor(); await page.waitForTimeout(1200)
    if (!inline) await page.locator(send).click().then(() => err(inId, /Please select/)); else { await page.locator(send).click(); await err(inId, /required/); await err(outId, /required/) }
    await a.fill(iso(10)); assert.equal(await b.getAttribute('min'), iso(11), 'the calendar starts the day after check-in')
    await b.fill(iso(10)); await page.locator(send).click(); await err(outId, /same date/); await b.scrollIntoViewIfNeeded(); await shot(page, `${name}-${size}`)
    await b.fill(iso(8)); await page.locator(send).click(); await err(outId, /must be after/)
    await b.fill(iso(12)); assert.equal(await page.getByText(/must be after|same date/).count(), 0)
    await a.fill(iso(12)); assert.equal(await b.inputValue(), '', 'check-out emptied'); await err(outId, /must be after/)
    await b.fill(iso(14)); await a.fill(iso(9)); assert.equal(await b.inputValue(), iso(14), 'still fine: kept')
    await a.fill(iso(-1)); await page.locator(send).click(); await err(inId, /past/)
    await a.fill(iso(900)); await b.fill(iso(902)); await page.locator(send).click(); await err(inId, /2 years/)
    assert.deepEqual(posts, [], 'nothing was sent'); assert.deepEqual(page.errors, []); await page.context().close()
  }
})

test('website: today is the visitor\'s own day', async () => {
  for (const timezoneId of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) { // 25 hours apart: never the same date
    const page = await newPage({ timezoneId }); await page.goto(`${BASE}/contact`); await page.locator('#contact-checkInDate').waitFor(); await page.waitForTimeout(1200)
    const here = new Date().toLocaleDateString('en-CA', { timeZone: timezoneId })
    assert.equal(await page.locator('#contact-checkInDate').getAttribute('min'), here); await page.locator('#contact-checkInDate').fill('2027-02-28')
    assert.equal(await page.locator('#contact-checkOutDate').getAttribute('min'), '2027-03-01'); await page.context().close()
  }
})

test('admin: new booking and platform booking', async () => {
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); const f = l => page.getByLabel(l, { exact: true })
  const posts = []; page.on('request', r => { if (r.method() === 'POST' && /bookings/.test(r.url())) posts.push(r.url()) })
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click(); await page.getByRole('button', { name: '+ New booking', exact: true }).click()
  await f('Property name and code *').selectOption({ index: 1 })
  const a = f('Check-in date *'), b = f('Check-out date *'), stay = page.getByRole('region', { name: 'Stay', exact: true }), save = page.getByRole('button', { name: 'Create booking and PDF' })
  await a.fill('2035-12-31'); assert.equal(await b.getAttribute('min'), '2036-01-01'); await b.fill('2035-12-31'); await stay.getByText(/cannot be on the same date/).waitFor(); await stay.scrollIntoViewIfNeeded(); await shot(page, 'admin-same')
  assert.equal(await page.getByRole('button', { name: 'Stay, not finished' }).count(), 1); await save.click(); await page.waitForTimeout(400)
  await b.fill('2035-12-30'); await stay.getByText(/must be after check-in/).waitFor(); await b.fill('2036-01-02'); await stay.getByRole('alert').waitFor({ state: 'detached' }); assert.match(await page.getByRole('complementary', { name: 'Booking summary' }).innerText(), /Nights\s+2/)
  await a.fill('2036-01-02'); assert.equal(await b.inputValue(), ''); await stay.getByText(/was emptied/).waitFor(); await shot(page, 'admin-emptied')
  await a.fill('2020-01-02'); await stay.getByText(/check-in is in the past/).waitFor(); await stay.getByText(/booking date .* is after the check-in/).waitFor(); assert.deepEqual(posts, [])
  // typed digit by digit, the year is 0002, 0020… for a moment: the check-out must survive that
  await a.fill('2035-05-10'); await b.fill('2035-05-14'); await a.focus(); await page.keyboard.type('05052035'); assert.equal(await a.inputValue(), '2035-05-05'); assert.equal(await b.inputValue(), '2035-05-14')

  page.on('dialog', d => d.accept())
  await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click(); await page.getByRole('button', { name: /edit property/i }).first().click()
  await page.getByRole('button', { name: '+ Add platform booking' }).click(); const dlg = page.getByRole('dialog', { name: 'Add platform booking' }), d = l => dlg.getByLabel(l, { exact: true })
  await d('Check-in *').fill('2035-02-28'); assert.equal(await d('Check-out *').getAttribute('min'), '2035-03-01'); await d('Check-out *').fill('2035-02-28'); await dlg.getByText(/cannot be on the same date/).waitFor(); await shot(page, 'platform')
  await d('Check-out *').fill('2035-03-02'); assert.equal(await dlg.getByRole('alert').count(), 0); await d('Check-in *').fill('2035-03-05'); assert.equal(await d('Check-out *').inputValue(), ''); await dlg.getByText(/was emptied/).waitFor()
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'platform-m'); assert.deepEqual(posts, []); assert.deepEqual(page.errors, [])
})
