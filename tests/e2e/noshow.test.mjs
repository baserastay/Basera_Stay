// "Guest did not come": only on the Bookings page, for offline and platform bookings.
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
  // the property's calendar only shows it
  await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).first().click()
  const row = page.getByRole('list', { name: 'Booked and blocked dates' }).getByRole('listitem').filter({ hasText: 'Ravi' }); await row.waitFor(); assert.equal(await page.getByRole('button', { name: 'Guest did not come' }).count(), 0)
  await page.getByRole('button', { name: 'All properties' }).click(); await tab(page, 'Bookings').click()
  // platform booking: in its window on the Bookings page
  const one = name => page.locator('.bh-list button', { hasText: name }).first(), win = page.getByRole('dialog', { name: 'Edit platform booking' }), mark = win.getByRole('button', { name: 'Guest did not come' })
  await one('Ravi').click(); await win.getByLabel('Mobile number').fill('98765'); await mark.click(); await win.getByText(/Save your changes first/).waitFor(); await win.getByLabel('Mobile number').fill('')
  if (process.env.STRICT_SHOT) for (const [k, v] of [['d', { width: 1366, height: 900 }], ['m', { width: 360, height: 740 }], ['d', { width: 1366, height: 900 }]]) { await page.setViewportSize(v); assert.ok(await win.evaluate(e => e.scrollWidth <= e.clientWidth)); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `ns-win-${k}.png`) }) }
  assert.equal(await win.locator('.pfd-foot button').evaluateAll(l => new Set(l.map(b => b.getBoundingClientRect().top)).size), 1, 'the buttons are in one row on a computer')
  await mark.click(); assert.equal(await kept.inputValue(), '10000', 'amount minus commission')
  await kept.click(); await kept.fill('99999'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await pop.getByText(/cannot be more than the booking amount/).waitFor()
  await kept.fill('3000'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await win.waitFor({ state: 'detached' }); await one('Ravi').waitFor({ state: 'detached' }); assert.deepEqual(await nights(), [iso(0)], 'only the other booking is left')
  // not begun yet: says why, nothing changes. Pay at the property: nothing was received. No amount: only 0
  const add = x => post('/api/v1/admin/platform-bookings', { propertyId: id, platform: 'Agoda', commission: 0, checkIn: iso(-3), checkOut: iso(-2), ...x })
  await add({ guestName: 'Future Guest', checkIn: iso(20), checkOut: iso(21), amount: 5000 }); await add({ guestName: 'Pays There', amount: 5000, paymentStatus: 'Pay at the property', checkIn: iso(0), checkOut: iso(1), allowOverlap: true }); await add({ guestName: 'Zero Amount', amount: 0, checkIn: iso(0), checkOut: iso(1), allowOverlap: true })
  await page.reload(); await tab(page, 'Bookings').click()
  await one('Future Guest').click(); await mark.click(); const soon = page.getByRole('dialog', { name: 'The stay has not begun yet' }); await soon.getByText(/Remove booking/).waitFor(); await soon.getByRole('button', { name: 'OK' }).click(); await win.getByRole('button', { name: 'Cancel' }).click(); assert.ok((await nights()).includes(iso(20)))
  await one('Pays There').click(); await mark.click(); assert.equal(await kept.inputValue(), '0'); await pop.getByRole('button', { name: 'Go back' }).click(); await win.getByRole('button', { name: 'Cancel' }).click()
  await one('Zero Amount').click(); await mark.click(); await pop.getByText(/no amount, so only 0/).waitFor(); await kept.fill('5'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await pop.getByText(/cannot be more/).waitFor(); await pop.getByRole('button', { name: 'Go back' }).click()
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/bookings/dates')).json(); for (const b of data.filter(b => ['Future Guest', 'Pays There', 'Zero Amount'].includes(b.guestName))) await fetch('/api/v1/admin/platform-bookings/' + b.id, { method: 'DELETE' }) })
  await page.reload()
  // on every row of one property, offline and online: marked and undone without opening the booking; too early says why; also in "By booking date". Not in the list of all properties
  const single = async () => { await tab(page, 'Bookings').click(); await page.locator('.bh-list li').first().waitFor(); assert.equal(await page.locator('.bh-acts').count(), 0); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: /FM001/ }).click() }
  await single(); const line = name => page.locator('.bh-list li', { hasText: name }).first(), on = name => line(name).getByRole('button', { name: 'Guest did not come' })
  await on('Neha Late').click(); assert.equal(await kept.inputValue(), '5000'); await pop.getByRole('button', { name: 'Go back' }).click(); await pop.waitFor({ state: 'detached' })
  await post('/api/v1/admin/platform-bookings', { propertyId: id, platform: 'Agoda', guestName: 'Row Guest', checkIn: iso(0), checkOut: iso(3), amount: 6000, commission: 1000, allowOverlap: true }); await post('/api/v1/admin/platform-bookings', { propertyId: id, platform: 'Agoda', guestName: 'Too Early', checkIn: iso(30), checkOut: iso(31), amount: 6000 })
  await page.reload(); await single(); await on('Too Early').click(); await soon.getByRole('button', { name: 'OK' }).click(); await soon.waitFor({ state: 'detached' })
  if (process.env.STRICT_SHOT) for (const [k, v] of [['m', { width: 360, height: 740 }], ['d', { width: 1366, height: 900 }]]) { await page.setViewportSize(v); await page.getByRole('region', { name: 'Future bookings' }).screenshot({ path: path.join(process.env.STRICT_SHOT, `ns-rows-${k}.png`) }) }
  // the button is inside the card; a row without one (cancelled) keeps its dates in the same column
  await page.setViewportSize({ width: 1366, height: 900 }); const look = await page.locator('.bh-list').first().evaluate(ul => { ul.querySelector('li:last-child > .bh-acts').replaceChildren(); const x = (e, k) => Math.round(e.getBoundingClientRect()[k]); return { columns: new Set([...ul.querySelectorAll('.bh-when')].map(e => x(e, 'left'))).size, inside: [...ul.querySelectorAll('.bh-acts .ab')].every(b => x(b, 'right') < x(b.closest('li'), 'right') && x(b, 'left') >= x(b.closest('li').querySelector('.bh-money'), 'right')) } })
  assert.deepEqual(look, { columns: 1, inside: true }); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ns-all.png'), fullPage: true })
  for (const width of [360, 768, 1024]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${width}`); if (process.env.STRICT_SHOT) await page.getByRole('region', { name: 'Future bookings' }).screenshot({ path: path.join(process.env.STRICT_SHOT, `ns-w${width}.png`) }) }
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.getByRole('button', { name: '← All properties' }).click(); await page.getByRole('button', { name: 'By booking date' }).click(); const card = page.getByRole('listitem', { name: 'Row Guest' }); await card.getByRole('button', { name: 'Guest did not come' }).click(); assert.equal(await kept.inputValue(), '5000', 'amount minus commission'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await card.waitFor({ state: 'detached' }); assert.deepEqual((await nights()).slice(0, 2), [iso(0), iso(30)])
  await page.getByRole('button', { name: 'Booked today' }).click(); await line('Row Guest').getByRole('button', { name: 'Undo no-show' }).click(); await page.getByRole('dialog', { name: 'Possible double booking' }).getByRole('button', { name: 'Undo anyway' }).click(); await on('Row Guest').waitFor(); assert.ok((await nights()).includes(iso(2)))
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/bookings/dates')).json(); for (const b of data.filter(b => ['Row Guest', 'Too Early'].includes(b.guestName))) await fetch('/api/v1/admin/platform-bookings/' + b.id, { method: 'DELETE' }) })
  await page.getByRole('button', { name: 'By property' }).click(); await page.reload()
  // the booking itself
  await tab(page, 'Bookings').click(); await page.getByRole('region', { name: 'Future bookings' }).getByText('Neha Late').click(); await page.getByRole('button', { name: 'Guest did not come' }).click()
  assert.equal(await kept.inputValue(), '5000', 'the token'); await pop.getByRole('button', { name: 'Mark as no-show' }).click(); await page.getByText('no-show', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Guest ID link').count(), 0); assert.deepEqual(await nights(), [])
  await page.getByRole('button', { name: '← All bookings' }).click(); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: /FM001/ }).click(); await page.getByRole('button', { name: /^Cancelled and no-show/ }).click(); await page.getByRole('list', { name: /^Cancelled and no-show/ }).getByRole('listitem').filter({ hasText: 'Neha Late' }).filter({ hasText: '₹5,000' }).getByText('No-show', { exact: true }).waitFor()
  // report: 3,000 + 5,000, no nights; undo brings the dates back
  await tab(page, 'Overview').click(); const rep = page.getByRole('region', { name: 'Monthly report' })
  await rep.getByText('2 no-show', { exact: true }).waitFor(); await rep.getByText('₹8,000').first().waitFor()
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'ns-report.png'), fullPage: true })
  // undone in the booking itself, not in the report
  await tab(page, 'Bookings').click(); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: /FM001/ }).click()
  if (!(await page.getByRole('list', { name: /^Cancelled and no-show/ }).count())) await page.getByRole('button', { name: /^Cancelled and no-show/ }).click()
  await page.getByRole('list', { name: /^Cancelled and no-show/ }).getByRole('listitem').filter({ hasText: 'Ravi' }).getByRole('button').first().click()
  await page.getByRole('dialog', { name: 'Edit platform booking' }).getByRole('button', { name: 'Undo no-show' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' })
  await tab(page, 'Overview').click(); await rep.getByText('1 no-show', { exact: true }).waitFor(); assert.equal(await page.getByRole('button', { name: /Guest did not come/ }).count(), 0, 'not in the Overview'); assert.deepEqual(await nights(), [iso(0), iso(1)])
  // leave nothing behind for the other tests
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/platform-bookings/report?year=' + new Date().getFullYear())).json(); for (const b of data.filter(b => ['Ravi', 'Neha Late'].includes(b.guestName))) await fetch(`/api/v1/admin/${b.kind === 'platform' ? 'platform-bookings' : 'bookings'}/${b.id}`, { method: 'DELETE' }) })
  assert.deepEqual(page.errors, []); await page.context().close()
})
