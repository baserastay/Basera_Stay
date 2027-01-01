// Bookings tab: the month calendar with all properties.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const tab = (page, t) => page.locator('nav.adm-tabs button', { hasText: t }).first()

test('booking calendar: all properties, one property, double booking, add by clicking a date', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.properties.forEach(p => { p.bookedDates = [] }); c.properties[1].bookedDates = ['2036-12-20'] })
  const [p1, p2] = (await api.content()).properties
  const page = await newPage(); page.setDefaultTimeout(8000); page.on('dialog', d => { page.errors.push('browser popup: ' + d.message()); d.dismiss() }); await uiLogin(page)
  const post = (url, b) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (r.status !== 201) throw new Error(await r.text()) }, ['/api/v1/admin/' + url, b])
  const own = (p, guestName, checkIn, checkOut) => post('bookings', { propertyId: p.id, bookingDate: '2026-12-01', guestName, phone: '9876543210', email: 'a@example.test', checkIn, checkInTime: '13:00', checkOut, checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', rules: ['R'], notes: '', allowOverlap: true })
  const site = (p, platform, guestName, checkIn, checkOut) => post('platform-bookings', { propertyId: p.id, platform, guestName, checkIn, checkOut, amount: 12000, commission: 2000, allowOverlap: true })
  await own(p1, 'Rohan', '2036-12-04', '2036-12-06'); await own(p2, 'Siddharth', '2036-12-05', '2036-12-08'); await own(p1, 'Isha', '2036-12-12', '2036-12-15'); await site(p1, 'Airbnb', 'Aarav', '2036-12-14', '2036-12-16'); await site(p2, 'Agoda', 'Kabir', '2036-12-30', '2037-01-02'); await site(p2, 'Local agent', 'Meera', '2036-12-14', '2036-12-15')
  await own(p1, 'Old Guest', '2026-12-04', '2026-12-06'); await site(p2, 'Agoda', 'Old Agoda', '2026-12-08', '2026-12-10')
  // Bookings: the property list; all future bookings property by property
  await tab(page, 'Bookings').click(); const cal = page.getByRole('region', { name: 'Booking calendar' }), tiles = page.getByRole('group', { name: 'Properties' }), ul = n => page.getByRole('list', { name: n }), names = l => l.locator('.bh-who>b').allInnerTexts()
  await ul(`Future bookings of ${p1.code}`).waitFor(); assert.deepEqual(await names(ul(`Future bookings of ${p1.code}`)), ['Rohan', 'Isha', 'Aarav']); assert.deepEqual(await names(ul(`Future bookings of ${p2.code}`)), ['Siddharth', 'Meera', 'Kabir'])
  const types = page.getByRole('group', { name: 'Property type' }), sec = n => page.getByRole('button', { name: n }); await sec(/^Future bookings/).getByText('6 bookings').waitFor()
  // completed ones move to their own section, closed at first; both open and close
  assert.equal(await sec(/^Completed bookings/).getAttribute('aria-expanded'), 'false'); await sec(/^Completed bookings/).getByText('2 bookings').waitFor(); await sec(/^Completed bookings/).click()
  assert.deepEqual(await names(ul(`Completed bookings of ${p1.code}`)), ['Old Guest']); assert.deepEqual(await names(ul(`Completed bookings of ${p2.code}`)), ['Old Agoda'])
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-done.png'), fullPage: true })
  await sec(/^Future bookings/).click(); await ul(`Future bookings of ${p1.code}`).waitFor({ state: 'detached' }); await sec(/^Future bookings/).click(); await sec(/^Completed bookings/).click()
  // kinds of property like in the Overview
  await types.getByRole('button', { name: /\(1\)$/ }).click(); assert.equal(await tiles.getByRole('button').count(), 1); await page.getByText('No future bookings yet.').waitFor()
  await types.getByRole('button', { name: /\(2\)$/ }).click(); assert.equal(await tiles.getByRole('button').count(), 2); await types.getByRole('button', { name: 'All properties (3)' }).click(); await ul(`Future bookings of ${p1.code}`).waitFor(); assert.equal(await cal.count(), 1, 'the calendar of all properties is on the first page')
  assert.match(await ul(`Future bookings of ${p1.code}`).getByRole('listitem').first().innerText(), /Offline[\s\S]*2 nights[\s\S]*₹20,000[\s\S]*₹15,000 left/)
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-all.png'), fullPage: true })
  // date wise: all properties together in months, and only the bookings of chosen dates
  const press = n => page.getByRole('button', { name: n, exact: true }).click(), dates = async (a, z) => { await page.getByLabel('From', { exact: true }).fill(a); await page.getByLabel('To', { exact: true }).fill(z) }
  await press('Date wise'); const tops = await page.locator('.bh-dates button').evaluateAll(l => l.map(b => Math.round(b.getBoundingClientRect().top))); assert.equal(new Set(tops).size, 1, 'buttons on one line: ' + tops); assert.equal((await names(ul('Future bookings, December 2036'))).join().replace('Meera,Aarav', 'Aarav,Meera'), 'Rohan,Siddharth,Isha,Aarav,Meera,Kabir'); assert.match(await ul('Future bookings, December 2036').getByRole('listitem').nth(1).innerText(), new RegExp(`Siddharth[\\s\\S]*${p2.code}`))
  if (process.env.STRICT_SHOT) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-date.png'), fullPage: true }) }
  await dates('2036-12-06', '2036-12-07'); await sec(/^Future bookings/).getByText('2 bookings').waitFor(); assert.deepEqual(await names(ul('Future bookings, December 2036')), ['Rohan', 'Siddharth'], 'the check-out day counts')
  await dates('2026-12-09', '2026-12-09'); await page.getByText('No future bookings in these dates.').waitFor(); assert.deepEqual(await names(ul('Completed bookings, December 2026')), ['Old Agoda'], 'opens by itself')
  await dates('2036-12-09', '2036-12-01'); await page.getByText('The “To” date is before the “From” date.').waitFor()
  await dates('2036-12-14', '2036-12-14'); await sec(/^Future bookings/).getByText('3 bookings').waitFor(); await tiles.getByRole('button', { name: new RegExp(p2.code) }).click(); await ul(`Future bookings of ${p2.code}`).waitFor(); assert.deepEqual(await names(ul(`Future bookings of ${p2.code}`)), ['Meera'], 'the dates stay for one property')
  await press('All dates'); await sec(/^Future bookings/).getByText('3 bookings').waitFor(); await press('← All properties'); await press('Property wise'); await ul(`Future bookings of ${p1.code}`).waitFor()
  // one property: its calendar, then all its bookings
  await tiles.getByRole('button', { name: new RegExp(p2.code) }).click(); for (let i = (2036 - new Date().getFullYear()) * 12 + 11 - new Date().getMonth(); i > 0; i--) await cal.getByRole('button', { name: 'Month after' }).evaluate(b => b.click())
  await cal.getByRole('heading', { name: 'December 2036' }).waitFor(); await cal.getByText('3 bookings · 3 sources').waitFor(); assert.deepEqual(await names(ul(`Future bookings of ${p2.code}`)), ['Siddharth', 'Meera', 'Kabir'])
  await cal.getByRole('button', { name: /20 Dec 2036, Blocked by E2E Admin/ }).waitFor(); assert.equal(await cal.locator('.bkc-bar', { hasText: 'Blocked by E2E Admin' }).count(), 1, 'the calendar says who blocked the date'); assert.equal(await cal.locator('.bkc-bar', { hasText: 'Siddharth' }).count(), 2, 'a stay over a weekend goes on in the next week')
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-one.png'), fullPage: true })
  await page.locator('.bh-stats').getByText('₹30,000').waitFor({ state: 'detached' }); assert.match(await page.locator('.bh-stats').innerText(), /Completed bookings[\s\S]*1[\s\S]*₹15,000[\s\S]*₹10,000/); await sec(/^Completed bookings/).click(); await ul(`Completed bookings of ${p2.code}`).getByText('Old Agoda').waitFor()
  // click a date → form with date and property; back → same property and month
  await cal.getByRole('button', { name: 'Add booking on 23 Dec 2036' }).click()
  assert.equal(await page.getByLabel('Check-in date *').inputValue(), '2036-12-23'); assert.equal(await page.getByLabel('Property name and code *').inputValue(), p2.id)
  // a property without details starts with demo ones, and the form says so
  assert.equal(await page.getByLabel('Wi-Fi name *').inputValue(), 'Demo-WiFi'); await page.getByText(/Demo details are filled in/).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await cal.getByRole('heading', { name: 'December 2036' }).waitFor()
  await page.getByRole('button', { name: '+ New booking' }).click(); assert.equal(await page.getByLabel('Property name and code *').inputValue(), p2.id); await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await ul(`Future bookings of ${p2.code}`).getByRole('button', { name: /Kabir/ }).click(); await page.getByText('Booked on Agoda').waitFor(); await page.getByRole('button', { name: '← All bookings' }).click()
  await cal.locator('.bkc-bar', { hasText: 'Siddharth' }).first().click(); await page.getByRole('heading', { name: /Siddharth/ }).waitFor(); await page.getByRole('button', { name: '← All bookings' }).click(); await cal.getByRole('heading', { name: 'December 2036' }).waitFor()
  // the property list has the same calendar and can hide it; it is only for looking
  const days = cal.locator('.bkc-day'), all = cal.getByRole('button', { name: 'All properties' }), fold = cal.getByRole('button', { name: 'Booking calendar', exact: true })
  await tab(page, 'Properties').click(); await cal.getByText('Click a property to see its calendar.').waitFor(); assert.equal(await days.count(), 0, 'closed at first')
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'cal-props.png'), fullPage: true })
  const one = cal.getByRole('button', { name: p1.code, exact: true }); await one.click(); await days.first().waitFor(); assert.equal(await one.getAttribute('aria-pressed'), 'true'); if (process.env.STRICT_SHOT) await cal.screenshot({ path: path.join(process.env.STRICT_SHOT, 'cal-one.png') })
  await one.click(); await days.first().waitFor({ state: 'detached' }); await fold.click(); await days.first().waitFor(); await fold.click(); await days.first().waitFor({ state: 'detached' }); await one.click()
  await cal.getByText('Only for viewing.').waitFor(); assert.equal(await cal.getByRole('button', { name: /^Add booking on / }).count(), 0, 'nothing is added from here')
  // Overview: calendar and report share the month; a click on a booking opens it; the next visit to Bookings starts with the list
  await tab(page, 'Overview').click(); const rep = page.getByRole('region', { name: 'Monthly report' })
  await all.waitFor(); assert.equal(await days.count(), 0); await all.click(); await days.first().waitFor()
  for (let i = (2036 - new Date().getFullYear()) * 12 + 11 - new Date().getMonth(); i > 0; i--) await cal.getByRole('button', { name: 'Month after' }).evaluate(b => b.click())
  await cal.getByText('6 bookings · 4 sources').waitFor(); assert.match(await cal.getByRole('alert').innerText(), /night of 14 Dec 2036: Isha and Aarav/); assert.equal(await cal.getByRole('alert').locator('p').count(), 1, 'the same night in two properties is fine'); await rep.getByText('All bookings in December 2036').waitFor(); await rep.getByRole('row').filter({ hasText: 'Meera' }).waitFor()
  // the list under the calendar, and one kind of property at a time
  const rows = cal.getByRole('list', { name: 'Bookings in December 2036' }), kindsOf = cal.getByRole('group', { name: 'Show kind of property' }), codes = cal.getByRole('group', { name: 'Show property' })
  assert.equal(await rows.getByRole('listitem').count(), 6); assert.match(await rows.getByRole('listitem').first().innerText(), new RegExp(`Rohan[\\s\\S]*${p1.code}[\\s\\S]*4 to 6 Dec`)); assert.equal(await rows.getByRole('img', { name: 'Airbnb' }).count(), 1)
  await kindsOf.getByRole('button', { name: /1$/ }).click(); await cal.getByText(/^No bookings in December 2036 for /).waitFor(); assert.equal(await codes.getByRole('button').count(), 1)
  await kindsOf.getByRole('button', { name: /2$/ }).click(); await rows.waitFor(); assert.equal(await rows.getByRole('listitem').count(), 6); assert.equal(await codes.getByRole('button').count(), 2); await all.click(); assert.equal(await codes.getByRole('button').count(), 3)
  // report: token and what is left; a later payment and a full payment show at once
  const pay = (name, amount) => page.evaluate(async ([n, amount]) => { const { data } = await (await fetch('/api/v1/admin/platform-bookings/report?year=2036')).json(); const r = await fetch(`/api/v1/admin/bookings/${data.find(b => b.guestName === n).id}/payments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, date: '2026-12-02', mode: 'UPI' }) }); if (r.status !== 201) throw new Error(await r.text()) }, [name, amount])
  const line = n => rep.getByRole('row').filter({ hasText: n }); assert.match(await line('Rohan').innerText(), /₹5,000[\s\S]*₹15,000 left/); assert.equal(await rep.getByText('Added by').count(), 0)
  await pay('Isha', 15000); await pay('Siddharth', 4000); await rep.getByRole('button', { name: 'Month after' }).click(); await rep.getByText('January 2037', { exact: true }).waitFor(); await rep.getByRole('button', { name: 'Month before' }).click() // another year and back: loaded again
  await line('Isha').getByText('Paid in full').waitFor(); assert.match(await line('Siddharth').innerText(), /₹5,000[\s\S]*\+ ₹4,000 later[\s\S]*₹11,000 left/)
  if (process.env.STRICT_SHOT) await rep.screenshot({ path: path.join(process.env.STRICT_SHOT, 'rep.png') })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))) // the numbers on top load again
  // balance to collect: Rohan 15,000, Siddharth 11,000; no add / edit buttons here
  const due = page.getByText('Balance to collect', { exact: true }).locator('xpath=..'); await due.getByText('₹41,000').waitFor(); assert.match(await due.innerText(), /from 3 /); assert.equal(await page.getByText('Occupancy · next 30 days').count(), 0); assert.equal(await page.getByRole('button', { name: /platform booking$/i }).count(), 0)
  await page.evaluate(() => scrollTo(0, 0))
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'cal-over.png'), fullPage: true })
  // the Overview is only for looking; a booking is changed on the Bookings page
  assert.equal(await cal.locator('button.bkc-bar').count(), 0); await tab(page, 'Bookings').click(); if (!(await days.count())) await all.click(); await days.first().waitFor()
  for (let i = 0; i < 130 && !(await cal.getByRole('heading', { name: 'December 2036' }).count()); i++) await cal.getByRole('button', { name: 'Month after' }).evaluate(b => b.click())
  await cal.locator('.bkc-bar', { hasText: 'Meera' }).first().click(); await page.getByRole('button', { name: 'Edit', exact: true }).click(); await page.getByLabel('Guest name *').fill('Meera K'); await page.getByRole('button', { name: 'Save booking' }).click(); await page.getByRole('heading', { name: /Meera K/ }).waitFor(); await page.getByRole('button', { name: '← All bookings' }).click(); await cal.waitFor(); if (!(await days.count())) await all.click()
  await cal.locator('.bkc-bar', { hasText: 'Meera K' }).waitFor()
  await cal.locator('.bkc-bar', { hasText: 'Rohan' }).click(); await page.getByRole('heading', { name: /Rohan/ }).waitFor()
  await tab(page, 'Overview').click(); await page.getByRole('region', { name: 'Property performance table' }).getByText(p1.title).click(); await due.getByText('₹30,000').waitFor()
  assert.match(await due.innerText(), /₹30,000[\s\S]*from 2 /); assert.equal(await page.getByRole('button', { name: 'Edit property' }).count(), 0); await page.evaluate(() => scrollTo(0, 0)); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'over-one.png'), fullPage: true })
  assert.equal(await page.getByRole('button', { name: /^Balance to collect/ }).count(), 0, 'only a number')
  // phone
  const phone = await newPage(MOBILE); await uiLogin(phone); await tab(phone, 'Bookings').click(); await phone.locator('.bh-list').first().waitFor(); assert.ok(await phone.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); await phone.locator('.bh-tile', { hasText: p1.code }).click(); await phone.locator('.bh-stats').waitFor(); assert.ok(await phone.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on the page of a property'); if (process.env.STRICT_SHOT) await phone.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-one-m.png'), fullPage: true })
  await phone.getByRole('button', { name: '← All properties' }).click(); await phone.getByRole('button', { name: 'Next month' }).click(); await phone.getByText('No future bookings in these dates.').waitFor(); assert.ok(await phone.evaluate(() => innerWidth <= screen.width), 'date filter fits a phone'); if (process.env.STRICT_SHOT) await phone.screenshot({ path: path.join(process.env.STRICT_SHOT, 'home-m.png'), fullPage: true })
  await tab(phone, 'Overview').click(); await phone.evaluate(() => scrollTo(0, 0)); await phone.getByRole('region', { name: 'Booking calendar' }).getByRole('button', { name: 'All properties' }).click(); const c2 = phone.getByRole('region', { name: 'Booking calendar' })
  for (let i = (2036 - new Date().getFullYear()) * 12 + 11 - new Date().getMonth(); i > 0; i--) await c2.getByRole('button', { name: 'Month after' }).evaluate(b => b.click())
  await c2.getByText('6 bookings · 4 sources').waitFor(); assert.ok(await phone.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll')
  await phone.waitForTimeout(300); if (process.env.STRICT_SHOT) { await phone.addStyleTag({ content: '.adm-tabs,header{position:static!important}' }); await phone.screenshot({ path: path.join(process.env.STRICT_SHOT, 'cal-m.png'), fullPage: true }) }
  assert.ok(await c2.locator('.bkc-list').evaluate(l => [...l.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= l.getBoundingClientRect().right + 1 && b.scrollWidth <= b.clientWidth)), 'dates in the list are not cut off')
  if (process.env.STRICT_SHOT) await c2.screenshot({ path: path.join(process.env.STRICT_SHOT, 'cal-m-only.png') })
  const boxes = await c2.locator('.bkc-bar').evaluateAll(a => a.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }))
  assert.ok(boxes.every((a, i) => boxes.every((b, k) => k <= i || a[2] <= b[0] + 1 || b[2] <= a[0] + 1 || a[3] <= b[1] + 1 || b[3] <= a[1] + 1)), 'bars never cover each other')
  // leave nothing behind for the other tests
  await page.evaluate(async () => { for (const y of [2026, 2036]) for (const b of (await (await fetch('/api/v1/admin/platform-bookings/report?year=' + y)).json()).data) await fetch(`/api/v1/admin/${b.kind === 'platform' ? 'platform-bookings' : 'bookings'}/${b.id}`, { method: 'DELETE' }) })
  assert.deepEqual(page.errors, []); assert.deepEqual(phone.errors, [])
})
