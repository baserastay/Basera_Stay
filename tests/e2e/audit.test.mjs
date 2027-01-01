// Full sweep: every public page and every admin section at seven screen widths, and the automatic accessibility check (axe).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { BASE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const WIDTHS = [320, 375, 430, 768, 1024, 1440, 1920]
const PAGES = ['/', '/Gallery', '/farmhouses-in-gurgaon', '/hotels-in-gurgaon', '/airbnb-in-gurgaon', '/contact', '/property/1', '/property/3', '/nope']
const open = width => newPage({ viewport: { width, height: width < 700 ? 740 : 900 }, reducedMotion: 'reduce', ...(width < 700 ? { isMobile: true, hasTouch: true } : {}) })

/** What sticks out of the screen, or nothing */
const tooWide = page => page.evaluate(() => {
  const w = document.documentElement.clientWidth
  if (document.documentElement.scrollWidth <= w + 1 && innerWidth <= screen.width + 1) return ''
  const e = [...document.body.querySelectorAll('*')].find(x => x.getBoundingClientRect().right > w + 1)
  return `${document.documentElement.scrollWidth}px of ${w}px: ${e?.outerHTML.slice(0, 160)}`
})
const axe = async (page, where) => {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(await (await import('node:fs/promises')).readFile(AXE, 'utf8'))
  const found = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], resultTypes: ['violations'] }))
  return found.violations.filter(v => ['serious', 'critical'].includes(v.impact)).flatMap(v => v.nodes.map(n => `${where} · ${v.id} · ${n.target.join(' ')} · ${n.failureSummary.split('\n')[1]?.trim()}`))
}
/** the colours of the section just opened are on the screen */
const painted = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
const sections = page => page.locator('nav.adm-tabs .adm-tabs-in button')

test('public pages: nothing wider than the screen from 320 to 1920 px, no script errors', async () => {
  const bad = []
  for (const w of WIDTHS) {
    const page = await open(w)
    for (const p of PAGES) { await page.goto(BASE + p, { waitUntil: 'load' }); const x = await tooWide(page); if (x) bad.push(`${p} @${w}: ${x}`) }
    // Safari names a prefetch that was cancelled by going to the next page like this; nothing failed for the visitor
    bad.push(...page.errors.filter(e => !/_rsc=\S+ due to access control checks/.test(e)).map(e => `script error @${w}: ${e}`)); await page.context().close()
  }
  assert.deepEqual(bad, [])
})

test('admin: every section fits from 320 to 1920 px, no script errors, no failed requests', async () => {
  const bad = []
  for (const w of WIDTHS) {
    const page = await open(w); page.setDefaultTimeout(10_000)
    await uiLogin(page)
    page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/')) bad.push(`${r.status()} ${r.url()} @${w}`) })
    for (let i = 0; i < await sections(page).count(); i++) {
      const b = sections(page).nth(i), name = (await b.textContent()).trim()
      await b.evaluate(e => e.click()); await page.locator('nav.adm-tabs button[aria-current=page]').first().waitFor({ state: 'attached' }); await page.waitForLoadState('networkidle')
      const x = await tooWide(page); if (x) bad.push(`${name} @${w}: ${x}`)
    }
    bad.push(...page.errors.map(e => `script error @${w}: ${e}`)); await page.context().close()
  }
  assert.deepEqual(bad, [])
})

test('accessibility: no serious problem on any public page or admin section (laptop and phone)', async () => {
  const bad = []
  for (const w of [1440, 375]) {
    const page = await open(w); page.setDefaultTimeout(10_000)
    for (const p of PAGES) { await page.goto(BASE + p, { waitUntil: 'load' }); bad.push(...await axe(page, `${p} @${w}`)) }
    await page.goto(`${BASE}/admin`); await page.locator('#adm-user').waitFor(); bad.push(...await axe(page, `login @${w}`))
    await uiLogin(page)
    for (let i = 0; i < await sections(page).count(); i++) {
      const b = sections(page).nth(i), name = (await b.textContent()).trim()
      await b.evaluate(e => e.click()); await page.waitForLoadState('networkidle'); await painted(page); bad.push(...await axe(page, `${name} @${w}`))
    }
    await page.context().close()
  }
  assert.deepEqual([...new Set(bad)], [])
})

test('a booking of another site, open in two windows: the older window is told, nothing is lost', async () => {
  const api = await adminApi(), url = '/api/v1/admin/platform-bookings', p = (await api.content()).properties[0]
  const b = { propertyId: p.id, platform: 'Airbnb', guestName: 'Ravi Two', checkIn: isoDay(40), checkOut: isoDay(42), amount: 1000 }, made = await api.post(url, b)
  assert.equal(made.status, 201)
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  await sections(page).filter({ hasText: 'Bookings' }).first().evaluate(e => e.click())
  const edit = async () => { await page.getByRole('list', { name: /^Future bookings/ }).getByRole('button', { name: /Ravi Two/ }).click(); await page.getByRole('button', { name: 'Edit', exact: true }).click() }, notes = page.getByLabel('Notes only for you (optional)'), save = page.getByRole('button', { name: 'Save booking' })
  await edit()
  assert.equal((await api.put(`${url}/${made.body.data.id}`, { ...b, amount: 7000 })).status, 200) // somebody else, meanwhile
  await notes.fill('from the old window'); await save.click()
  await page.getByText(/changed by someone else after you opened it/).waitFor()
  const now = async () => (await api.get(`${url}/of/${p.id}`)).body.data.find(x => x.id === made.body.data.id)
  assert.equal((await now()).amount, 7000)
  await page.reload(); await sections(page).filter({ hasText: 'Bookings' }).first().evaluate(e => e.click())
  await edit(); assert.equal(await page.getByLabel('Final amount (₹) *').inputValue(), '7000')
  await notes.fill('now with the new amount'); await save.click(); await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  assert.deepEqual([(await now()).amount, (await now()).details.notes], [7000, 'now with the new amount'])
  await api.del(`${url}/${made.body.data.id}`); assert.deepEqual(page.errors, []); await page.context().close()
})

test('phone: fields do not make the iPhone zoom, buttons are big enough to tap, the hero title keeps its margin', async () => {
  const bad = []
  for (const w of [320, 375, 430]) {
    const page = await newPage({ viewport: { width: w, height: 740 }, isMobile: true, hasTouch: true })
    for (const p of PAGES) {
      await page.goto(BASE + p, { waitUntil: 'load' })
      bad.push(...(await page.evaluate(() => {
        const out = [], seen = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden', name = e => (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 30)
        for (const e of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea')) if (seen(e) && parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`field under 16px: ${e.id}`)
        for (const e of document.querySelectorAll('button:not(:disabled),[role=button]')) { const r = e.getBoundingClientRect(); if (seen(e) && (r.height < 40 || r.width < 28)) out.push(`too small to tap: ${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`) }
        const h = document.querySelector('.slideshow-hero-title')
        if (h) { const r = document.createRange(); r.selectNodeContents(h); for (const x of r.getClientRects()) if (x.left < 8 || x.right > innerWidth - 8) { out.push('hero title touches the edge'); break } }
        return out
      })).map(x => `${p} @${w}: ${x}`))
    }
    await page.context().close()
  }
  assert.deepEqual(bad, [])
})

test('phone: videos further down are not downloaded until the visitor gets there; swiping changes the picture', async () => {
  const api = await adminApi(), before = (await api.content()).trustedBy
  await api.saveContent(c => { c.trustedBy.reels = [1, 2].map(id => ({ id, title: 'v' + id, subtitle: '', videoUrl: `/Images/clip${id}.mp4` })) })
  try {
    const page = await newPage({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true }), asked = []
    await page.route('**/*.mp4', r => { asked.push(r.request().url()); return new Promise(() => {}) }) // never answers: only the asking counts
    await page.goto(BASE); await page.waitForTimeout(1500)
    assert.deepEqual(asked, [], 'no video is asked for at the top of the page')
    const box = page.locator('#trusted-by .trusted-carousel-wrapper')
    await box.scrollIntoViewIfNeeded(); await page.locator('#trusted-by video').first().waitFor({ state: 'attached' })
    const swipe = (x1, x2, y2 = 300) => box.evaluate((el, [x1, x2, y2]) => { const touch = (type, clientX, clientY) => { const at = [{ clientX, clientY }]; el.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: type === 'touchend' ? [] : at, changedTouches: at })) } // Safari has no new Touch()
      touch('touchstart', x1, 300); touch('touchend', x2, y2) }, [x1, x2, y2])
    const at = () => page.locator('#trusted-by nav button[aria-current=true]').getAttribute('aria-label'), first = await at()
    await swipe(200, 180, 100); assert.equal(await at(), first, 'scrolling up or down changes nothing')
    await swipe(300, 100); await page.waitForFunction(x => document.querySelector('#trusted-by nav button[aria-current=true]').getAttribute('aria-label') !== x, first, { timeout: 2000 })
    await page.context().close()
  } finally { await api.saveContent(c => { c.trustedBy = before }) }
})
