// Add new property → Hotel: number of people for every room category.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)

test('hotel: number of people per category reaches the rules, FAQs, saved property and website', async () => {
  const api = await adminApi()
  // same tags as on the real website: Airbnb, and a Hotel tag of its own
  await api.saveContent(c => { const st = c.stayTypes ?? {}; c.stayTypes = { ...st, hotel: { ...st.hotel, label: 'Airbnb', one: 'Airbnb' }, extra: [{ id: 'tag:hotel', label: 'Hotels', one: 'Hotel', icon: '🛎️', points: '', color: '#a16207', soft: '#fbf3e2', showTag: true }] } })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click(); await page.getByRole('button', { name: /add (new )?property/i }).first().click()
  const w = page.getByRole('dialog', { name: 'Add new property' }), n = c => w.getByLabel(`${c} number of people`), step = s => w.locator('.wz-steps button', { hasText: s }).click()
  await w.locator('.wz-type', { hasText: 'Hotel' }).click(); assert.equal(await n('Standard').inputValue(), '2')
  await w.getByPlaceholder(/Raj Residency/).fill('E2E People Hotel'); await w.getByLabel(/^Location shown to guests/).fill('Sector 62, Noida'); await w.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e')
  await w.getByRole('button', { name: 'Remove Super Deluxe' }).click()
  await n('Deluxe').fill('0'); await w.getByRole('button', { name: 'Next →' }).click(); await w.getByText('Enter the number of people (1 to 50) for every category').waitFor()
  await n('Deluxe').fill('3'); await w.getByRole('button', { name: 'One person more' }).nth(1).click(); assert.equal(await n('Deluxe').inputValue(), '4')
  const shot = async (p, f) => { if (process.env.STRICT_SHOT) await p.screenshot({ path: path.join(process.env.STRICT_SHOT, f) }) }
  await n('Deluxe').scrollIntoViewIfNeeded(); await shot(page, 'hotel-people.png')
  await page.setViewportSize(MOBILE.viewport ?? { width: 390, height: 844 }); await n('Deluxe').scrollIntoViewIfNeeded(); await shot(page, 'hotel-people-m.png')
  assert.ok(await w.locator('.wz-body').evaluate(e => e.scrollWidth <= e.clientWidth), 'fits a phone'); await page.setViewportSize({ width: 1366, height: 900 })
  await step('Photos')
  for (const c of ['Standard', 'Deluxe']) {
    await w.getByRole('tab', { name: new RegExp(`^${c}`) }).click(); await w.locator('input[type=file]').first().setInputFiles('public/icon-512.png'); await w.locator('.wz-ph').first().waitFor()
  }
  await step('Details'); await w.locator('textarea').first().fill('A quiet hotel close to the metro, made for a test only.')
  await step('Rules'); const texts = await w.locator('input,textarea').evaluateAll(l => l.map(e => e.value))
  assert.ok(texts.includes('Maximum guests per room: Standard 2, Deluxe 4')); assert.ok(texts.some(t => /Guests per room: Standard 2, Deluxe 4/.test(t) && /depends/.test(t)))
  if (process.env.STRICT_SHOT) { await step('Basics'); await w.locator('.wz-type', { hasText: 'Farmhouse' }).click(); await w.locator('#wz-bedrooms').scrollIntoViewIfNeeded(); await shot(page, 'farm-size.png'); await w.locator('.wz-type', { hasText: 'Hotel' }).click() }
  await step('Review'); await w.getByText('up to 4 guests / room').waitFor(); await w.getByRole('button', { name: /create/i }).last().click(); await w.waitFor({ state: 'detached' })
  let p; for (let i = 0; i < 30 && !p; i++) { p = (await api.content()).properties.find(x => x.title === 'E2E People Hotel'); if (!p) await page.waitForTimeout(300) }
  assert.deepEqual(p.roomTypes.map(r => [r.name, r.guests]), [['Standard', 2], ['Deluxe', 4]]); assert.equal(p.guests, '4 Guests')
  // the property page of the website
  await page.goto(new URL(`/property/${p.id}`, page.url()).href); await page.getByText('👥 4 Guests').first().waitFor(); await page.getByText('👥 2 Guests').first().waitFor()
  await api.saveContent(c => { c.properties = c.properties.filter(x => x.title !== 'E2E People Hotel') })
})
