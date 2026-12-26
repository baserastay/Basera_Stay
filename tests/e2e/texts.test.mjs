// Website Texts: picture ↔ box, direct editing, original again, switch a line off, search, phone.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = async (p, n) => { if (process.env.STRICT_SHOT) await p.screenshot({ path: path.join(process.env.STRICT_SHOT, n), fullPage: false }) }

test('website texts: click in the picture, edit, save, original again, hide a line, search', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Website Texts' }).click()
  const pic = () => page.getByRole('group', { name: 'Picture of this place' }), box = l => page.getByRole('textbox', { name: l, exact: true }), tab = n => page.getByRole('group', { name: 'Page', exact: true }).getByRole('button', { name: n }).click()
  const save = async ok => { await page.getByRole('button', { name: /^Save changes/ }).click(); for (let i = 0; i < 40 && !ok((await api.content()).texts); i++) await page.waitForTimeout(250); assert.ok(ok((await api.content()).texts)) }
  const menu = await pic().getByRole('button').first(); assert.match(await menu.innerText(), /1\s*Farmhouse/); await shot(page, 'texts-d.png')
  await menu.click(); assert.ok(await box('Farmhouse link').evaluate(e => e === document.activeElement), 'picture → its box'); assert.equal(await box('Farmhouse link').inputValue(), 'Farmhouse', 'the box holds the words guests see')
  await box('Farmhouse link').fill('Villas'); await pic().getByRole('button', { name: /Villas/ }).waitFor(); await save(t => t['site.navFarmhouse'] === 'Villas')
  const site = await newPage(); await site.goto(BASE); await site.getByRole('link', { name: 'Villas' }).first().waitFor()
  // emptied and left: the original again
  await box('Farmhouse link').fill(''); assert.equal(await box('Farmhouse link').inputValue(), ''); await box('Farmhouse link').press('Tab'); assert.equal(await box('Farmhouse link').inputValue(), 'Farmhouse')
  await box('Hotel link').fill('Rooms'); await page.getByRole('button', { name: /Use the original: “Hotel”/ }).click(); assert.equal(await box('Hotel link').inputValue(), 'Hotel'); await save(t => !t['site.navFarmhouse'] && !t['site.navHotel'])
  // a line that can be switched off
  await page.getByRole('button', { name: /^Home page: line under the big title/ }).click(); const sw = page.getByRole('switch', { name: /^Show on the website/ }); await site.goto(BASE); const had = await site.locator('h1').first().innerText()
  await sw.click(); await save(t => t['site.heroH1Sub'] === '[hide]'); await site.goto(BASE); const now = await site.locator('h1').first().innerText(); assert.ok(now.length < had.length && !/hide/i.test(now), now)
  await page.getByRole('button', { name: /^Only my changes \(1\)/ }).click(); await page.getByText('Hidden', { exact: true }).first().waitFor(); await sw.click(); await page.getByText('You have not changed any text yet.').waitFor(); await page.getByRole('button', { name: /^Only my changes/ }).click(); await save(t => !t['site.heroH1Sub'])
  // search over all pages; every page opens and fits
  await page.getByLabel('Search website texts').fill('whatsapp'); assert.ok(await page.getByRole('textbox').count() > 8); await page.getByLabel('Search website texts').fill('zzzz'); await page.getByText(/^No text matches/).waitFor(); await page.getByLabel('Search website texts').fill('')
  const phone = await newPage(MOBILE); await uiLogin(phone); await phone.locator('nav.adm-tabs button', { hasText: 'Texts' }).click()
  for (const p of [page, phone]) for (const [i, n] of ['Menu', 'Property lists', 'Property page', 'Contact page', 'Guest reviews', 'Number of guests', 'Google'].entries()) {
    await p.getByRole('group', { name: 'Page', exact: true }).getByRole('button', { name: n }).click()
    for (let k = 0, all = p.locator('.tx-head'); k < await all.count(); k++) { if (await all.nth(k).getAttribute('aria-expanded') !== 'true') await all.nth(k).click(); assert.ok(await p.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), `${n} ${k} fits`)
      if (p === page && process.env.STRICT_SHOT) await p.locator('.tx-place.open').screenshot({ path: path.join(process.env.STRICT_SHOT, `tx-${i}-${k}.png`) }) }
    if (p === phone && i === 2) { await p.locator('.tx-head').nth(4).click(); await p.locator('.tx-place.open').evaluate(e => e.scrollIntoView()); await shot(p, 'texts-m.png') }
  }
  // "See it on the website" points at words that really are on that page
  await tab('Menu'); const bad = []; let found = 0
  for (const n of ['Menu', 'Property lists', 'Property page', 'Contact page', 'Guest reviews']) { await tab(n)
    for (let k = 0, all = page.locator('.tx-head'); k < await all.count(); k++) { if (await all.nth(k).getAttribute('aria-expanded') !== 'true') await all.nth(k).click()
      for (let m = 0, chips = pic().getByRole('button'); m < await chips.count(); m++) { await chips.nth(m).click(); const a = page.locator('.tx-foot a'); if (!await a.count()) continue; const h = await a.first().getAttribute('href'); found++; const [u, t] = h.split('#:~:text='); if (site.at !== u) { await site.goto(BASE + u); await site.waitForTimeout(400); site.at = u } const w = decodeURIComponent(t).toLowerCase().replace(/\s+/g, ' '); if (!(await site.evaluate(() => document.body.textContent)).toLowerCase().replace(/\s+/g, ' ').includes(w)) bad.push(`${u} ${w}`) } } }
  assert.deepEqual(bad, []); assert.ok(found > 25, `${found} links`); assert.deepEqual(page.errors, [])
})
