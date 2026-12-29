// New booking and Add new property: every field reachable, nothing wider than the screen, the save button always in view.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const SIZES = [['d', 1366, 900], ['t', 820, 1100], ['m', 390, 844]]
const shot = async (page, name) => { if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `look-${name}.png`) }) }

test('booking form: summary, ticks and save button on every screen size', async () => {
  const page = await newPage(); page.setDefaultTimeout(8000); await page.setViewportSize({ width: 1366, height: 900 }); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click(); await page.getByRole('button', { name: '+ New booking', exact: true }).click()
  const f = l => page.getByLabel(l, { exact: true }), side = page.getByRole('complementary', { name: 'Booking summary' }), save = page.getByRole('button', { name: 'Create booking and PDF' })
  await f('Property name and code *').selectOption({ index: 1 })
  assert.equal(await side.getByRole('button', { name: 'Stay, not finished' }).count(), 1)
  for (const [l, v] of [['Check-in date *', '2035-05-10'], ['Check-out date *', '2035-05-12'], ['People coming *', '6'], ['People staying *', '4'], ['Final amount (₹) *', '20000'], ['Token amount received (₹) *', '5000']]) await f(l).fill(v)
  await side.getByRole('button', { name: 'Stay, filled' }).waitFor(); assert.match(await side.innerText(), /Nights\s+2[\s\S]*15,000/)
  await side.getByRole('button', { name: /^Rules/ }).click(); await page.waitForTimeout(900)
  assert.ok(await page.getByRole('region', { name: 'Rules', exact: true }).evaluate(e => e.getBoundingClientRect().top >= document.querySelector('.adm-header').getBoundingClientRect().bottom), 'not under the header')
  for (const [n, width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    if (n === 'm') assert.ok(await page.locator('.bf-box input').evaluateAll(l => l.every(e => e.clientWidth >= 118)), 'date and time readable')
    for (const [k, part] of [['a', 'Property'], ['b', 'Stay'], ['c', 'Extra amenities (paid)']]) {
      await page.getByRole('region', { name: part, exact: true }).evaluate(e => e.scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(100); await shot(page, `book-${n}-${k}`)
      const b = await save.boundingBox(); assert.ok(b.y >= 0 && b.y + b.height <= height, `save button in view: ${n} ${part}`)
    }
    assert.ok(await page.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), `fits ${width}`)
  }
  assert.deepEqual(page.errors, [])
})

test('add new property: all six steps fit on every screen size', async () => {
  const page = await newPage(); page.setDefaultTimeout(8000); await page.setViewportSize({ width: 1366, height: 900 }); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click(); await page.getByRole('button', { name: /add (new )?property/i }).first().click()
  const w = page.getByRole('dialog', { name: 'Add new property' })
  for (const [n, width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    for (let i = 0; i < 6; i++) {
      await w.locator('.wz-steps button').nth(i).click(); await w.locator('.wz-body').evaluate(e => { e.scrollTop = 0 }); await shot(page, `prop-${n}-${i}`)
      assert.ok(await w.locator('.wz-body').evaluate(e => e.scrollWidth <= e.clientWidth), `step ${i} fits ${width}`)
      const b = await w.locator('.wz-foot .primary').boundingBox(); assert.ok(b.y + b.height <= height && b.x + b.width <= width, `button in view: ${n} ${i}`)
    }
    await w.locator('.wz-steps button').first().click(); await w.locator('.wz-body').evaluate(e => { e.scrollTop = 420 }); await shot(page, `prop-${n}-0b`)
  }
  assert.deepEqual(page.errors, [])
})
