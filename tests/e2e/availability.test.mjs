// Availability: who blocked each date, bookings from other sites, and the monthly report in the Overview.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true })
const tab = (page, t) => page.locator('nav.adm-tabs button', { hasText: t }).first()
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const show = k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

test('block by hand with a name, turn it into an Airbnb booking, and see it in the monthly report', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.properties[0].bookedDates = [] })
  const page = await newPage(); page.setDefaultTimeout(8000); page.on('dialog', d => { page.errors.push('browser popup: ' + d.message()); d.dismiss() })
  await uiLogin(page)
  const nights = async () => (await (await fetch(`${BASE}/api/content`)).json()).properties[0].bookedDates
  const open = async () => { await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).first().click() }
  await open()
  const list = page.getByRole('list', { name: 'Booked and blocked dates' }), rows = list.getByRole('listitem')
  const bookings = async () => { await page.getByRole('button', { name: 'All properties' }).first().click(); await tab(page, 'Bookings').click() }
  const hand = page.getByRole('list', { name: 'Dates blocked by hand' }).getByRole('listitem')
  // in the property: only for looking
  const day = c => { c.properties[0].bookedDates = [iso(3), iso(4), iso(5), iso(9), iso(10), iso(11)] }; await api.saveContent(day); await page.reload(); await open()
  await rows.filter({ hasText: 'Blocked by E2E Admin' }).first().waitFor(); assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), new RegExp(`${show(iso(3))} to ${show(iso(5))}[\\s\\S]*3 nights`)); assert.equal(await page.getByRole('button', { name: /Block these|Make available|Clear all|Add (platform|offline) booking|Split/ }).count(), 0); assert.equal(await rows.getByRole('button').count(), 2, 'only "Open in Bookings"')
  await rows.last().getByRole('button', { name: `Open ${show(iso(9))} in Bookings` }).click(); await page.getByRole('button', { name: '← All properties' }).waitFor(); await hand.filter({ hasText: show(iso(9)) }).getByRole('button', { name: 'Make available' }).waitFor(); await page.waitForFunction(() => { const y = document.getElementById('bh-hand')?.getBoundingClientRect().top; return y > 100 && y < innerHeight - 100 }); await shot(page, 'go-hand.png')
  await page.getByRole('button', { name: '← All properties' }).click(); await open(); await rows.first().waitFor()
  await shot(page, 'av-panel.png')
  // in Bookings: a part of a block becomes available, at once
  await bookings(); const block = hand.filter({ hasText: show(iso(9)) }); await block.getByText(/blocked by E2E Admin/).waitFor(); await block.getByRole('button', { name: 'Make available' }).click()
  const g = page.getByRole('group', { name: 'Make available' }); await g.getByRole('button', { name: 'Keep blocked' }).click(); assert.equal((await nights()).length, 6, 'nothing changed')
  await block.getByRole('button', { name: 'Make available' }).click(); await g.getByLabel('From').fill(''); await g.getByRole('button', { name: 'Yes, make available' }).click(); await g.getByText(/Choose dates inside/).waitFor()
  await g.getByLabel('From').fill(iso(10)); await g.getByLabel('To').fill(iso(10)); await shot(page, 'av-hand.png')
  await page.setViewportSize({ width: 375, height: 800 }); if (process.env.STRICT_SHOT) await page.getByRole('region', { name: 'Blocked by hand' }).screenshot({ path: path.join(process.env.STRICT_SHOT, 'av-hand-m.png') }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); await page.setViewportSize({ width: 1366, height: 768 })
  await g.getByRole('button', { name: 'Yes, make available' }).click(); await page.getByText(/is no longer blocked/).waitFor(); assert.equal(await hand.count(), 3); assert.deepEqual(await nights(), [iso(3), iso(4), iso(5), iso(9), iso(11)]); assert.equal(await page.getByText('Unsaved changes').count(), 0)
  // the block was an Airbnb booking
  const d = l => page.getByLabel(l, { exact: true }), make = page.getByRole('button', { name: 'Create booking and PDF' }), home = () => page.getByRole('button', { name: '← All bookings' }).click()
  await hand.first().getByRole('button', { name: 'Add platform booking' }).click()
  assert.equal(await d('Check-in date *').inputValue(), iso(3)); assert.equal(await d('Check-out date *').inputValue(), iso(6)); assert.equal(await d('Booking from *').inputValue(), '')
  await d('Booking from *').selectOption('Airbnb'); await d('Guest name *').fill('Ravi Kumar'); await d('Final amount (₹) *').fill('24000'); await d('Platform commission').fill('30000')
  await make.click(); await page.getByRole('alert').getByText(/commission cannot be more/).waitFor()
  await d('Platform commission').fill('3600'); await page.getByText('₹20,400').waitFor(); await shot(page, 'av-dialog.png')
  await make.click(); await page.getByRole('heading', { name: /Ravi Kumar/ }).waitFor(); await shot(page, 'av-page.png'); await home()
  await hand.filter({ hasText: show(iso(3)) }).waitFor({ state: 'detached' }); assert.deepEqual((await api.content()).properties[0].bookedDates, [iso(9), iso(11)], 'the block by hand became the booking'); assert.deepEqual(await nights(), [iso(3), iso(4), iso(5), iso(9), iso(11)])
  await api.saveContent(c => { c.properties[0].bookedDates = [] }); await page.reload(); await open(); await rows.filter({ hasText: 'Ravi Kumar' }).waitFor(); assert.equal(await rows.count(), 1)
  assert.match(await rows.first().innerText(), /Airbnb[\s\S]*₹24,000[\s\S]*Added by E2E Admin/)
  // its button opens this booking in Bookings, once
  assert.deepEqual(await rows.first().getByRole('button').evaluate(e => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]), ['rgb(16, 22, 15)', 'rgb(243, 239, 228)'], 'dark text on a light button')
  if (process.env.STRICT_SHOT) for (const width of [360, 1366]) { await page.setViewportSize({ width, height: 768 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await list.screenshot({ path: path.join(process.env.STRICT_SHOT, `go-${width}.png`) }) }
  await rows.first().getByRole('button', { name: 'Go to the booking of Ravi Kumar' }).click(); await page.getByRole('heading', { name: /Ravi Kumar/ }).waitFor()
  await home(); await page.getByRole('button', { name: '← All properties' }).click(); await open(); await rows.first().waitFor()
  // another site by its own name; clash is asked about
  assert.equal(await page.getByRole('button', { name: /^\+ Add/ }).filter({ hasText: 'booking' }).count(), 0, 'new bookings are added on the Bookings page')
  await bookings(); await page.getByRole('button', { name: '+ Platform booking' }).click(); await d('Property name and code *').selectOption((await api.content()).properties[0].id); await d('Booking from *').selectOption('Other'); await d('Platform name *').fill('Local agent')
  await d('Check-in date *').fill(iso(5)); await d('Check-out date *').fill(iso(7)); await d('Guest name *').click(); await page.keyboard.type('Meena'); await d('Final amount (₹) *').click(); await page.keyboard.type('10000')
  assert.equal(await d('Guest name *').inputValue(), 'Meena')
  await make.click(); const pop = page.getByRole('dialog', { name: 'Possible double booking' })
  assert.match(await pop.innerText(), /Airbnb, Ravi Kumar/); await pop.getByRole('button', { name: 'Go back' }).click()
  await d('Check-in date *').fill(iso(6)); await make.click(); await page.getByRole('heading', { name: /Meena/ }).waitFor(); await home(); await open(); await rows.filter({ hasText: 'Meena' }).waitFor()

  // report
  await page.getByRole('button', { name: 'All properties' }).click(); await tab(page, 'Overview').click()
  const rep = page.getByRole('region', { name: 'Monthly report' }), [y, m] = iso(3).split('-').map(Number), now = new Date()
  await rep.getByText('Where the bookings came from').waitFor()
  for (let i = (y - now.getFullYear()) * 12 + m - 1 - now.getMonth(); i > 0; i--) await rep.getByRole('button', { name: 'Month after' }).click()
  const airbnb = rep.getByRole('row').filter({ hasText: 'Ravi Kumar' }); await airbnb.waitFor()
  assert.match(await airbnb.innerText(), /Airbnb[\s\S]*₹24,000[\s\S]*₹20,400[\s\S]*—[\s\S]*—/)
  assert.match(await rep.getByRole('list', { name: 'Where the bookings came from' }).innerText(), /Airbnb[\s\S]*₹24,000/)
  // month by month: a line per month and the total of the year; the arrows change the year
  const byMonth = rep.getByRole('region', { name: 'Report month by month' }); const totalRow = byMonth.getByRole('row').filter({ hasText: `Total ${y}` })
  assert.match(await totalRow.innerText(), /₹34,000\s+₹3,600\s+₹30,400/) // Ravi Kumar 24,000 and Meena 10,000
  await rep.getByRole('button', { name: 'Year after' }).click(); await rep.getByText(`No bookings with check-in in ${y + 1}.`).waitFor()
  await rep.getByRole('button', { name: 'Year before' }).click(); await airbnb.waitFor()
  await shot(page, 'av-report.png')
  const [dl] = await Promise.all([page.waitForEvent('download'), rep.getByRole('button', { name: 'Download for Excel' }).click()])
  assert.match(fs.readFileSync(await dl.path(), 'utf8'), /"Airbnb","","Ravi Kumar"[\s\S]*"24000","3600","20400","","","","confirmed","E2E Admin"/)
  // the report and the property's calendar only show; edit and remove on the Bookings page
  assert.equal(await rep.getByRole('button', { name: /^(Edit|Remove)/ }).count(), 0)
  await open(); await rows.filter({ hasText: 'Ravi Kumar' }).waitFor(); assert.equal(await list.getByRole('button', { name: /^(Edit|Remove)$/ }).count(), 0)
  await page.getByRole('button', { name: 'All properties' }).first().click(); await tab(page, 'Bookings').click(); const ravi = page.locator('.bh-list button', { hasText: 'Ravi Kumar' }).first(); await ravi.click()
  const edit = page.getByRole('button', { name: 'Edit', exact: true }); await edit.click(); assert.equal(await d('Booking from *').inputValue(), 'Airbnb')
  // commission in %: follows the amount; saved in rupees
  await page.getByRole('button', { name: 'Percentage' }).click(); assert.equal(await d('Platform commission').inputValue(), '15')
  await d('Final amount (₹) *').fill('25000'); await page.getByText('= ₹3,750').waitFor(); await page.getByRole('button', { name: 'Save booking' }).click(); await edit.waitFor(); await home(); await ravi.getByText('₹25,000').waitFor()
  assert.equal(await page.evaluate(async () => (await (await fetch('/api/v1/admin/bookings/dates')).json()).data.find(b => b.guestName === 'Ravi Kumar').platform.commission), 3750)
  await open(); await rows.filter({ hasText: 'Ravi Kumar' }).getByText('₹25,000').waitFor(); await page.getByRole('button', { name: 'All properties' }).first().click(); await tab(page, 'Bookings').click()
  await ravi.click(); await page.getByRole('button', { name: 'Delete', exact: true }).click(); await page.getByRole('dialog', { name: 'Remove this booking?' }).getByRole('button', { name: 'Remove booking' }).click()
  await page.getByRole('heading', { name: /Ravi Kumar/ }).waitFor({ state: 'detached' }); await page.locator('.bh-list li').first().waitFor(); await ravi.waitFor({ state: 'detached' }); assert.ok(!(await nights()).includes(iso(3)), 'its dates are free again')
  await open(); await rows.filter({ hasText: 'Meena' }).waitFor(); await rows.filter({ hasText: 'Ravi Kumar' }).waitFor({ state: 'detached' })
  // leave nothing behind for the other tests
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/bookings/dates')).json(); for (const b of data.filter(b => b.kind === 'platform')) await fetch('/api/v1/admin/platform-bookings/' + b.id, { method: 'DELETE' }) })
  const phone = await newPage(MOBILE); await uiLogin(phone); await tab(phone, 'Overview').click(); await phone.getByRole('region', { name: 'Monthly report' }).getByText('Where the bookings came from').waitFor()
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone'); if (process.env.STRICT_SHOT) await phone.getByRole('region', { name: 'Monthly report' }).screenshot({ path: path.join(process.env.STRICT_SHOT, 'av-report-m.png') })
  assert.deepEqual(page.errors, []); assert.deepEqual(phone.errors, [])
})

test('dates blocked by hand become an offline booking; other blocked dates stay', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.properties[0].bookedDates = [iso(20), iso(21), iso(25)] })
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  const f = l => page.getByLabel(l, { exact: true }), rows = page.getByRole('list', { name: 'Booked and blocked dates' }).getByRole('listitem')
  const open = async () => { await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).first().click() }
  await tab(page, 'Bookings').click(); await page.getByRole('list', { name: 'Dates blocked by hand' }).getByRole('listitem').filter({ hasText: show(iso(20)) }).getByRole('button', { name: 'Add offline booking' }).click()
  await page.getByRole('heading', { name: 'New booking' }).waitFor(); assert.deepEqual([await f('Check-in date *').inputValue(), await f('Check-out date *').inputValue()], [iso(20), iso(22)])
  assert.equal(await page.getByText(/already blocked/).count(), 0, 'no warning about its own block')
  for (const [l, v] of [['Guest name *', 'Later Guest'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'l@example.test'], ['People coming *', '4'], ['People staying *', '4'], ['Final amount (₹) *', '3000'], ['Token amount received (₹) *', '1000'], ['Wi-Fi name *', 'N'], ['Wi-Fi password *', 'P'], ['Caretaker name *', 'C'], ['Caretaker number *', '9000000009']]) await f(l).fill(v)
  if (!(await page.getByLabel(/^(Fixed|Property) rule 1$/).count())) { await page.getByRole('button', { name: '+ Add fixed rule' }).click(); await f('Fixed rule 1').fill('ID needed') }
  await page.getByRole('button', { name: 'Create booking and PDF' }).click(); await page.getByRole('heading', { name: /Later Guest/ }).waitFor()
  await open(); await rows.filter({ hasText: 'Later Guest' }).waitFor(); assert.equal(await rows.count(), 2); assert.match(await rows.nth(1).innerText(), /Blocked by hand/)
  await rows.first().getByRole('button', { name: 'Go to the booking of Later Guest' }).click(); await page.getByRole('heading', { name: /Later Guest/ }).waitFor(); await page.getByRole('button', { name: '← All bookings' }).click(); await open()
  assert.equal(await page.getByText('Unsaved changes').count(), 0); assert.deepEqual((await api.content()).properties[0].bookedDates, [iso(25)], 'only this one is still blocked by hand')
  assert.deepEqual((await (await fetch(`${BASE}/api/content`)).json()).properties[0].bookedDates, [iso(20), iso(21), iso(25)], 'visitors see all of them as booked')
  await page.evaluate(async () => { const { data } = await (await fetch('/api/v1/admin/bookings/dates')).json(); for (const b of data) await fetch('/api/v1/admin/bookings/' + b.id, { method: 'DELETE' }) })
  assert.deepEqual((await (await fetch(`${BASE}/api/content`)).json()).properties[0].bookedDates, [iso(25)], 'without the booking its nights are free')
  await api.saveContent(c => { c.properties[0].bookedDates = [] })
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('hotel: a room category keeps its own blocked dates with the name; a platform booking of one of two rooms blocks nothing', async () => {
  const api = await adminApi(); let id
  await api.saveContent(c => { const h = c.properties.find(p => p.propertyType === 'tag:hotel' || p.title.includes('Hotel')); id = h.id; h.propertyType = 'tag:hotel'; h.code = 'HL001'; h.bookedDates = []; h.roomTypes = [{ name: 'Deluxe', price: 3000, count: 2, guests: 2, bookedDates: [iso(4), iso(6)] }] })
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).nth((await api.content()).properties.findIndex(p => p.id === id)).click()
  await page.getByRole('tab', { name: /Deluxe/ }).click()
  const rows = page.getByRole('list', { name: 'Booked and blocked dates' }).getByRole('listitem')
  await rows.filter({ hasText: 'Blocked by E2E Admin' }).first().waitFor()
  await page.getByRole('button', { name: 'All properties' }).first().click(); await tab(page, 'Bookings').click()
  // only this night of this room category becomes available
  const six = page.getByRole('list', { name: 'Dates blocked by hand' }).getByRole('listitem').filter({ hasText: show(iso(6)) }); assert.match(await six.innerText(), /HL001 Deluxe/); await six.getByRole('button', { name: 'Make available' }).click(); await page.getByRole('button', { name: 'Yes, make available' }).click(); await six.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '+ Platform booking' }).click(); const d = page
  await d.getByLabel('Property name and code *').selectOption(id); await d.getByLabel('Room category').selectOption('Deluxe'); await d.getByText(/closes on the website when all its rooms are booked/).waitFor()
  await d.getByLabel('Booking from *').selectOption('Goibibo'); await d.getByLabel('Check-in date *').fill(iso(8)); await d.getByLabel('Check-out date *').fill(iso(9)); await d.getByLabel('Guest name *').fill('Zoya'); await d.getByLabel('Final amount (₹) *').fill('3000')
  await d.getByRole('button', { name: 'Create booking and PDF' }).click(); await page.getByRole('heading', { name: /Zoya/ }).waitFor()
  await tab(page, 'Properties').click(); await page.getByRole('button', { name: /edit property/i }).nth((await api.content()).properties.findIndex(p => p.id === id)).click(); await page.getByRole('tab', { name: /Deluxe/ }).click(); await rows.filter({ hasText: 'Zoya, Deluxe' }).waitFor()
  const h = (await (await fetch(`${BASE}/api/content`)).json()).properties.find(p => p.id === id)
  assert.deepEqual([h.bookedDates, h.roomTypes[0].bookedDates], [[], [iso(4)]])
  assert.equal(await rows.filter({ hasText: 'Zoya' }).getByRole('button', { name: /^(Edit|Remove)$/ }).count(), 0)
  // a hotel booking asks for one number of people; a farmhouse for people coming and staying
  await page.getByRole('button', { name: 'All properties' }).first().click(); await tab(page, 'Bookings').click(); await page.getByRole('button', { name: '+ New booking' }).click(); const f = l => page.getByLabel(l, { exact: true }), farm = (await api.content()).properties.find(p => p.id !== id && p.code.startsWith('FM'))
  await f('Property name and code *').selectOption(farm.id); await f('People staying *').fill('9'); await f('People coming *').fill('1'); await f('Property name and code *').selectOption(id)
  assert.equal(await page.getByText(/People (coming|staying)/).count(), 0); await f('Number of people *').fill('3'); await page.getByText(/at most 2 guests/).first().waitFor(); await f('Number of people *').fill('2')
  for (const [l, v] of [['Guest name *', 'Hotel Guest'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'h@example.test'], ['Check-in date *', iso(8)], ['Check-out date *', iso(9)], ['Final amount (₹) *', '3000'], ['Token amount received (₹) *', '1000'], ['Wi-Fi name *', 'N'], ['Wi-Fi password *', 'P'], ['Caretaker name *', 'C'], ['Caretaker number *', '9000000009']]) await f(l).fill(v)
  if (!(await page.getByLabel(/^(Fixed|Property) rule 1$/).count())) { await page.getByRole('button', { name: '+ Add fixed rule' }).click(); await f('Fixed rule 1').fill('ID needed') }
  await shot(page, 'b-hotel.png'); await page.getByRole('button', { name: 'Create booking and PDF' }).click(); await page.getByRole('heading', { name: /Hotel Guest/ }).waitFor()
  assert.match(await page.locator('dl').innerText(), /Number of people\s*2/); assert.equal(await page.getByText('People coming / staying').count(), 0); await page.getByText('Guest IDs (0 of 2)').waitFor()
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); assert.equal(await f('Number of people *').inputValue(), '2'); await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click(); await page.getByRole('button', { name: 'Delete booking' }).click(); await page.getByRole('heading', { name: 'Bookings', exact: true }).waitFor()
  assert.deepEqual(page.errors, []); await page.context().close()
})
