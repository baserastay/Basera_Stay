// A new hotel, from the first click to the website: what a farm never has (categories, amenities per category, dates per category).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, MOBILE, newPage, uiLogin, adminApi, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const PNG = 'public/icon-512.png', TITLE = 'Test Residency', props = page => page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).first()

test('hotel: listed from the admin panel, then on the website', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(9000); await uiLogin(page); await props(page).click(); await page.getByRole('button', { name: '+ Add New Property' }).first().click()
  const w = page.getByRole('dialog', { name: 'Add new property' }), step = s => w.locator('.wz-steps button', { hasText: s }).click(), f = l => w.getByLabel(l, { exact: true }), cat = n => w.getByRole('tab', { name: new RegExp(`^${n}`) }).click()
  // started as a farmhouse, with an own amenity: nothing of it is lost when it becomes a hotel
  await step('Details'); await w.getByLabel('Add your own amenity').fill('Rooftop cafe'); await w.getByLabel('Add your own amenity').press('Enter'); await step('Basics')
  await w.locator('.wz-type', { hasText: /Hotel$/ }).click()
  await w.getByLabel(/^Property name/).fill(TITLE); await w.getByLabel(/^Location shown/).fill('Sector 62, Noida'); await w.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e')
  assert.equal(await w.getByLabel(/price per night/i).count(), 0, 'prices of a hotel are in Pricing')
  await step('Rules'); const answers = () => w.locator('textarea').evaluateAll(l => l.map(e => e.value)); assert.ok((await answers()).some(a => /accommodates 2 guests/.test(a)))
  await w.getByLabel('FAQ 1 answer').fill('From noon.'); await step('Basics'); await f('Deluxe number of people').fill('3'); await step('Rules')
  assert.ok((await answers()).some(a => /Guests per room: Standard 2, Deluxe 3, Super Deluxe 2/.test(a)), 'the FAQ follows the categories, also after another one was edited'); assert.ok((await answers()).includes('From noon.'))
  await step('Photos'); for (const c of ['Standard', 'Deluxe', 'Super Deluxe']) { await cat(c); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.wz-ph').first().waitFor() }
  await step('Details'); await w.locator('textarea').first().fill('A quiet hotel close to the metro, made for a test only.')
  await cat('Standard'); assert.equal(await w.locator('.chip.on', { hasText: 'Rooftop cafe' }).count(), 1); await w.locator('.chip.on').click(); await w.getByText('No amenities chosen for “Standard”').waitFor()
  await cat('Deluxe'); await w.locator('.chip', { hasText: 'Free Wi-Fi' }).click(); await cat('Super'); await w.locator('.chip', { hasText: 'Smart TV' }).click(); await w.getByRole('button', { name: 'Add these to every category' }).click()
  assert.equal(await w.getByText(/^No amenities chosen/).count(), 0); await cat('Standard'); assert.equal(await w.locator('.chip.on').count(), 2); for (let i = 0; i < 2; i++) await w.locator('.chip.on').first().click()
  await page.setViewportSize({ width: 360, height: 740 }); assert.ok(await w.locator('.wz-body').evaluate(e => e.scrollWidth <= e.clientWidth), 'fits a phone'); await page.setViewportSize({ width: 1366, height: 900 })
  await step('Review'); await w.getByRole('button', { name: /^Create/ }).click(); await w.waitFor({ state: 'detached' }); await page.getByText('Saved ✓').first().waitFor()
  const get = async () => (await api.content().catch(() => api.content())).properties.find(p => p.title === TITLE); let p = await get()
  // Pricing opens with this hotel only; until a price is set the website says "Price on request"
  assert.deepEqual([p.price, p.cardPrice, p.roomTypes.map(r => r.price)], ['', '', [0, 0, 0]]); const pc = page.getByRole('region', { name: TITLE, exact: true }), rate = n => pc.getByRole('group', { name: `${n} prices`, exact: true }).getByLabel('Weekday price per night'), upd = pc.getByRole('button', { name: 'Update price' })
  await rate('Standard').waitFor(); await pc.getByText('No price yet', { exact: true }).first().waitFor(); assert.equal(await page.locator('.pr-card').count(), 1); if (process.env.STRICT_SHOT) await page.screenshot({ path: `${process.env.STRICT_SHOT}/hotel-pricing.png`, fullPage: true })
  const early = await newPage(); await early.goto(`${BASE}/property/${p.id}`); await early.locator('.rc-card').first().waitFor(); assert.equal(await early.locator('.rc-price', { hasText: 'Price on request' }).count(), 3); assert.doesNotMatch(await early.locator('body').innerText(), /₹0\b/); assert.match(await (await fetch(`${BASE}/llms.txt`)).text(), /Standard \(price on request\)/); await early.context().close()
  // a weekend price alone is not enough; one category after the other is fine
  await pc.getByRole('group', { name: 'Deluxe prices', exact: true }).getByLabel('Weekend price per night').fill('2500'); await pc.getByText(/Deluxe: enter the weekday price too/).first().waitFor(); await pc.getByRole('group', { name: 'Deluxe prices', exact: true }).getByLabel('Weekend price per night').fill('')
  await rate('Standard').fill('2000'); await upd.click(); await pc.getByText('Updated ✓ The website shows it now.').waitFor(); await pc.getByText('Some prices missing').waitFor(); p = await get(); assert.deepEqual([p.price, p.roomTypes.map(r => r.price)], ['Starting From ₹2,000', [2000, 0, 0]])
  await rate('Deluxe').fill('1800'); await rate('Super Deluxe').fill('4500'); await upd.click(); await pc.getByText('Some prices missing').waitFor({ state: 'detached' }); await pc.getByText('Updated ✓ The website shows it now.').waitFor(); p = await get(); assert.deepEqual(p.roomTypes.map(r => r.price), [2000, 1800, 4500])
  assert.match(p.code, /^HL\d{3}$/); assert.deepEqual([p.price, p.guests, p.showPool, p.beds], ['Starting From ₹1,800', '3 Guests', false, 0]); assert.deepEqual(p.roomTypes.map(r => r.amenities.length), [0, 3, 2])
  // the website: every category shows its own amenities, never those of another one
  const site = await newPage(); site.setDefaultTimeout(9000); await site.goto(`${BASE}/property/${p.id}`); const card = n => site.locator('.rc-card').filter({ has: site.getByRole('heading', { name: n, exact: true }) }), list = () => site.locator('.amenity-list')
  await card('Deluxe').waitFor(); assert.match(await list().innerText(), /Free Wi-Fi/); await card('Standard').click(); await list().waitFor({ state: 'detached' })
  await card('Super Deluxe').click(); await list().waitFor(); assert.match(await list().innerText(), /Smart TV/); assert.doesNotMatch(await list().innerText(), /Free Wi-Fi/)
  // search: open while one category is free all the time, closed when none is
  const block = l => api.saveContent(c => { c.properties.find(x => x.title === TITLE).roomTypes.forEach((r, i) => { r.bookedDates = l[i] }) }), a = iso(20), b = iso(21)
  const open = async want => {
    await site.goto(`${BASE}/Gallery`); await site.waitForLoadState('networkidle'); await site.locator('#gallery-check-in').fill(a); await site.locator('#gallery-check-out').fill(iso(22)); await site.locator('#gallery-guests').selectOption('2'); await site.locator('form.search-form button[type="submit"]').click()
    const at = site.locator('.pg-gallery').filter({ hasText: TITLE }).first(); await at.waitFor(); await site.waitForTimeout(500)
    // the smallest box that holds the name and the button of this card
    want(await at.getByText(TITLE).first().evaluate(e => { while (e && !e.querySelector('button')) e = e.parentElement; return e.innerText }))
  }
  await block([[a], [a, b], []]); await open(t => assert.doesNotMatch(t, /not available/i))
  await block([[a], [b], [a, b]]); await open(t => assert.match(t, /not available/i))
  // a hotel without categories is not saved
  await page.reload(); await props(page).click(); await page.locator('.pc-title', { hasText: TITLE }).click(); for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Remove room category 1' }).click()
  await page.getByRole('button', { name: /^Save changes/ }).first().click(); await page.getByText('a hotel needs at least one room category').first().waitFor(); assert.equal((await get()).roomTypes.length, 3)
  await api.saveContent(c => { c.properties = c.properties.filter(x => x.title !== TITLE) }); assert.deepEqual([...page.errors, ...site.errors], [])
})
