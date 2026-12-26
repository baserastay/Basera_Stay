// Every admin page on a laptop and a phone: opens, nothing wider than the screen, switches in line with their words.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const TABS = ['Overview', 'Properties', 'Hero', 'What Our Guests Say', 'Trusted', 'Send Us', 'Website Texts', 'Enquiries', 'Bookings', 'Revenue', 'Admin team', 'Recovery']
for (const [n, opts] of [['d', undefined], ['m', MOBILE]]) test(`admin pages look right (${n === 'd' ? 'laptop' : 'phone'})`, async () => {
  const page = await newPage(opts); page.setDefaultTimeout(8000); await uiLogin(page)
  const check = async name => {
    await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 0))
    if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `adm-${n}-${name}.png`), fullPage: true, clip: undefined })
    assert.ok(await page.evaluate(() => innerWidth <= screen.width && document.documentElement.scrollWidth <= innerWidth), `${name} fits`)
    const off = await page.locator('input[type=checkbox]').evaluateAll(l => l.filter(e => e.offsetParent && e.closest('label') && getComputedStyle(e.closest('label')).flexDirection === 'row').map(e => { const a = e.getBoundingClientRect(), b = e.closest('label').getBoundingClientRect(); return Math.abs(a.top + a.height / 2 - b.top - b.height / 2) }).filter(d => d > 2))
    assert.deepEqual(off, [], `${name}: switches in line`)
  }
  for (const [i, t] of TABS.entries()) { await page.locator('nav.adm-tabs button', { hasText: t }).first().click(); await check(i) }
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click(); await page.getByRole('button', { name: /^Edit/ }).first().click(); await check('edit')
  assert.deepEqual(page.errors, [])
})
