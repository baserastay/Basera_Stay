// Public website: pages, responsiveness, failure handling and the enquiry forms — in a real browser.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, newPage, adminApi, closeBrowser, uniq, isoDay, MOBILE } from './helpers.mjs'

after(closeBrowser)

const PAGES = ['/', '/Gallery', '/contact', '/property/1', '/property/3']

test('every public page loads without script errors or broken images, and never scrolls sideways (phone, tablet, laptop)', async () => {
  for (const viewport of [{ width: 360, height: 740 }, { width: 768, height: 1024 }, { width: 1366, height: 768 }]) {
    const page = await newPage({ viewport, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) })
    for (const p of PAGES) {
      const res = await page.goto(BASE + p, { waitUntil: 'load' })
      assert.equal(res.status(), 200, p)
      await page.waitForTimeout(400)
      const m = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        broken: [...document.images].filter(i => i.complete && i.currentSrc && i.naturalWidth === 0).map(i => i.currentSrc),
        noSrc: [...document.images].filter(i => !i.getAttribute('src')).length,
        text: document.body.innerText.trim().length,
      }))
      assert.ok(m.overflow <= 1, `${p} @${viewport.width}: no horizontal scroll (${m.overflow}px)`)
      assert.deepEqual(m.broken, [], `${p} @${viewport.width}: broken images`)
      assert.equal(m.noSrc, 0, `${p} @${viewport.width}: <img> without src`)
      assert.ok(m.text > 200, `${p} @${viewport.width}: page has content`)
    }
    assert.deepEqual(page.errors, [], `script errors @${viewport.width}`)
    await page.context().close()
  }
})

test('unknown pages and unknown / malformed property ids are real 404s with a way back; each property has its own title', async () => {
  for (const p of ['/nope', '/property/999999', '/property/%3Cscript%3E']) assert.equal((await fetch(BASE + p)).status, 404, p)
  assert.ok([400, 404].includes((await fetch(`${BASE}/property/%E0%A4%A`)).status), 'malformed URL is refused, not a crash')
  const page = await newPage()
  await page.goto(`${BASE}/property/999999`)
  await page.getByRole('link', { name: /see all stays/i }).waitFor()
  await page.goto(`${BASE}/property/1`)
  assert.match(await page.title(), /E2E Pool Farmhouse Gurgaon/)
  // "Back to Properties" must stay on the site even when the page was opened directly
  await page.getByRole('link', { name: /back to properties/i }).first().click()
  await page.waitForURL(/\/farmhouses-in-gurgaon$/)
  await page.context().close()
})

test('if the content API fails the pages still render (no blank page) and recover when it is back', async () => {
  const page = await newPage()
  let fail = true
  await page.route('**/api/content', route => (fail ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"error":"The database is not reachable right now."}' }) : route.continue()))
  for (const p of ['/', '/Gallery', '/property/1', '/contact']) {
    await page.goto(BASE + p)
    await page.waitForTimeout(500)
    assert.ok((await page.evaluate(() => document.body.innerText.trim().length)) > 200, `${p} is not blank`)
  }
  assert.deepEqual(page.errors, [])
  await page.context().close()
})

test('phone: the menu locks page scrolling, stays on screen and closes with Esc; keyboard focus is visible', async () => {
  const page = await newPage(MOBILE)
  await page.goto(BASE)
  await page.evaluate(() => window.scrollTo(0, 40))
  await page.getByRole('button', { name: 'Open menu' }).click()
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await menu.waitFor()
  await page.waitForTimeout(500) // Playwright scrolled to the button first, softly
  const y0 = await page.evaluate(() => scrollY)
  if (process.env.PW_BROWSER !== 'webkit') await page.mouse.wheel(0, 600) // not possible in phone WebKit
  const cdp = process.env.PW_BROWSER && process.env.PW_BROWSER !== 'chrome' ? null : await page.context().newCDPSession(page) // a real swipe can only be sent in Chrome
  if (cdp) for (const [type, y] of [['touchStart', 600], ['touchMove', 400], ['touchMove', 200], ['touchEnd', 200]])
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 30, y }] })
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(() => scrollY), y0, 'page did not scroll behind the menu')
  assert.ok(await menu.getByRole('button', { name: 'Close menu' }).isVisible())
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden', 'scroll lock released')

  // WebKit under Playwright: after a tap, or once the focused box is gone, Tab does nothing (on a bare page too), so start afresh; Tab alone skips links
  if (process.env.PW_BROWSER === 'webkit') await page.reload()
  await page.keyboard.press(process.env.PW_BROWSER === 'webkit' ? 'Alt+Tab' : 'Tab')
  await page.waitForTimeout(500) // some elements fade their outline in
  const outline = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${s.outlineStyle} ${s.outlineWidth}` })
  assert.match(outline, /solid [1-9]/, 'focused element has a visible outline')
  await page.context().close()
})

const fillEnquiry = async (page, name) => {
  await page.waitForLoadState('networkidle') // the form must be interactive before typing
  await page.locator('#enquiry-fullName').fill(name)
  await page.locator('#enquiry-phoneNumber').fill('+91 98765 43210')
  await page.locator('#enquiry-email').fill('guest@example.test')
  await page.locator('#enquiry-checkInDate').fill(isoDay(20))
  await page.locator('#enquiry-checkOutDate').fill(isoDay(22))
  await page.locator('#enquiry-message').fill('e2e enquiry')
}
const submit = page => page.locator('#enquiry button[type="submit"], form:has(#enquiry-fullName) button[type="submit"]').first()

test('property enquiry: one enquiry reaches the admin inbox even when the button is clicked repeatedly', async () => {
  const name = uniq('Guest')
  const page = await newPage()
  await page.goto(`${BASE}/property/1`)
  await fillEnquiry(page, name)
  const btn = submit(page)
  await btn.click({ clickCount: 3, delay: 25 }) // impatient triple-click
  await page.getByRole('dialog').getByText(/sent successfully/i).waitFor()
  const rows = await (await adminApi()).enquiries(name)
  assert.equal(rows.length, 1, 'exactly one enquiry stored')
  assert.equal(rows[0].propertyId, '1'); assert.equal(rows[0].checkIn, isoDay(20)); assert.equal(rows[0].checkOut, isoDay(22)); assert.equal(rows[0].status, 'new')
  assert.equal(page.context().emailCalls, 1, 'one email')
  assert.deepEqual(page.errors, [])
  await page.context().close()
})

test('property enquiry: empty / invalid input is refused in the form; past dates cannot be chosen', async () => {
  const page = await newPage()
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss() })
  await page.goto(`${BASE}/property/1`)
  await submit(page).click()
  await page.locator('#enquiry-fullName-error').waitFor()
  await fillEnquiry(page, '   ')
  await page.locator('#enquiry-checkInDate').fill('2020-01-01'); await page.locator('#enquiry-checkOutDate').fill('2020-01-03')
  await submit(page).click()
  await page.locator('#enquiry-checkInDate-error').waitFor()
  assert.equal(await page.locator('#enquiry-checkInDate').getAttribute('min'), isoDay(0))
  assert.equal(await page.getByRole('dialog').count(), 0, 'no success shown')
  assert.equal(dialogs, 0, 'no browser alert() popups')
  assert.equal(page.context().emailCalls || 0, 0)
  await page.context().close()
})

test('property enquiry: the visitor is told the truth — email down but saved = success; everything down = clear error, nothing lost', async () => {
  const name = uniq('EmailDown')
  let page = await newPage({ email: 'fail' })
  await page.goto(`${BASE}/property/2`)
  await fillEnquiry(page, name)
  await submit(page).click()
  await page.getByRole('dialog').getByText(/sent successfully/i).waitFor()
  assert.equal((await (await adminApi()).enquiries(name)).length, 1)
  await page.context().close()

  const name2 = uniq('AllDown')
  page = await newPage({ email: 'fail' })
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss() })
  await page.route('**/api/v1/enquiries', route => route.abort())
  await page.goto(`${BASE}/property/2`)
  await fillEnquiry(page, name2)
  await submit(page).click()
  await page.locator('[role="alert"]', { hasText: /call|whatsapp|try again/i }).first().waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await page.locator('#enquiry-fullName').inputValue(), name2, 'the form keeps what was typed')
  assert.equal(dialogs, 0)
  assert.equal((await (await adminApi()).enquiries(name2)).length, 0)
  await page.context().close()
})

test('contact page form: validates, sends once, and the enquiry reaches the admin inbox', async () => {
  const name = uniq('Contact')
  const page = await newPage(MOBILE)
  await page.goto(`${BASE}/contact`)
  const form = page.locator('#contact-form')
  await page.waitForLoadState('networkidle')
  await form.locator('button[type="submit"]').click()
  await page.locator('#contact-name-error').waitFor()
  await page.locator('#contact-name').fill(name)
  await page.locator('#contact-phone').fill('9876543210')
  await page.locator('#contact-email').fill('guest@example.test')
  await page.locator('#contact-checkInDate').fill(isoDay(10))
  await page.locator('#contact-checkOutDate').fill(isoDay(12))
  await page.locator('#contact-message').fill('contact e2e')
  await form.locator('button[type="submit"]').click()
  await page.getByText(/sent successfully/i).first().waitFor()
  const rows = await (await adminApi()).enquiries(name)
  assert.equal(rows.length, 1); assert.equal(rows[0].source, 'contact')
  assert.deepEqual(page.errors, [])
  await page.context().close()
})
