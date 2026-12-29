// Admin → Pricing: by number of guests, hotel rooms, mistakes, the website, the enquiry estimate and a new booking.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
// a property is one line in the list: a click opens it, with Default price, Calendar and Check a stay
const openCard = card => card.locator('h2 button').click(), goTab = (card, name) => card.locator('.pr-tabs button', { hasText: name }).click()
/** opens the property, every row and every option of its prices */
const openDefault = async card => {
  await openCard(card); await card.locator('.pr-def').waitFor(); const rows = card.getByRole('button', { name: 'Different price by number of guests' }); if (await rows.count()) await rows.click(); await options(card)
}
const options = async card => { const shut = card.locator('details.pr-more:not([open]) > summary'); while (await shut.count()) await shut.first().click() }
const search = card => card.locator('.pr-try').getByRole('button', { name: 'Search' }).click()
/** the calendar of an open property */
const calendar = (page, card) => {
  const side = card.getByRole('group', { name: 'Chosen dates' }), label = k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }), month = k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const cell = k => card.locator('.rk-grid').getByRole('button', { name: new RegExp(`^${label(k)}`) }), hit = n => side.getByRole('button', { name: n, exact: true }).click(), says = t => side.locator('.rk-note').getByText(t).waitFor()
  const show = async k => { for (const way of ['Previous month', 'Next month']) for (let i = 0; i < 4 && !await card.locator('.rk-nav').getByText(month(k)).count(); i++) { const b = card.getByRole('button', { name: way }); if (await b.isDisabled()) break; await b.click() } }
  return { side, cell, hit, says, show, pick: async (...l) => { for (const k of l) { await show(k); await cell(k).click() } }, price: n => side.getByLabel(`New price: ${n}`, { exact: true }), range: async (a, b) => { await side.getByLabel('From').fill(a); await side.getByLabel('To').fill(b) }, chosen: n => side.getByText(n ? `${n} ${n === 1 ? 'date' : 'dates'} chosen` : 'Click dates in the calendar').waitFor() }
}
const shot = async (p, n, o) => { if (process.env.STRICT_SHOT) await p.screenshot({ path: path.join(process.env.STRICT_SHOT, n), ...o }) }
// 2035-05-10 is a Thursday: one weekday night and one weekend night
const FROM = '2035-05-10', TO = '2035-05-12'
const nextThursday = () => { const d = new Date(); d.setDate(d.getDate() + 30); while (d.getDay() !== 4) d.setDate(d.getDate() + 1); return d }
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('pricing: set, checked, saved, on the website and in a booking', async () => {
  const api = await adminApi()
  await api.saveContent(c => {
    c.stayTypes = { ...(c.stayTypes ?? {}), extra: [{ id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🛎️', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }] }
    Object.assign(c.properties.find(p => p.id === '3'), { propertyType: 'tag:hotel', code: '', roomTypes: [{ name: 'Deluxe', price: 3000, count: 2, guests: 3 }] })
  })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  const tab = t => page.locator('nav.adm-tabs button', { hasText: t }).first().click(), prop = async id => (await api.content()).properties.find(p => p.id === id)
  const save = async ok => { await page.getByRole('button', { name: /^Save changes/ }).click(); for (let i = 0; i < 40 && !await ok(); i++) await page.waitForTimeout(250); assert.ok(await ok(), 'saved') }
  await tab('Pricing')
  const farm = page.getByRole('region', { name: 'E2E Pool Farmhouse Gurgaon' }), garden = page.getByRole('region', { name: 'E2E Garden Farmhouse Noida' }), hotel = page.getByRole('region', { name: 'E2E City Hotel' })
  await farm.getByText('No price yet').first().waitFor(); assert.equal(await page.locator('.pr-tier').count(), 0, 'closed in the list')
  // tabs per type of property
  const types = page.getByRole('group', { name: 'Property type' }); assert.deepEqual((await types.getByRole('button').allInnerTexts()).map(t => t.replace(/^\S+\s+/, '')), ['All properties', 'Farmhouses (2)', 'Hotels (1)'])
  await types.getByRole('button', { name: 'Hotels (1)' }).click(); assert.equal(await page.locator('.pr-card').count(), 1); await hotel.waitFor(); await shot(page, 'pricing-tabs.png')
  await types.getByRole('button', { name: 'Farmhouses (2)' }).click(); assert.equal(await page.locator('.pr-card').count(), 2)
  await page.setViewportSize({ width: 375, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone'); await shot(page, 'pricing-one-m.png'); await page.setViewportSize({ width: 1366, height: 768 })
  await types.getByRole('button', { name: 'All properties' }).click(); assert.equal(await page.locator('.pr-card').count(), 3)
  // the colours are explained once, at the end of the page
  assert.equal(await page.getByRole('region', { name: 'How it works' }).count(), 1); assert.equal(await page.locator('.pr > *').last().getAttribute('aria-label'), 'How it works')

  // only prices by number of guests. A mistake stops the save and is explained
  assert.equal(await page.getByRole('button', { name: /^(Whole property|Per person|By number of guests)/ }).count(), 0)
  await openDefault(farm); await openDefault(hotel)
  await farm.getByLabel('Weekend price for 10 guests').fill('15000'); await farm.getByRole('alert').filter({ hasText: 'enter the weekday price too' }).waitFor()
  await page.getByRole('button', { name: /^Save changes/ }).click(); await page.locator('.adm-status.err', { hasText: 'enter the weekday price too' }).waitFor(); assert.equal((await prop('1')).pricing, undefined)
  await farm.getByLabel('Weekday price for 10 guests').fill('10000'); await farm.locator('header strong', { hasText: '₹10,000' }).waitFor(); await farm.getByText('Starting From ₹10,000 / night').waitFor()
  // every row needs a price, or has to go
  await page.getByRole('button', { name: /^Save changes/ }).click(); await page.locator('.adm-status.err', { hasText: 'fill the weekday price in every row' }).waitFor(); assert.equal((await prop('1')).pricing, undefined)
  await farm.getByRole('button', { name: 'Remove empty rows (19)' }).click(); assert.equal(await farm.locator('.pr-tier:not(.head)').count(), 1)
  await goTab(farm, 'Check a stay'); await farm.getByLabel('Check-in').fill(FROM); await farm.getByLabel('Check-out').fill(TO); await farm.getByLabel('Guests', { exact: true }).fill('9'); assert.equal(await farm.getByText('Total').count(), 0, 'only after Search'); await search(farm); await farm.getByText('Total').waitFor()
  assert.match(await farm.getByRole('status').innerText(), /Total\s*₹25,000/)
  // hotel room
  await hotel.getByLabel('Weekend price per night').fill('4000'); await hotel.getByLabel('Per extra guest, per night').fill('700')
  await shot(page, 'pricing-d.png', { fullPage: true })
  await save(async () => (await prop('3')).roomTypes[0].extraPerson === 700)
  assert.deepEqual([(await prop('1')).cardPrice, (await prop('1')).pricing.mode, (await prop('2')).pricing], ['Starting From ₹10,000 / night', 'guests', undefined])
  // prices stored for the whole property or per person still work in bookings and on the website
  const weekendDays = [5, 6]
  await api.saveContent(c => {
    c.properties.find(p => p.id === '1').pricing = { mode: 'night', price: 10000, weekendPrice: 15000, included: 10, extraPerson: 500, minGuests: 0, weekendDays }
    c.properties.find(p => p.id === '2').pricing = { mode: 'person', price: 1500, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 8, weekendDays }
  })
  await page.reload(); await tab('Pricing')
  // search
  await page.getByLabel('Search property').fill('garden'); assert.equal(await page.locator('.pr-card').count(), 1)
  // the text boxes of the property follow the numbers
  assert.equal(await garden.getByRole('button', { name: 'Open property' }).count(), 0)
  await tab('Properties'); await page.locator('.pc-title', { hasText: 'E2E Garden Farmhouse Noida' }).click(); assert.equal(await page.getByLabel('Price (shown with /night)').getAttribute('readonly'), '')

  // a new booking gets the amount
  await page.getByRole('button', { name: /All properties/i }).first().click(); await tab('Bookings'); await page.getByRole('button', { name: '+ New booking', exact: true }).click()
  const f = l => page.getByLabel(l, { exact: true })
  await f('Property name and code *').selectOption('1'); for (const [l, v] of [['Check-in date *', FROM], ['Check-out date *', TO], ['People coming *', '12'], ['People staying *', '12']]) await f(l).fill(v)
  await page.getByRole('button', { name: 'Use ₹27,000' }).click(); assert.equal(await f('Final amount (₹) *').inputValue(), '27000'); await page.getByText('Used as final amount').waitFor()
  await page.getByRole('group', { name: 'Price from Pricing' }).scrollIntoViewIfNeeded(); await shot(page, 'pricing-booking.png')

  // website: rate card and estimate, for the exact number of guests
  const site = await newPage(MOBILE), d = nextThursday(), e = new Date(d); e.setDate(e.getDate() + 2)
  await site.goto(`${BASE}/property/1`); const card = site.getByRole('region', { name: 'Price', exact: true }); await card.waitFor()
  assert.match(await card.innerText(), /₹10,000[\s\S]*Fri, Sat[\s\S]*₹15,000[\s\S]*includes 10 guests[\s\S]*₹500/); await card.scrollIntoViewIfNeeded(); await shot(site, 'pricing-site.png')
  await site.locator('#enquiry-numberOfGuests').selectOption('12'); await site.locator('#enquiry-checkInDate').fill(iso(d)); await site.locator('#enquiry-checkOutDate').fill(iso(e))
  const est = site.getByText('Estimated price for your stay:'); await est.waitFor(); assert.match(await est.innerText(), /₹27,000\s*1 weekday night × ₹10,000\s*₹10,000\s*1 weekend night × ₹15,000\s*₹15,000\s*2 extra guests/); await est.scrollIntoViewIfNeeded(); await shot(site, 'pricing-estimate.png')
  await site.goto(`${BASE}/property/2`); assert.match(await site.getByRole('region', { name: 'Price', exact: true }).innerText(), /₹1,500[\s\S]*per person[\s\S]*at least 8/)
  await site.goto(`${BASE}/property/3`); await site.getByText(/Weekend nights \(Fri, Sat\): ₹4,000/).waitFor()

  // listing cards: only the starting price; with dates and guests the price of that stay
  await site.goto(`${BASE}/farmhouses-in-gurgaon`); await site.getByText('Starting From ₹10,000 / night').first().waitFor(); assert.equal(await site.locator('.rate-line').count(), 0); assert.equal(await site.getByText(/^₹[\d,]+ \/ night$/).count(), 0, 'every card says Starting From'); await shot(site, 'pricing-cards.png')
  const desk = await newPage(); await desk.goto(`${BASE}/farmhouses-in-gurgaon`); await desk.getByText('Starting From ₹10,000 / night').first().waitFor()
  const dates = desk.locator('input[type=date]'); await dates.nth(0).fill(iso(d)); await dates.nth(1).fill(iso(e)); await desk.locator('select').filter({ hasText: '11-15' }).first().selectOption('11-15'); await desk.locator('form button[type=submit]').first().click()
  await desk.getByText('₹26,000 – ₹30,000').waitFor(); await desk.getByText('₹26,000 – ₹30,000').scrollIntoViewIfNeeded(); await shot(desk, 'pricing-search.png')
  // contact form
  await desk.goto(`${BASE}/contact`); await desk.locator('#contact-property').click(); await desk.getByRole('option', { name: /E2E Pool Farmhouse/ }).click(); await desk.locator('#contact-form .rt').getByText('₹10,000').waitFor(); await desk.locator('#contact-form .hd a.call').waitFor()
  await desk.locator('#contact-numberOfGuests').selectOption('12'); await desk.locator('#contact-checkInDate').fill(iso(d)); await desk.locator('[name=checkOutDate]').last().fill(iso(e))
  await desk.getByText('₹27,000').waitFor(); await desk.getByText('₹27,000').scrollIntoViewIfNeeded(); await shot(desk, 'pricing-contact.png'); assert.deepEqual(desk.errors, [])
  // Google and AI answers
  const text = async u => (await fetch(BASE + u)).text()
  const llms = await text('/llms.txt'); assert.match(llms, /₹15,000 per night on weekend nights \(Fri, Sat\); price includes 10 guests, every extra guest ₹500/); assert.match(llms, /₹1,500 per person per night; charged for at least 8 guests/)
  assert.ok((await text('/property/1')).includes('"priceRange":"₹10,000 – ₹15,000"')); assert.ok((await text('/property/3')).includes('"priceRange":"₹3,000 – ₹4,000"'))

  // phone
  const phone = await newPage(MOBILE); await uiLogin(phone); await phone.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await phone.locator('.pr-card').first().waitFor()
  assert.ok(await phone.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), 'fits a phone'); await shot(phone, 'pricing-m.png', { fullPage: true })
  for (const p of [page, site, phone]) assert.deepEqual(p.errors, [])
})

test('price by number of guests, prices of single dates, and blocking dates in the price calendar', async () => {
  const api = await adminApi(), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
  await api.saveContent(c => { const p = c.properties.find(x => x.id === '2'); delete p.pricing; p.guests = '1-9 Guests'; p.bookedDates = [] })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  // a booking of another site on day 5
  assert.equal(await page.evaluate(async b => (await fetch('/api/v1/admin/platform-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status, { propertyId: '2', platform: 'Airbnb', guestName: 'Meera', checkIn: day(5), checkOut: day(6), amount: 9000, commission: 0 }), 201)
  await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click()
  const card = page.getByRole('region', { name: 'E2E Garden Farmhouse Noida', exact: true }), prop = async () => (await api.content()).properties.find(p => p.id === '2'), f = l => card.getByLabel(l, { exact: true })
  const save = async () => { await page.getByRole('button', { name: /^Save changes/ }).click(); await page.getByText('Saved ✓').first().waitFor() }
  await openDefault(card); assert.equal(await card.locator('.pr-tier:not(.head)').count(), 20, 'a farmhouse has rows for 1 to 20 guests')
  await f('Weekday price for 1 guest').fill('4999'); await f('Weekday price for 2 guests').fill('8999'); await f('Weekday price for 9 guests').fill('23999'); await f('Weekend price for 9 guests').fill('25999')
  await card.getByRole('button', { name: 'Remove the row for 8 guests' }).click(); await f('Add number of guests').fill('8'); await card.getByRole('button', { name: '+ Add row' }).click(); await f('Weekday price for 8 guests').fill('22999')
  // closing the property or looking at another part keeps what was typed
  await openCard(card); assert.equal(await f('Weekday price for 1 guest').count(), 0); await card.getByText('Not saved yet').first().waitFor(); await openCard(card); assert.equal(await f('Weekday price for 1 guest').inputValue(), '4999')
  await goTab(card, 'Calendar'); await goTab(card, 'Default price'); assert.equal(await f('Weekday price for 1 guest').inputValue(), '4999'); await options(card); await page.setViewportSize({ width: 375, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(card, 'boxes-m.png'); await page.setViewportSize({ width: 1366, height: 768 })
  // adding a row: every wrong entry is explained and changes nothing
  const addBox = f('Add number of guests'), addRow = card.getByRole('button', { name: '+ Add row' }), tiers = card.locator('.pr-tier:not(.head)'), focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  for (const [v, msg] of [['', /Type the number of guests first/], ['0', /must be 1 or more/], ['12-15', /one whole number/], ['2.5', /one whole number/], ['-4', /one whole number/], ['abc', /one whole number/], ['1001', /At most 1000 guests/]]) {
    await addBox.fill(v); await addRow.click(); await card.locator('.pr-note.bad').getByText(msg).waitFor(); assert.equal(await tiers.count(), 20, `nothing added for "${v}"`)
  }
  await addBox.fill('9'); assert.equal(await card.locator('.pr-note').count(), 0, 'typing clears the message'); await addRow.click(); await card.getByText('There is already a row for 9 guests').waitFor()
  assert.equal(await tiers.count(), 20); assert.equal(await focused(), 'Weekday price for 9 guests'); assert.equal(await f('Weekday price for 9 guests').inputValue(), '23999')
  await addBox.fill(' 025 '); await addBox.press('Enter'); await card.getByText(/Row for 25 guests added.*takes up to 9 guests/).waitFor(); assert.equal(await focused(), 'Weekday price for 25 guests')
  await addBox.fill('40'); await card.getByRole('button', { name: '+ Add all missing rows up to 40' }).click(); await card.getByText('19 rows added').waitFor(); assert.equal(await tiers.count(), 40)
  await addBox.fill('50'); await addRow.click(); await card.getByText('At most 40 rows').waitFor(); assert.equal(await tiers.count(), 40)
  await f('Remove the row for 21 guests').click(); await f('Remove the row for 22 guests').click(); await addBox.fill('50'); await addRow.click(); await card.getByText('Row for 50 guests added').waitFor()
  await addBox.fill('22'); await card.getByRole('button', { name: '+ Add all missing rows up to 22' }).click(); await card.getByText('Only 1 more row fits').waitFor(); assert.equal(await f('Weekday price for 50 guests').count(), 1, 'the biggest row is not pushed out')
  await addBox.fill(''); for (const g of [50, ...Array.from({ length: 18 }, (_, i) => i + 23)]) await f(`Remove the row for ${g} guests`).click(); assert.equal(await tiers.count(), 20)
  // calendar: choose a date, give it a price or block it. Saved at once, and only the calendar
  await goTab(card, 'Calendar'); const c = calendar(page, card), { side, hit, says, pick, price, range, chosen } = c, upDef = card.getByRole('button', { name: 'Update price' }), row = b => b.locator('xpath=..')
  await chosen(0); assert.equal(await side.getByRole('button').count(), 0, 'nothing to click before a date is chosen'); await pick(day(1)); await chosen(1); await price('9 guests').fill('40000'); await hit('Save price'); await says(/Price saved for 1 date\. Updated ✓ The default price has changes too/); await chosen(0)
  let part = await prop(); assert.deepEqual(part.pricing.dates, { [day(1)]: { 9: 40000 } }); assert.ok(part.pricing.tiers.every(x => !x.price), 'default price not saved yet'); await page.getByText('Unsaved changes').first().waitFor()
  await pick(day(2)); await hit('Block date'); await says(/1 date blocked\. Updated ✓/); assert.deepEqual((await prop()).bookedDates, [day(2)]); assert.match(await c.cell(day(2)).getAttribute('aria-label'), /Blocked/)
  // a booked night cannot be chosen, its guest is shown
  await c.show(day(5)); assert.ok(await c.cell(day(5)).isDisabled()); assert.match(await c.cell(day(5)).innerText(), /Meera/)
  // From + To choose the dates at once; changing them replaces only the dates that they added
  await range(day(6), day(4)); await says('To date cannot be before'); await chosen(0); await range(day(4), day(8)); await chosen(4); await says('1 date with a booking left out.'); await pick(day(44)); await chosen(5); await side.getByLabel('To').fill(day(6)); await chosen(3); await side.getByLabel('To').fill('2099-01-01'); await says('at most 366 dates'); await chosen(1)
  await hit('Clear'); assert.equal(await side.getByLabel('From').inputValue(), ''); await range(day(4), day(6)); await chosen(2); await hit('Block dates'); await says(/2 dates blocked/); assert.deepEqual((await prop()).bookedDates, [day(2), day(4), day(6)])
  // the price of blocked dates does not change; the other dates chosen with them do
  await pick(day(4)); await side.getByText('These dates are blocked. Open them to change the price.').waitFor(); assert.equal(await side.getByRole('button', { name: 'Save price' }).count(), 0); assert.equal(await side.getByRole('button', { name: /^Block/ }).count(), 0)
  await pick(day(7)); await side.getByText('1 blocked date: price stays the same.').waitFor()
  // mistakes are named and nothing is saved
  await hit('Save price'); await says('Type the new price first.'); await price('3–8 guests').fill('0'); await hit('Save price'); await says('3–8 guests: must be more than 0.'); await price('3–8 guests').fill('-5'); await hit('Save price'); await says(/3–8 guests: A minus sign/); await price('3–8 guests').fill('99000'); await hit('Save price'); await says(/9 guests \(₹[\d,]+\) cannot cost less than 8 guests \(₹99,000\)/); assert.deepEqual(Object.keys((await prop()).pricing.dates), [day(1)])
  await price('3–8 guests').fill('23000'); await hit('Save price'); await says(/Price saved for 1 date/); part = await prop(); assert.deepEqual([part.pricing.dates[day(7)], part.pricing.dates[day(4)]], [{ 8: 23000 }, undefined]); await pick(day(7)); await hit('Usual price again'); await says(/1 date: usual price again/); assert.ok(!(day(7) in (await prop()).pricing.dates))
  const all = async (...l) => { for (const [i, n] of ['1 guest', '2 guests', '3–8 guests', '9 guests'].entries()) await price(n).fill(String(l[i])) }
  await range(day(10), day(12)); await all(5000, 9500, 22999, 23999); await hit('Save price'); await says(/Price saved for 3 dates/)
  // dates here and there, also in other months; a second click takes a date out
  const far = [day(20), day(23), day(41)]; await pick(...far, day(44)); await pick(day(44)); await chosen(3); await all(20000, 20000, 20000, 26000); await shot(card, 'bulk.png'); await hit('Save price'); await says(/Price saved for 3 dates/)
  await pick(far[2]); await hit('Usual price again'); await says(/usual price again/)
  // a day name chooses its whole month
  await card.getByRole('button', { name: 'Next month' }).click(); await card.getByRole('button', { name: 'Every Friday of this month' }).click(); await side.getByText(/^[45] dates chosen/).waitFor(); await card.getByRole('button', { name: 'Every Friday of this month' }).click(); await chosen(0)
  // the server cannot be reached: said clearly, and it can be tried again
  await page.route('**/api/content', r => r.request().method() === 'PUT' ? r.abort() : r.continue()); await pick(day(45)); await hit('Block date'); await says('Not updated. The reason is shown at the top of the page.'); await page.unroute('**/api/content'); await side.getByRole('button', { name: 'Update calendar' }).click(); for (let i = 0; i < 40 && !(await prop()).bookedDates.includes(day(45)); i++) await page.waitForTimeout(250)
  await hit('Clear').catch(() => {}); await pick(day(45)); await hit('Open date'); await says(/1 date opened/); assert.deepEqual((await prop()).bookedDates, [day(2), day(4), day(6)])
  await goTab(card, 'Default price'); await options(card)
  // a bigger group that pays less is pointed out while typing
  await f('Weekday price for 9 guests').fill('2399'); await card.getByText(/9 guests \(₹2,399\) cannot cost less than 8 guests/).waitFor(); await f('Weekday price for 9 guests').fill('23999'); assert.equal(await card.locator('.pr-warn').count(), 0)
  await upDef.click(); await row(upDef).getByText(/Not updated: fill the weekday price in every row.*Empty: 3, 4, 5, 6, 7, 10, .* and 4 more guests/).waitFor(); assert.equal(await focused(), 'Weekday price for 3 guests'); assert.equal(await card.locator('.pr-tier .pr-in.bad').count(), 16); assert.ok((await prop()).pricing.tiers.every(x => !x.price)); await shot(card.locator('.pr-def'), 'rows-missing.png')
  await f('Weekday price for 3 guests').fill('22999'); await row(upDef).getByText(/Empty: 4, 5/).waitFor(); await card.getByRole('button', { name: 'Remove empty rows (15)' }).click(); assert.equal(await card.locator('.pr-uprow p.bad').count(), 0, 'the message goes when it is solved'); await f('Remove the row for 3 guests').click()
  await upDef.click(); await row(upDef).getByText('Updated ✓ The website shows it now.').waitFor(); part = await prop(); assert.deepEqual(part.pricing.tiers.map(x => x.guests), [1, 2, 8, 9]); assert.equal(part.pricing.tiers[3].price, 23999); assert.equal(part.pricing.dates[day(1)][9], 40000); assert.equal(part.cardPrice, 'Starting From ₹4,999 / night'); assert.ok(await upDef.isDisabled())
  await f('Weekday price for 1 guest').fill('5000'); await shot(card.locator('.pr-def'), 'up-def.png'); await upDef.click(); await row(upDef).getByText('Updated ✓ The website shows it now.').waitFor(); await page.getByText('Saved ✓').first().waitFor(); assert.equal((await prop()).pricing.tiers[0].price, 5000); await f('Weekday price for 1 guest').fill('4999')
  await save(); let p = await prop()
  assert.deepEqual(p.bookedDates, [day(2), day(4), day(6)]); assert.deepEqual(p.pricing.dates, { [day(1)]: { 9: 40000 }, [day(10)]: { 1: 5000, 2: 9500, 8: 22999, 9: 23999 }, [day(11)]: { 1: 5000, 2: 9500, 8: 22999, 9: 23999 }, [day(12)]: { 1: 5000, 2: 9500, 8: 22999, 9: 23999 }, [far[0]]: { 1: 20000, 2: 20000, 8: 20000, 9: 26000 }, [far[1]]: { 1: 20000, 2: 20000, 8: 20000, 9: 26000 } }); assert.equal(p.cardPrice, 'Starting From ₹4,999 / night')
  // the price of a stay: own row, next bigger row, the special night, too many guests
  await goTab(card, 'Check a stay'); const total = async (a, z, n, want) => { await f('Check-in').fill(a); await f('Check-out').fill(z); await f('Guests').fill(String(n)); await search(card); await card.locator('.pr-sum').getByText(want).first().waitFor() }
  await total('2035-05-08', '2035-05-09', 2, '₹8,999'); await total('2035-05-08', '2035-05-09', 5, '₹22,999'); await total('2035-05-10', '2035-05-12', 9, '₹49,998'); await total(day(1), day(2), 9, '₹40,000'); await total(day(10), day(13), 2, '₹28,500');
  // blocked and booked nights are pointed out, the price stays. The day of check-out does not count
  const warn = card.locator('.pr-taken'), dm = k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); assert.equal(await warn.count(), 0)
  await total(day(3), day(7), 2, 'Total'); await warn.getByText('This stay cannot be booked').waitFor(); await warn.getByText(`Blocked: ${dm(day(4))}, ${dm(day(6))}. Open them in the Calendar`).waitFor(); await warn.getByText(`Already booked: ${dm(day(5))} (Meera).`).waitFor(); await shot(card, 'try-warn.png')
  await total(day(3), day(4), 2, 'Total'); assert.equal(await warn.count(), 0, 'leaving on a blocked date is fine')
   await total('2035-05-08', '2035-05-09', 11, 'No price for 11 guests: the last row is for 9.')
  await goTab(card, 'Default price'); await options(card); await f('Per extra guest, per night').fill('1000'); await goTab(card, 'Check a stay'); await total('2035-05-08', '2035-05-09', 11, '₹25,999')
  // usual price again, open again
  await save(); await goTab(card, 'Calendar'); await pick(day(1)); await hit('Usual price again'); await says(/usual price again/); await pick(day(2)); await hit('Open date'); await says(/opened/); p = await prop()
  assert.ok(!p.bookedDates.includes(day(2))); assert.ok(!(day(1) in p.pricing.dates))
  // website
  const site = await newPage(MOBILE); await site.goto(`${BASE}/property/2`); const rates = site.getByRole('region', { name: 'Price', exact: true }); await rates.waitFor(); const text = await rates.innerText()
  assert.match(text, /1 guest[\s\S]*₹4,999[\s\S]*2 guests[\s\S]*₹8,999[\s\S]*3–8 guests[\s\S]*₹22,999[\s\S]*9 guests[\s\S]*₹23,999[\s\S]*₹25,999[\s\S]*Some dates have a different price/); assert.doesNotMatch(text, /extra guest/); // at most 9 are allowed: nobody can be extra await rates.scrollIntoViewIfNeeded(); await shot(site, 'rate-site.png')
  assert.ok((await (await fetch(`${BASE}/api/content`)).json()).properties.find(x => x.id === '2').bookedDates.includes(day(4)), 'visitors see the date as booked')
  // hotel: per room category
  const hotel = page.getByRole('region', { name: 'E2E City Hotel', exact: true }); await openCard(hotel); await goTab(hotel, 'Calendar'); const hc = calendar(page, hotel); await hc.pick(day(1)); await hc.price('Price for 2 guests').fill('5000'); await hc.hit('Save price'); await hc.says(/Price saved/); await hc.pick(day(3)); await hc.hit('Block date'); await hc.says(/blocked/)
  await goTab(hotel, 'Check a stay'); await hotel.getByLabel('Check-in').fill(day(3)); await hotel.getByLabel('Check-out').fill(day(4)); assert.equal(await hotel.locator('.pr-taken').count(), 0); await search(hotel); await hotel.locator('.pr-taken').getByText(/^Blocked \(Deluxe\): .*Open it in the Calendar/).waitFor()
  const room = (await api.content()).properties.find(x => x.id === '3').roomTypes[0]; assert.deepEqual([room.dates, room.bookedDates], [{ [day(1)]: 5000 }, [day(3)]])
  await page.setViewportSize({ width: 375, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone'); await shot(card, 'rate-cal-m.png')
  for (const x of [page, site]) assert.deepEqual(x.errors, [])
})

test('more guests never cost less than fewer guests, and the website shows what was updated', async () => {
  const api = await adminApi(), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
  const T = [[10, 20000, 0], [15, 25000, 28000], [20, 30000, 35000]].map(([guests, price, weekendPrice]) => ({ guests, price, weekendPrice }))
  await api.saveContent(c => { const p = c.properties.find(x => x.id === '1'); p.guests = '10-20 Guests'; p.bookedDates = []; p.pricing = { mode: 'guests', price: 0, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [5, 6], tiers: T } })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click()
  const card = page.getByRole('region', { name: 'E2E Pool Farmhouse Gurgaon', exact: true }), prop = async () => (await api.content()).properties.find(p => p.id === '1'), f = l => card.getByLabel(l, { exact: true })
  const upDef = card.getByRole('button', { name: 'Update price' }), says = (b, t) => b.locator('xpath=..').getByText(t).waitFor(), tiers = async () => (await prop()).pricing.tiers.map(t => [t.guests, t.price, t.weekendPrice])
  const site = async () => (await fetch(`${BASE}/property/1`)).text()
  // a new row for 18 guests: not under the 25,000 of 15 guests, not above the 30,000 of 20
  await openDefault(card); await f('Add number of guests').fill('18'); await card.getByRole('button', { name: '+ Add row' }).click(); await card.getByText('at least ₹25,000 (15 guests) and at most ₹30,000 (20 guests)').waitFor()
  await f('Weekday price for 18 guests').fill('24999'); await upDef.click(); await says(upDef, /Not updated: 18 guests \(₹24,999\) cannot cost less than 15 guests \(₹25,000\)/); assert.equal(await f('Weekday price for 18 guests').getAttribute('aria-invalid'), 'true'); await shot(card.locator('.pr-def'), 'low.png')
  await page.getByRole('button', { name: /^Save changes/ }).click(); await page.locator('.adm-status.err', { hasText: 'cannot cost less than' }).waitFor(); assert.equal((await tiers()).length, 3, 'nothing was saved')
  // too high makes the next row wrong; the weekend is compared too (empty = the weekday price)
  await f('Weekday price for 18 guests').fill('31000'); await upDef.click(); await says(upDef, /20 guests \(₹30,000\) cannot cost less than 18 guests \(₹31,000\)/)
  await f('Weekday price for 18 guests').fill('25000'); await upDef.click(); await says(upDef, /on weekend nights, 18 guests \(₹25,000\) cannot cost less than 15 guests \(₹28,000\)/)
  await f('Weekend price for 18 guests').fill('28000'); await upDef.click(); await says(upDef, 'Updated ✓ The website shows it now.'); assert.deepEqual(await tiers(), [[10, 20000, 0], [15, 25000, 28000], [18, 25000, 28000], [20, 30000, 35000]], 'the same price is fine')
  assert.match((await site()).replace(/<!-- -->/g, ''), /11–18 guests/) // 15 and 18 guests cost the same: one line
  // an existing row
  await f('Weekday price for 15 guests').fill('19000'); await upDef.click(); await says(upDef, /15 guests \(₹19,000\) cannot cost less than 10 guests/); await f('Weekday price for 15 guests').fill('25000'); assert.ok(await upDef.isDisabled(), 'nothing changed')
  // calendar: a farmhouse has a line for every number of guests
  await goTab(card, 'Calendar'); const { side, hit, says: told, price, range } = calendar(page, card), names = () => side.locator('.rk-rows').first().locator('label > span').allInnerTexts()
  await range(day(3), day(5)); assert.equal(await side.getByRole('button', { name: 'Different price by number of guests' }).count(), 0); assert.deepEqual(await names(), ['1–10 guests', '11–15 guests', '16–18 guests', '19–20 guests'])
  // refused with nothing changed, then stored for each chosen date and shown on the website
  for (const [g, v] of [['1–10', 40000], ['11–15', 45000], ['16–18', 44000], ['19–20', 50000]]) await price(`${g} guests`).fill(String(v))
  await hit('Save price'); await told(/18 guests \(₹44,000\) cannot cost less than 15 guests \(₹45,000\)/); assert.ok(!Object.keys((await prop()).pricing.dates ?? {}).length); await shot(card, 'bulk-low.png')
  await price('16–18 guests').fill('45000'); await hit('Save price'); await told(/Updated ✓ The website shows it now\./); const want = { 10: 40000, 15: 45000, 18: 45000, 20: 50000 }
  assert.deepEqual((await prop()).pricing.dates, { [day(3)]: want, [day(4)]: want, [day(5)]: want }); const html = await site(); for (const n of [3, 4, 5]) assert.ok(html.includes(day(n)), 'the page of the property has the new date')
  // the price a visitor gets for those nights
  const v = await newPage(MOBILE); await v.goto(`${BASE}/property/1`); await v.locator('#enquiry-numberOfGuests').selectOption({ index: 1 }); await v.locator('#enquiry-checkInDate').fill(day(3)); await v.locator('#enquiry-checkOutDate').fill(day(6)); const est = v.getByText('Estimated price for your stay:'); await est.waitFor(); assert.match(await est.innerText(), /₹1,20,000|₹1,35,000/)
  // hidden property: the message does not claim that visitors see it
  await api.saveContent(c => { c.properties.find(x => x.id === '1').hidden = true }); await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await openDefault(card); await f('Weekday price for 20 guests').fill('31000'); await upDef.click(); await says(upDef, 'This property is hidden, so visitors do not see it yet.')
  await api.saveContent(c => { c.properties.find(x => x.id === '1').hidden = false }); for (const x of [page, v]) assert.deepEqual(x.errors, [])
})

test('website: visitors always get the right price, or are told that there is none', async () => {
  const api = await adminApi(), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d) }
  const base = { mode: 'guests', price: 0, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [5, 6] }
  const rows = Array.from({ length: 20 }, (_, i) => ({ guests: i + 1, price: 5000 + i * 100, weekendPrice: 0 }))
  const set = (id, change) => api.saveContent(c => Object.assign(c.properties.find(p => p.id === id), change))
  await set('1', { guests: '10-15 Guests', bookedDates: [day(50)], pricing: { ...base, extraPerson: 500, tiers: rows, dates: { [day(40)]: { 12: 9000 } } } })
  await set('2', { guests: '10-15 Guests', bookedDates: [], pricing: { ...base, tiers: [{ guests: 10, price: 8000, weekendPrice: 0 }] } })
  await api.saveContent(c => {
    c.stayTypes = { ...(c.stayTypes ?? {}), extra: [{ id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🛎️', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }] }
    Object.assign(c.properties.find(p => p.id === '3'), { propertyType: 'tag:hotel', code: '', guests: '3 Guests', bookedDates: [], pricing: undefined, roomTypes: [{ name: 'Suite', price: 0, count: 1, guests: 3 }, { name: 'Small', price: 2000, count: 2, guests: 1 }, { name: 'Deluxe', price: 3000, count: 2, guests: 3 }] })
  })
  const page = await newPage(MOBILE); page.setDefaultTimeout(10000)
  const fill = async (g, a, b) => { if (g) await page.locator('#enquiry-numberOfGuests').selectOption(g); await page.locator('#enquiry-checkInDate').fill(a); await page.locator('#enquiry-checkOutDate').fill(b) }
  const est = page.getByText('Estimated price for your stay:')
  await page.goto(`${BASE}/property/1`); const card = page.getByRole('region', { name: /^Price/ }).first(); await card.waitFor()
  // short table without rows above the limit of 15, and no charge for extra guests who are never accepted
  assert.equal(await card.locator('tbody tr:visible').count(), 6); assert.doesNotMatch(await card.innerText(), /extra guest/)
  await page.getByText('Choose your dates and number of guests to see the price.').waitFor()
  await fill('12', day(39), day(41)); await est.waitFor(); assert.match(await est.innerText(), /₹15,100[\s\S]*special-price/)
  assert.match(await card.locator('tr.on').innerText(), /12 guests/); assert.equal(await card.locator('tbody tr:visible').count(), 7)
  await card.getByRole('button', { name: 'Show all 15 prices' }).click(); assert.equal(await card.locator('tbody tr:visible').count(), 15)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone')
  // bigger groups and discounts: the host's number, on the page and ready in WhatsApp
  await card.getByText('More than 15 guests, or want a better deal?').waitFor(); assert.match(await card.locator('.hd a.call').getAttribute('href'), /^tel:\+\d{10,}$/); assert.match(await card.locator('.hd a.wa').getAttribute('href'), /^https:\/\/wa\.me\/\d{10,}\?text=Hi/); await shot(card, 'rate-card.png')
  // too many guests: the note, no price. Dates in the past: no price
  await page.locator('#enquiry-numberOfGuests').selectOption('16-20'); await est.waitFor({ state: 'detached' })
  await fill('12', day(-3), day(41)); await page.waitForTimeout(300); assert.equal(await est.count(), 0)
  // from a search: the range stays chosen and ends at the limit of the property
  await page.goto(`${BASE}/property/2?checkIn=${day(20)}&checkOut=${day(21)}&guests=5-10`); await est.waitFor(); assert.match(await est.innerText(), /₹8,000/); assert.equal(await page.locator('#enquiry-numberOfGuests').inputValue(), '5-10')
  await page.locator('#enquiry-numberOfGuests').selectOption('12'); await page.getByText('We will share the price for this stay when we reply to you.').waitFor()
  // hotel: a room without a price never shows ₹0 and is not the first choice
  await page.goto(`${BASE}/property/3`); await page.locator('.rc-card').first().waitFor(); assert.doesNotMatch(await page.locator('.rc').innerText(), /₹0/); assert.equal(await page.locator('.rc-card').filter({ hasText: 'Price on request' }).count(), 1)
  assert.equal(await page.locator('#enquiry-room').inputValue(), 'Small'); await page.locator('#enquiry-room').selectOption('Suite'); await fill('2', day(20), day(21)); await page.getByText('We will share the price for this stay when we reply to you.').waitFor()
  // contact form: hotel without a chosen room = cheapest room that is big enough; booked dates are told
  const desk = await newPage(); await desk.goto(`${BASE}/contact`)
  const pick = async n => { await desk.locator('#contact-property').click(); await desk.getByRole('option', { name: n }).click() }, title = async id => { const p = (await api.content()).properties.find(x => x.id === id); return p.cardTitle || p.title }
  await pick(new RegExp(await title('3'))); await desk.locator('#contact-numberOfGuests').selectOption('2'); await desk.locator('#contact-checkInDate').fill(day(20)); await desk.locator('#contact-checkOutDate').fill(day(22)); await desk.getByText('from ₹6,000').waitFor()
  await pick(new RegExp(await title('1'))); await desk.locator('#contact-checkInDate').fill(day(50)); await desk.locator('#contact-checkOutDate').fill(day(51)); await desk.getByText(/These dates look unavailable/).waitFor()
  for (const x of [page, desk]) assert.deepEqual(x.errors, [])
})

test('one old price is shown in every row, stays right after a change, and rows can be filled at once', async () => {
  const api = await adminApi(), weekendDays = [5, 6], prop = async id => (await api.content()).properties.find(p => p.id === id)
  await api.saveContent(c => {
    Object.assign(c.properties.find(p => p.id === '1'), { guests: 'Up to 30 Guests', price: '₹18,000', cardPrice: '₹18,000 / night', pricing: { mode: 'night', price: 18000, weekendPrice: 24000, included: 0, extraPerson: 0, minGuests: 0, weekendDays, dates: { [isoDay(40)]: { 0: 30000 } } } })
    c.stayTypes = { ...(c.stayTypes ?? {}), extra: [{ id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🛎️', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }] }
    Object.assign(c.properties.find(p => p.id === '3'), { propertyType: 'tag:hotel', code: '', roomTypes: [{ name: 'Deluxe', price: 3000, count: 2, guests: 3 }, { name: 'Suite', price: 0, count: 1, guests: 2 }] })
  })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click()
  const card = page.getByRole('region', { name: 'E2E Pool Farmhouse Gurgaon' }), hotel = page.getByRole('region', { name: 'E2E City Hotel' })
  await card.getByText('₹18,000', { exact: false }).first().waitFor(); await openDefault(card)
  const w = n => card.getByLabel(`Weekday price for ${n} guests`, { exact: true }), we = n => card.getByLabel(`Weekend price for ${n} guests`, { exact: true })
  assert.deepEqual([await w(5).inputValue(), await we(5).inputValue(), await w(30).inputValue()], ['18000', '24000', '18000'])
  assert.equal(await card.getByText('Not saved yet').count(), 0) // only opened: nothing to save

  // one date in the calendar: the old price and the old date stay
  await goTab(card, 'Calendar'); const c = calendar(page, card); await c.pick(isoDay(7)); await c.price('1 guest').fill('16,000/-')
  let puts = 0; page.on('request', r => { if (r.method() === 'PUT') puts++ })
  await c.side.getByRole('button', { name: 'Save price' }).dblclick().catch(() => {}); await c.says('Updated ✓'); assert.equal(puts, 1)
  let p = (await prop('1')).pricing
  assert.deepEqual([p.mode, p.tiers.length, p.tiers[4].price, p.tiers[4].weekendPrice, p.dates[isoDay(7)], p.dates[isoDay(40)][5]], ['guests', 21, 18000, 24000, { 1: 16000 }, 30000])
  assert.equal((await prop('1')).cardPrice, '₹18,000 / night')

  // visitors see one line, not 21 with the same price
  const site = await newPage(MOBILE); await site.goto(`${BASE}/property/1`); const rows = site.locator('.rt tbody tr'); await rows.first().waitFor()
  assert.deepEqual(await rows.allInnerTexts().then(l => l.map(t => t.replace(/\s+/g, ' '))), ['1–30 guests ₹18,000 ₹24,000'])

  // fill all rows
  await goTab(card, 'Default price'); await options(card)
  const fill = card.getByRole('group', { name: 'Fill all rows at once' }), go = fill.getByRole('button'), type = (l, v) => fill.getByLabel(l).fill(v)
  await go.click(); await fill.getByText('Enter the weekday price first.').waitFor()
  await type('Weekday, all rows', '-500'); await go.click(); await fill.getByText('Correct the amount marked in red first.').waitFor(); assert.equal(await w(5).inputValue(), '18000')
  await type('Weekday, all rows', '10000'); await type('Weekend, all rows', '12000'); await type('More for each next guest', '500'); await fill.getByText('1 guest ₹10,000, 2 guests ₹10,500, and so on.').waitFor()
  await go.click(); await fill.getByText('21 rows filled').waitFor(); assert.deepEqual([await w(2).inputValue(), await we(2).inputValue(), await w(30).inputValue()], ['10500', '12500', '24500'])
  await card.getByRole('button', { name: 'Update price' }).click(); await card.getByText('Updated ✓').first().waitFor()
  for (let i = 0; i < 40 && (await prop('1')).pricing.tiers[1].price !== 10500; i++) await page.waitForTimeout(250)
  p = await prop('1'); assert.deepEqual([p.pricing.tiers[1].price, p.cardPrice, p.pricing.dates[isoDay(7)]], [10500, 'Starting From ₹10,000 / night', { 1: 16000 }])

  // that date now asks more from 1 guest than from 2: said in words, shown, and put right with one click
  const odd = card.locator('.pr-odd'); await odd.getByText('2 guests (₹10,500) cannot cost less than 1 guest (₹16,000)').waitFor()
  await odd.getByRole('button', { name: 'Show in the calendar' }).click(); await c.chosen(1); assert.equal(await c.cell(isoDay(7)).getAttribute('aria-pressed'), 'true')
  await shot(page, 'pricing-odd.png'); await odd.getByRole('button', { name: 'Usual price on this date' }).click(); await odd.waitFor({ state: 'detached' }); for (let i = 0; i < 40 && (await prop('1')).pricing.dates[isoDay(7)]; i++) await page.waitForTimeout(250)
  p = await prop('1'); assert.deepEqual([p.pricing.dates[isoDay(7)], p.pricing.dates[isoDay(40)][5]], [undefined, 30000])

  // the server cannot be reached: said clearly, nothing typed is lost
  await goTab(card, 'Default price')
  await w(30).fill('26000'); await page.route('**/api/content', r => r.request().method() === 'PUT' ? r.abort() : r.continue())
  await card.getByRole('button', { name: 'Update price' }).click(); await card.getByText('Not updated. The reason is shown at the top of the page.').waitFor(); assert.equal(await w(30).inputValue(), '26000')
  await page.unroute('**/api/content'); await card.getByRole('button', { name: 'Update price' }).click(); await card.getByText('Updated ✓').first().waitFor()

  // "Check the price of a stay" says what is wrong
  await goTab(card, 'Check a stay'); const t = card.locator('.pr-try'), sum = t.locator('.pr-sum')
  const says = async (box, text) => { await search(box === sum ? card : hotel); await box.getByText(text).first().waitFor() }
  await says(sum, 'Enter the number of guests.'); await t.getByLabel('Guests').fill('31'); await says(sum, 'No price for 31 guests: the last row is for 30.')
  await t.getByLabel('Guests').fill('10'); await says(sum, 'Total'); await t.getByLabel('Check-out').fill('2020-01-01'); await says(sum, 'Check-out must be after check-in.')
  await t.getByLabel('Check-out').fill(''); await says(sum, 'Choose the check-in and check-out dates.')
  await openCard(hotel); await goTab(hotel, 'Check a stay'); const h = hotel.locator('.pr-try'), hs = h.locator('.pr-sum'); await h.getByLabel('Guests').fill('5'); await says(hs, '1 room takes up to 3 guests.')
  await h.getByLabel('Rooms').fill('2'); await says(hs, '₹6,000'); assert.equal(await hs.getByText('up to').count(), 0)
  await h.getByLabel('Rooms').fill('0'); await says(hs, 'Enter the number of rooms.'); await h.getByLabel('Rooms').fill('1'); await h.getByLabel('Room category').selectOption('Suite'); await says(hs, 'No price yet for Suite.')

  // phone: nothing sticks out
  await page.setViewportSize({ width: 360, height: 740 }); await page.waitForTimeout(400)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling'); await shot(page, 'pricing-phone.png', { fullPage: true })
  assert.deepEqual([page.errors, site.errors], [[], []])
})

test('every tag: Farmhouse, Airbnb, Villa, Farmstay (own tag) and Hotel', async () => {
  const api = await adminApi(), weekendDays = [5, 6], flat = (price, weekendPrice) => ({ mode: 'night', price, weekendPrice, included: 0, extraPerson: 0, minGuests: 0, weekendDays })
  // name, type, most guests, weekday, weekend, rows in the editor
  const KINDS = [['Farmhouses', 'Farmhouse', 25, 18000, 24000, 21], ['Airbnb', 'Hotel', 5, 5200, 6200, 5], ['Villas', 'tag:villa', 12, 16000, 20000, 20], ['Farmstays', 'tag:farmstay', 12, 8500, 11000, 20]]
  await api.saveContent(c => {
    const base = c.properties.find(p => p.id === '2'), make = (id, title, extra) => ({ ...base, id, title, cardTitle: title, code: '', slug: '', roomTypes: [], bookedDates: [], pricing: undefined, price: '', cardPrice: '', ...extra })
    c.stayTypes = { ...(c.stayTypes ?? {}), extra: [{ id: 'tag:farmstay', label: 'Farmstays', one: 'Farmstay', icon: '🌾', points: '', color: '#9a5b0b', soft: '#fbf2e2', showTag: true }] }
    c.trash = [...(c.trash ?? []), ...c.properties] // moved to Recovery like the panel does: their codes stay taken
    c.properties = [...KINDS.map(([tag, propertyType, most, a, b], i) => make(String(21 + i), `Old price ${tag}`, { propertyType, guests: `Up to ${most} Guests`, pricing: flat(a, b), price: `₹${a}`, cardPrice: `₹${a} / night` })),
      ...KINDS.map(([tag, propertyType, most], i) => make(String(31 + i), `No price ${tag}`, { propertyType, guests: `Up to ${most} Guests` })),
      make('25', 'Tag Hotel', { propertyType: 'tag:hotel', guests: '2-3 Guests per room', roomTypes: [{ name: 'Standard', price: 2800, weekendPrice: 3300, count: 8, guests: 2 }, { name: 'Deluxe', price: 3600, count: 6, guests: 3 }] }),
      make('26', 'Hotel without rooms', { propertyType: 'tag:hotel' })]
  })
  const prop = async t => (await api.content()).properties.find(p => p.title === t), page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click()
  const tags = page.getByRole('group', { name: 'Property type' }), until = async f => { for (let i = 0; i < 40; i++) { if (await f()) return; await page.waitForTimeout(250) } assert.fail('not saved: ' + f) }
  const cardOf = t => page.getByRole('region', { name: t, exact: true })
  for (const [tag, , most, a, b, rows] of KINDS) {
    await tags.getByRole('button', { name: new RegExp(`${tag} \\(2\\)`) }).click(); assert.equal(await page.locator('.pr-card').count(), 2, tag)
    // the old price, one date, then new prices in all rows
    let t = `Old price ${tag}`, card = cardOf(t); await openCard(card); if (tag === 'Airbnb') assert.equal(await card.getByLabel('Price per night').inputValue(), String(a), 'one box, not a list')
    else { assert.equal(await card.getByLabel('Price per night').count(), 0, tag); assert.equal(await card.getByRole('button', { name: 'Different price by number of guests' }).count(), 0, tag); assert.equal(await card.locator('.pr-tier:not(.head)').count(), rows, tag); await card.getByRole('group', { name: 'Fill all rows at once' }).waitFor() }
    await openCard(card); await openDefault(card)
    assert.equal(await card.locator('.pr-tier:not(.head)').count(), rows, tag); assert.equal(await card.getByLabel('Weekend price for 5 guests', { exact: true }).inputValue(), String(b), tag)
    await goTab(card, 'Calendar'); const c = calendar(page, card); const airbnb = tag === 'Airbnb', firstRow = airbnb ? 'Price per night' : '1 guest'
    await c.pick(isoDay(7)); assert.equal(await c.price('Price per night').count(), airbnb ? 1 : 0, tag); await c.price(firstRow).fill(String(b + 5000))
    if (!airbnb) { await c.hit('Save price'); await c.says(/cannot cost less than 1 guest .* type 0 in/); await c.side.getByLabel('More for each next guest').fill('0') } // the same price for all
    await c.hit('Save price'); await c.says(/Updated ✓/); await c.pick(isoDay(9)); await c.hit('Block date'); await c.says(/Updated ✓/)
    // more for each next guest, on one date: shown before it is saved, saved for every number of guests
    const each = c.side.getByLabel('More for each next guest'), n = v => `₹${v.toLocaleString('en-IN')}`, step = async () => { const g = (await prop(t)).pricing.tiers.map(x => x.guests); return [g, Object.fromEntries(g.map(x => [x, a + 300 * (x - g[0])]))] }
    await c.pick(isoDay(11)); await each.fill('300'); await c.hit('Save price'); await c.says(airbnb ? 'Type the new price first.' : 'Type the price for 1 guest first.'); await c.price(firstRow).fill(String(a)); await each.fill('-300'); await c.hit('Save price'); await c.says(/More for each next guest: A minus sign/)
    await each.fill('300'); await c.side.getByText(`1 guest ${n(a)} · 2 guests ${n(a + 300)} · `).waitFor(); if (tag === 'Villas') await shot(card, 'cal-more.png')
    await c.hit('Save price'); await c.says(/Price saved for 1 date\. Updated ✓/); assert.deepEqual((await prop(t)).pricing.dates[isoDay(11)], (await step())[1], tag)
    // now every number of guests has its own line; a line with its own price keeps it
    await c.pick(isoDay(12)); assert.equal(await each.inputValue(), ''); await each.fill('300'); await c.hit('Save price'); await c.says('Type the price for 1 guest first.'); await c.price('1 guest').fill(String(a)); await c.price('5 guests').fill(String(a + 1250)); await c.hit('Save price'); await c.says(/Updated ✓/)
    { const d = (await prop(t)).pricing.dates[isoDay(12)]; assert.deepEqual([d[1], d[4], d[5]], [a, a + 900, a + 1250], tag); await c.pick(isoDay(11), isoDay(12)); await c.hit('Usual price again'); await c.says(/usual price again/) }
    let p = await prop(t); assert.deepEqual([p.pricing.tiers[0].price, Object.values(p.pricing.dates[isoDay(7)]), p.bookedDates], [a, Array(rows).fill(b + 5000), [isoDay(9)]], tag)
    // a property without a price: filled at once
    t = `No price ${tag}`; card = cardOf(t); assert.equal(await card.locator('.pr-st').innerText(), 'No price yet'); await openCard(card)
    if (tag === 'Airbnb') { await card.getByLabel('Weekend price', { exact: false }).fill(String(b)); await card.getByLabel('Price per night').fill(String(a)) }
    else { const q = card.getByRole('group', { name: 'Fill all rows at once' }); await q.getByLabel('Weekday, all rows').fill(String(a)); await q.getByLabel('Weekend, all rows').fill(String(b)); await q.getByRole('button').click() }
    await card.getByRole('button', { name: 'Update price' }).click(); await until(async () => (await prop(t)).pricing); p = await prop(t); assert.ok(p.pricing.tiers.length >= 5 && p.pricing.tiers.every(x => x.price === a && x.weekendPrice === b), tag); assert.equal(p.cardPrice, `Starting From ₹${a.toLocaleString('en-IN')} / night`)
    await openCard(card); await openDefault(card)
    const fill = card.getByRole('group', { name: 'Fill all rows at once' }); await fill.getByLabel('Weekday, all rows').fill(String(a)); await fill.getByLabel('More for each next guest').fill('100'); await fill.getByRole('button').click()
    await card.getByRole('button', { name: 'Update price' }).click(); await until(async () => (await prop(t)).pricing.tiers.at(-1).price > a)
    p = await prop(t); assert.deepEqual([p.pricing.tiers.at(-1).price, p.cardPrice], [a + 100 * (p.pricing.tiers.at(-1).guests - 1), `Starting From ₹${a.toLocaleString('en-IN')} / night`], tag); assert.equal(await card.locator('.pr-st').count(), 0)
    // the website, for a visitor
    for (const [title, want] of [[`Old price ${tag}`, `₹${a.toLocaleString('en-IN')}`], [t, `${most} guests`]]) { const r = await fetch(`${BASE}/property/${(await prop(title)).id}`), html = (await r.text()).replace(/<!-- -->/g, ''); assert.equal(r.status, 200); assert.ok(html.includes(want), `${title}: ${want}`) }
  }
  // hotel: prices per room category, one of them with a date of its own
  await tags.getByRole('button', { name: /Hotels \(2\)/ }).click(); await openCard(cardOf('Hotel without rooms')); assert.equal(await cardOf('Hotel without rooms').locator('.pr-tabs').count(), 0)
  await cardOf('Hotel without rooms').getByText('This hotel has no room categories yet').waitFor()
  const hotel = cardOf('Tag Hotel'); await openDefault(hotel); const deluxe = hotel.getByRole('group', { name: 'Deluxe prices' }); await deluxe.getByLabel('Weekend price per night').fill('4200')
  await hotel.getByRole('button', { name: 'Update price' }).click(); await until(async () => (await prop('Tag Hotel')).roomTypes[1].weekendPrice === 4200)
  await goTab(hotel, 'Calendar'); await hotel.getByRole('group', { name: 'Room category' }).getByRole('button', { name: 'Deluxe' }).click(); await hotel.getByRole('region', { name: 'Price calendar of Deluxe' }).waitFor(); const hc = calendar(page, hotel); await hc.pick(isoDay(3)); assert.equal(await hc.side.getByLabel('More for each next guest').count(), 0, 'hotel rooms have their extra guest charge'); await hc.price('Price for 2 guests').fill('5000'); await hc.hit('Save price'); await hc.says(/Updated ✓/)
  assert.deepEqual((await prop('Tag Hotel')).roomTypes.map(r => [r.price, r.weekendPrice, r.dates]), [[2800, 3300, undefined], [3600, 4200, { [isoDay(3)]: 5000 }]].map(r => r))

  // a hidden tag keeps its prices here; the properties of a deleted tag are farmhouses with the same prices
  const before = (await prop('Old price Farmstays')).pricing
  await api.saveContent(c => { c.stayTypes.extra = c.stayTypes.extra.filter(e => e.id !== 'tag:farmstay'); c.stayTypes.hotel = { ...c.stayTypes.hotel, hidden: true, hid: [] } })
  await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await tags.getByRole('button', { name: /Farmhouses \(4\)/ }).click()
  await cardOf('Old price Farmstays').getByText(/₹8,500/).first().waitFor(); assert.deepEqual((await prop('Old price Farmstays')).pricing, before)
  await tags.getByRole('button', { name: /Airbnb \(2\)/ }).click(); await cardOf('Old price Airbnb').getByText(/₹5,200/).first().waitFor()
  assert.deepEqual(page.errors, [])
})

test('hotel rooms: 2 guests in the price, 1 pays less, more pay extra or are not allowed; only for hotels', async () => {
  const api = await adminApi(), T = 'Occupancy Hotel', prop = async (t = T) => (await api.content()).properties.find(p => p.title === t)
  const tag = { id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🏨', points: '', color: '#c24a08', soft: '#fff4ea', showTag: true }
  await api.saveContent(c => {
    const base = c.properties.find(p => p.propertyType !== 'tag:hotel'), id = c.nextPropertyId
    const mine = p => [T, 'Plain Farm'].includes(p.title); c.trash = [...(c.trash ?? []), ...c.properties.filter(mine)]; c.properties = c.properties.filter(p => !mine(p)) // from an earlier run
    c.stayTypes = { ...(c.stayTypes ?? {}), extra: [...(c.stayTypes?.extra ?? []).filter(e => e.id !== tag.id), tag] }
    c.properties = [{ ...base, id, title: T, cardTitle: T, code: '', slug: '', hidden: false, propertyType: 'tag:hotel', guests: '3 Guests', bookedDates: [], pricing: undefined, roomTypes: [{ name: 'Standard', price: 2800, weekendPrice: 3300, count: 8, guests: 2 }, { name: 'Deluxe', price: 3600, count: 6, guests: 3 }] },
      { ...base, id: String(Number(id) + 1), title: 'Plain Farm', cardTitle: 'Plain Farm', code: '', slug: '', hidden: false, propertyType: 'Farmhouse', guests: 'Up to 10 Guests', roomTypes: [], bookedDates: [], pricing: { mode: 'night', price: 9000, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [5, 6] } }, ...c.properties]
  })
  const farm = (await prop('Plain Farm')).pricing, page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  const tab = t => page.locator('nav.adm-tabs button', { hasText: t }).first().click(), card = page.getByRole('region', { name: T, exact: true })
  await tab('Pricing'); await openDefault(card)
  const std = card.getByRole('group', { name: 'Standard prices' }), dlx = card.getByRole('group', { name: 'Deluxe prices' }), up = card.getByRole('button', { name: 'Update price' }), f = (g, l) => g.getByLabel(l, { exact: true })
  const until = async ok => { for (let i = 0; i < 40; i++) { if (await ok()) return; await page.waitForTimeout(250) } assert.fail('not saved: ' + ok) }
  // empty = the price of 2 guests; a room for 2 has no price for 3 until it takes them
  assert.deepEqual([await f(std, 'Weekday price per night').inputValue(), await f(std, 'Weekday price for 1 guest').getAttribute('placeholder'), await f(std, 'Weekend price for 1 guest').getAttribute('placeholder')], ['2800', '2,800', '3,300'])
  const yes = g => g.getByRole('button', { name: 'Allowed', exact: true }), no = g => g.getByRole('button', { name: 'Not allowed' }), charge = g => f(g, 'Per extra guest, per night'), most = g => g.locator('output').innerText()
  assert.deepEqual([await no(std).getAttribute('aria-pressed'), await charge(std).count(), await yes(dlx).getAttribute('aria-pressed'), await most(dlx)], ['true', 0, 'true', '3']); await dlx.getByText('No charge yet: 3 guests pay the same as 2.').waitFor()
  // mistakes: named, nothing saved
  const refused = async text => { await up.click(); await card.locator('.pr-def .pr-uprow').getByText(text).waitFor() }
  await f(std, 'Weekday price for 1 guest').fill('2900'); await refused('Standard: 1 guest (₹2,900) cannot cost more than 2 guests (₹2,800)')
  await f(std, 'Weekday price for 1 guest').fill('-5'); await std.getByText('A minus sign is not allowed here.').waitFor(); await refused('A minus sign')
  await f(std, 'Weekday price for 1 guest').fill(''); await f(std, 'Weekend price for 1 guest').fill('3000'); await refused('enter the weekday price for 1 guest too')
  await f(std, 'Weekend price for 1 guest').fill(''); await charge(dlx).fill('-500'); await refused('A minus sign')
  assert.ok(!(await prop()).roomTypes.some(r => r.onePrice || r.extraPerson))
  // saved; an empty weekend box keeps the difference of the weekday
  await f(std, 'Weekday price for 1 guest').fill('2500'); assert.equal(await f(std, 'Weekend price for 1 guest').getAttribute('placeholder'), '3,000')
  await f(dlx, 'Weekday price for 1 guest').fill('3200'); await charge(dlx).fill('500'); await dlx.getByText('3 guests pay ₹4,100.').waitFor(); await dlx.getByRole('button', { name: 'One guest more' }).click(); assert.equal(await most(dlx), '4')
  await yes(std).click(); await charge(std).fill('400'); await std.getByText('3 guests pay ₹3,200, weekend ₹3,700.').waitFor()
  await shot(card, 'occ.png'); await up.click(); await until(async () => (await prop()).roomTypes[1].extraPerson === 500)
  let r = (await prop()).roomTypes; assert.deepEqual([r[0].onePrice, r[0].extraPerson, r[0].included, r[0].guests, r[0].price, r[1].onePrice, r[1].guests, (await prop()).cardPrice], [2500, 400, 2, 3, 2800, 3200, 4, 'Starting From ₹2,800 / night'])
  // what a stay costs: Thursday + Friday, one and more rooms, a date with its own price
  await goTab(card, 'Check a stay'); const t = card.locator('.pr-try'), sum = t.locator('.pr-sum')
  const total = async (a, b, people, rooms, want) => { await f(t, 'Check-in').fill(a); await f(t, 'Check-out').fill(b); await f(t, 'Guests').fill(String(people)); await f(t, 'Rooms').fill(String(rooms)); await search(card); await sum.locator('.tot', { hasText: want }).waitFor() }
  await total(FROM, TO, 1, 1, '₹5,500'); await total(FROM, TO, 2, 1, '₹6,100'); await total(FROM, TO, 3, 1, '₹6,900'); await total(FROM, TO, 5, 2, '₹13,000'); await total(FROM, TO, 4, 2, '₹12,200'); await total(FROM, TO, 1, 2, '₹11,000')
  await goTab(card, 'Calendar'); await card.getByRole('region', { name: 'Price calendar of Standard' }).waitFor(); const c = calendar(page, card); await c.range('2035-05-08', '2035-05-08'); await c.price('Price for 2 guests').fill('5000'); await c.hit('Save price'); await c.says(/Updated ✓/); await goTab(card, 'Check a stay')
  await total('2035-05-08', '2035-05-09', 1, 1, '₹4,700'); await total('2035-05-08', '2035-05-09', 2, 1, '₹5,000'); await total('2035-05-08', '2035-05-09', 3, 1, '₹5,400')

  // not allowed again: the charge goes too, and three guests are refused in the check and in a booking
  await goTab(card, 'Default price'); await no(std).click(); assert.equal(await charge(std).count(), 0); await up.click(); await until(async () => (await prop()).roomTypes[0].guests === 2); r = (await prop()).roomTypes; assert.ok(!r[0].extraPerson && !r[0].included); assert.equal(r[1].extraPerson, 500)
  await goTab(card, 'Check a stay'); await f(t, 'Guests').fill('3'); await f(t, 'Guests').press('Enter'); await sum.getByText('1 room takes up to 2 guests.').waitFor()

  assert.equal(await page.getByText('Unsaved changes').count(), 0) // both parts were updated: nothing is left over
  // only hotels have it, and nothing changed for the farmhouse
  const other = page.getByRole('region', { name: 'Plain Farm', exact: true }); await openDefault(other); await other.locator('.pr-tier').first().waitFor(); assert.equal(await other.getByText('More than 2 guests').count(), 0); assert.deepEqual((await prop('Plain Farm')).pricing, farm)
  // website: the prices of the room, and the estimate for exactly 1, 2 or 3 guests
  const site = await newPage(MOBILE), d = nextThursday(), e = new Date(d); e.setDate(e.getDate() + 1); await site.goto(`${BASE}/property/${(await prop()).id}`)
  await site.getByText('1 guest ₹2,500 · 2 guests ₹2,800 / night').first().waitFor(); await site.getByText('1 guest ₹3,000 · 2 guests ₹3,300 / night').first().waitFor()
  const rc = n => site.locator('.rc-card').filter({ has: site.getByRole('heading', { name: n, exact: true }) }); assert.match(await rc('Deluxe').innerText(), /includes 2 guests[\s\S]*₹500/); assert.doesNotMatch(await rc('Standard').innerText(), /extra guest/i)
  await shot(site.getByText('1 guest ₹2,500').first().locator('xpath=../..'), 'occ-site.png')
  // a new booking gets the amount of its number of guests
  await tab('Bookings'); await page.getByRole('button', { name: '+ New booking', exact: true }).click(); const b = l => page.getByLabel(l, { exact: true })
  await b('Property name and code *').selectOption((await prop()).id); await page.getByLabel(/^Room category/).first().selectOption('Deluxe'); await b('Check-in date *').fill(iso(d)); await b('Check-out date *').fill(iso(e))
  const people = b('Number of people *'); for (const [n, want] of [['1', 'Use ₹3,200'], ['2', 'Use ₹3,600'], ['3', 'Use ₹4,100']]) { await people.fill(n); await page.getByRole('button', { name: want }).waitFor() }
  await page.getByLabel(/^Room category/).first().selectOption('Standard'); await page.getByRole('button', { name: /^Use ₹/ }).waitFor({ state: 'detached' }) // 3 guests are not allowed there
  assert.deepEqual([page.errors, site.errors], [[], []])
})

test('12 rows, but 25 guests are allowed: a charge per extra guest, for every day and for single dates', async () => {
  const api = await adminApi(), tiers = Array.from({ length: 12 }, (_, i) => ({ guests: i + 1, price: 18000, weekendPrice: 24000 }))
  // earlier tests can have removed the first property
  const id = (await api.content()).properties.find(p => p.propertyType === 'Farmhouse' && !p.roomTypes?.length).id
  await api.saveContent(c => Object.assign(c.properties.find(p => p.id === id), { hidden: false, guests: 'Up to 25 Guests', bookedDates: [], pricing: { mode: 'guests', price: 0, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [], tiers, dates: {} } }))
  const prop = async () => (await api.content()).properties.find(p => p.id === id), title = (await prop()).title
  const page = await newPage(); page.setDefaultTimeout(12000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.getByLabel('Search property').fill(title)
  const card = page.locator('.pr-card').first(); await card.locator('.pr-def').waitFor(); const f = n => card.getByLabel(n, { exact: true }), up = card.getByRole('button', { name: 'Update price' }), until = async ok => { for (let i = 0; i < 60 && !(await ok()); i++) await page.waitForTimeout(200); assert.ok(await ok()) }
  await card.getByText('13–25 guests: no price yet.').waitFor()
  // typed, but not put into the list: Update says so, nothing is saved
  await f('Weekday, all rows').fill('22000'); await f('More for each next guest').fill('1000'); await card.getByText('Not in the list yet: click “Fill 12 rows”.').waitFor(); await f('Per extra guest (above 12)').fill('800'); await shot(card, 'extra-default.png')
  await up.click(); await card.getByText(/^Not updated: .*Click “Fill 12 rows” first/).waitFor(); assert.equal((await prop()).pricing.extraPerson, 0)
  await card.getByRole('button', { name: 'Fill 12 rows' }).click(); await card.getByText('13–25 guests: the price of 12 guests + ₹800 for every guest above 12.').waitFor(); await up.click(); await until(async () => (await prop()).pricing.extraPerson === 800)
  assert.deepEqual((await prop()).pricing.tiers.map(t => t.price), tiers.map((_, i) => 22000 + 1000 * i))
  // one date: another charge, alone and together with a price
  await goTab(card, 'Calendar'); const c = calendar(page, card), each = c.side.getByLabel('Per extra guest', { exact: true })
  await c.pick(isoDay(5)); assert.equal(await each.getAttribute('placeholder'), '800'); await each.fill('0'); await c.hit('Save price'); await c.says(/Per extra guest: must be more than 0/); await each.fill('1500'); await shot(card, 'extra-calendar.png'); await c.hit('Save price'); await c.says(/Updated ✓/); assert.deepEqual((await prop()).pricing.dates[isoDay(5)], { extra: 1500 })
  await goTab(card, 'Check a stay'); const total = async (a, z, n, want) => { await f('Check-in').fill(a); await f('Check-out').fill(z); await f('Guests').fill(String(n)); await search(card); await card.locator('.pr-sum .tot').getByText(want).waitFor() }
  await total(isoDay(8), isoDay(9), 12, '₹33,000'); await total(isoDay(8), isoDay(9), 25, '₹43,400'); await total(isoDay(5), isoDay(7), 14, '₹70,600') // 2 × 33,000 + 2 × 1,500 + 2 × 800
  // a new default price keeps it; "Usual price again" takes it away
  await goTab(card, 'Default price'); await f('Per extra guest (above 12)').fill('900'); await up.click(); await until(async () => (await prop()).pricing.extraPerson === 900); assert.deepEqual((await prop()).pricing.dates[isoDay(5)], { extra: 1500 })
  await goTab(card, 'Calendar'); await c.pick(isoDay(5)); await c.hit('Usual price again'); await c.says(/usual price again/); assert.ok(!(await prop()).pricing.dates[isoDay(5)])
  // the most guests are changed here too: saved with the price, the same number as in the property and on the website
  await goTab(card, 'Default price'); const most = f('Most guests allowed'); assert.equal(await most.inputValue(), '25'); await most.fill(''); await most.blur(); assert.equal(await most.inputValue(), '25', 'left empty: the old number'); assert.ok(await up.isDisabled())
  await most.fill('30'); await card.getByText('13–30 guests: the price of 12 guests').waitFor(); await shot(card, 'most-guests.png'); await up.click(); await until(async () => (await prop()).guests === 'Up to 30 Guests'); assert.equal((await prop()).pricing.extraPerson, 900)
  await goTab(card, 'Check a stay'); await total(isoDay(8), isoDay(9), 30, '₹49,200'); await goTab(card, 'Default price'); await most.fill('10'); await card.getByText('Rows above 10 guests are not used').waitFor(); await up.click(); await until(async () => (await prop()).guests === 'Up to 10 Guests'); assert.equal((await prop()).pricing.tiers.length, 12)
  await goTab(card, 'Check a stay'); await f('Guests').fill('11'); await search(card); await card.getByText('This property takes up to 10 guests.').waitFor(); await goTab(card, 'Default price'); await most.fill('25'); await up.click(); await until(async () => (await prop()).guests === 'Up to 25 Guests')
  const phone = await newPage(MOBILE); await uiLogin(phone); await phone.evaluate(() => [...document.querySelectorAll('nav.adm-tabs button.tab')].find(b => b.textContent.includes('Pricing')).click()); await phone.getByLabel('Search property').fill(title); const pc = phone.locator('.pr-card').first(); await pc.locator('.pr-def').waitFor(); await shot(pc, 'extra-phone.png'); assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual([...page.errors, ...phone.errors], [])
})

test('a charge per extra guest in an Airbnb (how many guests the price is for) and in a villa with one old price', async () => {
  const api = await adminApi(), flat = price => ({ mode: 'night', price, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [] })
  await api.saveContent(c => { const base = c.properties[0], id = Math.max(...c.properties.map(p => Number(p.id) || 0)) + 1; c.properties.push(...[['Extra Airbnb', 'Hotel', 5, 5200], ['Extra Villa', 'tag:villa', 18, 16000]].map(([title, propertyType, n, price], i) => ({ ...base, id: String(id + i), title, cardTitle: title, code: '', slug: '', hidden: false, propertyType, guests: `Up to ${n} Guests`, roomTypes: [], bookedDates: [], pricing: flat(price) }))) })
  const prop = async t => (await api.content()).properties.find(p => p.title === t)
  const page = await newPage(); page.setDefaultTimeout(12000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click()
  const card = page.locator('.pr-card').first(), f = n => card.getByLabel(n, { exact: true }), up = card.getByRole('button', { name: 'Update price' }), until = async ok => { for (let i = 0; i < 60 && !(await ok()); i++) await page.waitForTimeout(200); assert.ok(await ok()) }
  const show = async t => { await page.getByLabel('Search property').fill(t); await card.locator('.pr-def').waitFor(); await card.getByText(t).first().waitFor() }
  const total = async (n, want, from = 8) => { await f('Check-in').fill(isoDay(from)); await f('Check-out').fill(isoDay(from + 1)); await f('Guests').fill(String(n)); await search(card); await card.locator('.pr-sum .tot').getByText(want).waitFor() }
  await show('Extra Airbnb'); await card.getByText('All 5 guests are in the price').waitFor(); const less = card.getByRole('button', { name: 'One guest less in the price' })
  await less.click(); await less.click(); await less.click(); await card.getByText('3–5 guests: no price yet.').waitFor(); await f('Per extra guest (above 2)').fill('700'); await card.getByText('3–5 guests: the price + ₹700 for every guest above 2.').waitFor(); await shot(card, 'extra-airbnb.png')
  await up.click(); await until(async () => (await prop('Extra Airbnb')).pricing.extraPerson === 700); assert.deepEqual((await prop('Extra Airbnb')).pricing.tiers.map(t => [t.guests, t.price]), [[1, 5200], [2, 5200]])
  await goTab(card, 'Calendar'); let c = calendar(page, card); await c.pick(isoDay(5)); await c.price('Price per night').fill('6000'); await c.side.getByLabel('Per extra guest', { exact: true }).fill('900'); await c.hit('Save price'); await c.says(/Updated ✓/)
  await goTab(card, 'Check a stay'); await total(2, '₹5,200'); await total(5, '₹7,300'); await total(4, '₹7,800', 5)
  // three guests in the price: the date keeps its own prices
  await goTab(card, 'Default price'); await card.getByRole('button', { name: 'One guest more in the price' }).click(); await up.click(); await until(async () => (await prop('Extra Airbnb')).pricing.tiers.length === 3)
  await goTab(card, 'Check a stay'); await total(3, '₹5,200'); await total(4, '₹5,900')

  await show('Extra Villa'); await goTab(card, 'Default price'); await card.getByText('13–18 guests: now the prices in the list below.').waitFor(); assert.equal(await card.locator('.pr-tier[data-guests]').count(), 20)
  await f('Per extra guest (above 12)').fill('1000'); await card.getByText('13–18 guests: the price of 12 guests + ₹1,000').waitFor(); assert.equal(await card.locator('.pr-tier[data-guests]').count(), 12); await shot(card, 'extra-villa.png')
  await up.click(); await until(async () => (await prop('Extra Villa')).pricing.extraPerson === 1000); assert.equal((await prop('Extra Villa')).pricing.tiers.length, 12)
  await goTab(card, 'Calendar'); c = calendar(page, card); await c.pick(isoDay(5)); assert.equal(await c.side.getByLabel('Per extra guest', { exact: true }).getAttribute('placeholder'), '1,000')
  await goTab(card, 'Check a stay'); await total(12, '₹16,000'); await total(18, '₹22,000'); assert.deepEqual(page.errors, [])
})

test('hotel calendar: 1 guest, 2 guests and extra guests have their own price on chosen dates', async () => {
  const api = await adminApi(), room = (name, price, guests) => ({ name, price, count: 2, guests, features: '', images: [], amenities: [], bookedDates: [] })
  await api.saveContent(c => { const id = Math.max(...c.properties.map(p => Number(p.id) || 0)) + 1; c.properties.push({ ...c.properties[0], id: String(id), title: 'Dates Hotel', cardTitle: 'Dates Hotel', code: '', slug: '', hidden: false, propertyType: 'tag:hotel', guests: '3 Guests', bookedDates: [], pricing: undefined, roomTypes: [room('Standard', 2800, 2), room('Deluxe', 3600, 3)] }) })
  const rooms = async () => (await api.content()).properties.find(p => p.title === 'Dates Hotel').roomTypes
  const page = await newPage(); page.setDefaultTimeout(12000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.getByLabel('Search property').fill('Dates Hotel')
  const card = page.locator('.pr-card').first(); await card.locator('.pr-def').waitFor(); await goTab(card, 'Calendar'); const c = calendar(page, card), each = c.side.getByLabel('Per extra guest', { exact: true }), pickRoom = n => card.getByRole('group', { name: 'Room category' }).getByRole('button', { name: n }).click()
  // ten dates at once
  await pickRoom('Deluxe'); await c.range(isoDay(10), isoDay(19)); await c.side.getByText('10 dates chosen').waitFor()
  await c.price('Price for 1 guest').fill('5000'); await c.hit('Save price'); await c.says(/1 guest \(₹5,000\) cannot cost more than 2 guests \(₹3,600\)/)
  await c.price('Price for 1 guest').fill('4000'); await c.price('Price for 2 guests').fill('4500'); await each.fill('900'); await shot(card, 'hotel-dates.png'); await c.hit('Save price'); await c.says(/Price saved for 10 dates\. Updated ✓/)
  // the charge is only in the calendar: both tabs say what the other dates cost
  await goTab(card, 'Default price'); const dlx = card.getByRole('group', { name: 'Deluxe prices' }); await dlx.getByText(/Extra guests pay only on 10 dates \(/).waitFor(); await dlx.getByText('On all other dates 3 guests pay the same as 2.').waitFor(); await shot(card, 'hotel-only-dates.png')
  let r = (await rooms())[1]; assert.deepEqual([r.dates, r.oneDates, r.extraDates].map(o => [Object.keys(o).length, o[isoDay(10)], o[isoDay(19)]]), [[10, 4500, 4500], [10, 4000, 4000], [10, 900, 900]]); assert.ok(!(await rooms())[0].oneDates); assert.equal(r.price, 3600)
  const f = n => card.getByLabel(n, { exact: true }), total = async (a, z, n, want, count = 1) => { await goTab(card, 'Check a stay'); await f('Room category').selectOption('Deluxe'); await f('Check-in').fill(isoDay(a)); await f('Check-out').fill(isoDay(z)); await f('Rooms').fill(String(count)); await f('Guests').fill(String(n)); await search(card); await card.locator('.pr-sum .tot').getByText(want).waitFor() }
  await total(10, 11, 1, '₹4,000'); await total(10, 11, 2, '₹4,500'); await total(10, 11, 3, '₹5,400'); await total(19, 21, 1, '₹7,600'); await total(19, 21, 3, '₹9,000'); await total(10, 11, 5, '₹9,900', 2); await total(25, 26, 1, '₹3,600')
  // only the charge on one more date; only two guests in a Standard room; everything back to usual
  await goTab(card, 'Calendar'); await pickRoom('Deluxe'); await c.pick(isoDay(22)); await each.fill('700'); await c.hit('Save price'); await c.says(/Updated ✓/); await total(22, 23, 3, '₹4,300')
  await goTab(card, 'Calendar'); await pickRoom('Standard'); await c.pick(isoDay(10)); assert.equal(await each.count(), 0); await c.side.getByText('More than 2 guests are not allowed in this room.').waitFor(); await c.side.getByRole('button', { name: 'Clear' }).click()
  // Standard: allowed (not saved), a charge on a date, then the default price saved: nothing is lost
  await goTab(card, 'Default price'); const std = card.getByRole('group', { name: 'Standard prices' }), up = card.getByRole('button', { name: 'Update price' }); await std.getByRole('button', { name: 'Allowed', exact: true }).click(); await goTab(card, 'Calendar'); await pickRoom('Standard'); await c.pick(isoDay(12)); await each.fill('600')
  await c.side.getByText('Not saved yet: click “Save price”.').waitFor(); await c.side.getByText('on other dates 3 guests pay the same as 2').waitFor(); await shot(card, 'hotel-not-saved.png')
  const q = page.getByRole('dialog', { name: 'This price is not saved' }); await card.locator('.pr-tabs').getByRole('button', { name: 'Default price' }).click(); await q.getByRole('button', { name: 'Stay here' }).click(); await q.waitFor({ state: 'detached' }); assert.equal(await each.inputValue(), '600')
  await c.hit('Save price'); await c.says(/Updated ✓/); assert.deepEqual((await rooms())[0].extraDates, { [isoDay(12)]: 600 }); await goTab(card, 'Default price'); await up.click(); for (let i = 0; i < 50 && (await rooms())[0].guests !== 3; i++) await page.waitForTimeout(200)
  assert.equal((await rooms())[0].guests, 3); assert.deepEqual((await rooms())[0].extraDates, { [isoDay(12)]: 600 }); await std.getByText(/Extra guests pay only on 1 date \(/).waitFor()
  await std.getByLabel('Per extra guest, per night').fill('300'); assert.equal(await std.getByText(/Extra guests pay only/).count(), 0); await up.click(); for (let i = 0; i < 50 && (await rooms())[0].extraPerson !== 300; i++) await page.waitForTimeout(200); assert.deepEqual((await rooms())[0].extraDates, { [isoDay(12)]: 600 }); await goTab(card, 'Calendar')
  await pickRoom('Deluxe'); await c.range(isoDay(10), isoDay(19)); await c.hit('Usual price again'); await c.says(/usual price again/); r = (await rooms())[1]; assert.deepEqual([r.dates, r.oneDates, r.extraDates], [undefined, undefined, { [isoDay(22)]: 700 }]); assert.deepEqual(page.errors, [])
})

test('a typed price that is not saved is asked about before another section opens', async () => {
  const api = await adminApi(), id = (await api.content()).properties.find(p => p.propertyType === 'Farmhouse' && !p.roomTypes?.length).id, tiers = Array.from({ length: 5 }, (_, i) => ({ guests: i + 1, price: 9000, weekendPrice: 0 }))
  await api.saveContent(c => Object.assign(c.properties.find(p => p.id === id), { title: 'Leave Farm', cardTitle: 'Leave Farm', hidden: false, guests: 'Up to 5 Guests', bookedDates: [], pricing: { mode: 'guests', price: 0, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [], tiers, dates: {} } }))
  const page = await newPage(); page.setDefaultTimeout(12000); await uiLogin(page); const section = n => page.locator('nav.adm-tabs button', { hasText: n }).first().click(), q = page.getByRole('dialog', { name: 'Leave without saving?' }), answer = async n => { await q.getByRole('button', { name: n }).click(); await q.waitFor({ state: 'detached' }) }
  const card = page.locator('.pr-card').first(), open = async () => { await section('Pricing'); await page.getByLabel('Search property').fill('Leave Farm'); await card.locator('.pr-def').waitFor() }
  // in the calendar
  await open(); await goTab(card, 'Calendar'); const c = calendar(page, card); await c.pick(isoDay(6)); await c.price('1 guest').fill('8000'); await section('Hero'); await q.waitFor(); await shot(page, 'leave-price.png'); await answer('Keep editing'); assert.equal(await c.price('1 guest').inputValue(), '8000')
  await page.getByRole('group', { name: 'Property type' }).getByRole('button', { name: /Farmhouses/ }).click(); await answer('Keep editing'); await page.getByRole('button', { name: 'Log out' }).click(); await answer('Keep editing')
  // the search and the filter: only when they hide this property
  const find = page.getByLabel('Search property'); await find.fill('City Hotel'); await answer('Keep editing'); assert.equal(await find.inputValue(), 'Leave Farm'); await page.locator('.tg-pill').click(); await answer('Keep editing')
  await find.fill(''); await page.waitForTimeout(300); assert.equal(await q.count(), 0, 'still on the page: nothing asked'); const mine = page.getByRole('region', { name: 'Leave Farm', exact: true }); assert.equal(await mine.getByLabel('New price: 1 guest', { exact: true }).inputValue(), '8000')
  await find.fill('City Hotel'); await answer('Leave'); assert.equal(await find.inputValue(), 'City Hotel'); await find.fill('Leave Farm'); await card.locator('.pr-def').waitFor(); assert.equal(await q.count(), 0)
  await goTab(card, 'Calendar'); await c.pick(isoDay(6)); await c.price('1 guest').fill('8000')
  await c.hit('Save price'); await c.says(/Updated ✓/); await section('Hero'); await page.getByLabel('Hero title').waitFor(); assert.equal(await q.count(), 0, 'saved: nothing asked')
  // amounts that were not put into the list
  await open(); await card.getByLabel('Weekday, all rows', { exact: true }).fill('9500'); await section('Hero'); await answer('Leave'); await page.getByLabel('Hero title').waitFor(); assert.equal((await api.content()).properties.find(p => p.id === id).pricing.tiers[0].price, 9000)
  await open(); await section('Hero'); await page.getByLabel('Hero title').waitFor(); assert.equal(await q.count(), 0); assert.deepEqual(page.errors, [])
})

test('contact form: the price for the chosen dates and guests, also before a property is chosen', async () => {
  const api = await adminApi(), flat = (price, x = {}) => ({ mode: 'night', price, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: [], ...x })
  await api.saveContent(c => {
    const base = c.properties[0], id = Math.max(...c.properties.map(p => Number(p.id) || 0)) + 1, make = (title, n, price, x) => ({ ...base, title, cardTitle: title, code: '', slug: '', hidden: false, propertyType: 'Farmhouse', guests: `Up to ${n} Guests`, roomTypes: [], bookedDates: [], pricing: flat(price), ...x })
    for (const p of c.properties) p.hidden = true
    c.properties.push(...[make('Quote Big', 20, 9000), make('Quote Small', 3, 2000), make('Quote Busy', 20, 1000, { bookedDates: [isoDay(31)] }), make('Quote Extra', 20, 5000, { pricing: flat(5000, { included: 4, extraPerson: 500 }) }), make('Quote Hotel', 3, 0, { propertyType: 'tag:hotel', guests: '3 Guests', pricing: undefined, roomTypes: [{ name: 'Deluxe', price: 3600, count: 2, guests: 6 }] }), make('Quote None', 20, 0), make('Quote C', 20, 11000), make('Quote D', 20, 12000)].map((p, i) => ({ ...p, id: String(id + i) })))
  })
  for (const [name, opts] of [['computer', undefined], ['phone', MOBILE]]) {
    const page = await newPage(opts); page.setDefaultTimeout(12000); await page.goto(`${BASE}/contact`); const form = page.locator('#contact-form'), rows = form.locator('.el li'), f = n => page.locator(`#contact-${n}`)
    await form.getByText('Choose your dates and number of guests to see the price.').waitFor(); await f('checkInDate').fill(isoDay(30)); await f('checkOutDate').fill(isoDay(32)); assert.equal(await rows.count(), 0)
    const options = await f('numberOfGuests').locator('option').evaluateAll(l => l.map(o => o.value)); await f('numberOfGuests').selectOption(options.includes('5') ? '5' : '5-10')
    await form.getByText('Price for your dates and guests:').waitFor(); await form.locator('.el').scrollIntoViewIfNeeded(); await shot(form, `contact-list-${name}.png`)
    const text = (await rows.allInnerTexts()).join('\n'); assert.match(text, /Quote Extra[\s\S]*₹11,000[\s\S]*Quote Big[\s\S]*₹18,000[\s\S]*Quote C[\s\S]*₹22,000/); assert.doesNotMatch(text, /Quote (Small|Busy|None)/)
    // a click chooses the property: its own price
    await rows.filter({ hasText: 'Quote Big' }).getByRole('button').click(); await form.getByText('Estimated price for your stay:').waitFor(); assert.match(await form.innerText(), /₹18,000/); assert.equal(await form.locator('.el').count(), 0); assert.ok(await f('numberOfGuests').inputValue())
    await form.locator('.rt').getByText('₹9,000').first().waitFor(); await form.locator('.rt').getByText('More than 20 guests, or want a better deal?').waitFor(); await shot(form, `contact-one-${name}.png`); await f('checkOutDate').fill(isoDay(33)); await form.getByText('₹27,000').first().waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(page.errors, [])
  }
})
