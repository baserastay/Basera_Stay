// The whole admin on a small phone (360 px): nothing wider than the screen, everything big enough for a finger, no field that makes an iPhone zoom in.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { API, MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const REPORT = process.env.PHONE_REPORT, SMALL = { ...MOBILE, viewport: { width: 360, height: 740 } }
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA')

/** what is wrong on the screen right now */
const problems = page => page.evaluate(() => {
  const out = new Set(), W = document.documentElement.clientWidth, dlg = [...document.querySelectorAll('dialog[open],[role=dialog]')].filter(e => e.getClientRects().length).pop(), root = dlg ?? document.body
  const seen = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && +c.opacity > 0.05 && e.checkVisibility() }
  const scrolls = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX) && p !== document.body && p !== document.documentElement) return true; return false }
  const name = e => `<${e.tagName.toLowerCase()} ${String(e.className?.baseVal ?? e.className ?? '').slice(0, 30)}> “${(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.type || '').trim().replace(/\s+/g, ' ').slice(0, 40)}”`
  if (innerWidth > screen.width || document.documentElement.scrollWidth > W) out.add(`page is ${document.documentElement.scrollWidth}px wide`)
  for (const e of root.querySelectorAll('*')) {
    if (!seen(e)) continue
    const r = e.getBoundingClientRect(), c = getComputedStyle(e)
    if ((r.right > W + 1 || r.left < -1) && !scrolls(e)) out.add(`outside the screen: ${name(e)}`)
    if (e.matches('button,select,summary,a.ab,a.hb,input:not([type=checkbox],[type=radio],[type=file],[type=hidden]),textarea')) {
      if (r.height < 39.5 || (r.width < 34.5 && !e.closest('figure'))) out.add(`small to tap ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`)
      if (e.matches('button') && e.scrollWidth > e.clientWidth + 2 && c.overflowX !== 'visible') out.add(`words cut: ${name(e)}`)
    }
    if (e.matches('input[type=checkbox]')) { const l = (e.closest('label') ?? e).getBoundingClientRect(); if (l.height < 35.5) out.add(`small switch ${Math.round(l.width)}x${Math.round(l.height)}: ${name(e.closest('label') ?? e)}`) }
    if (e.matches('input:not([type=checkbox],[type=radio],[type=file],[type=color]),select,textarea') && parseFloat(c.fontSize) < 16) out.add(`iPhone zooms in (${c.fontSize}): ${name(e)}`)
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(c.fontSize) < 12) out.add(`tiny words (${c.fontSize}): ${name(e)}`)
  }
  return [...out]
})

test('every admin page and dialog on a small phone', async () => {
  const api = await adminApi(), props = (await api.content()).properties, farm = props.find(p => p.code?.startsWith('FM'))
  const made = []
  const b = await api.post('/api/v1/admin/platform-bookings', { propertyId: farm.id, platform: 'Airbnb', guestName: 'Phone Guest With A Long Name', checkIn: day(3), checkOut: day(5), amount: 125000, commission: 15000 }); assert.equal(b.status, 201); made.push(`/api/v1/admin/platform-bookings/${b.body.data.id}`)
  const x = await api.post('/api/v1/admin/finance/entries', { kind: 'expense', propertyId: farm.id, amount: 5000, date: day(0), category: 'Groceries', mode: 'Cash', details: 'A long detail for the small screen', paidTo: 'Sharma Kirana Store', items: [{ name: 'Atta', qty: 10, price: 45 }, { name: 'Oil', qty: 1, price: 4550 }] }); assert.equal(x.status, 201); made.push(`/api/v1/admin/finance/entries/${x.body.data.id}`)
  const own = await api.post('/api/v1/admin/bookings', { propertyId: farm.id, bookingDate: day(0), guestName: 'Phone Asha', phone: '9876543210', email: 'a@example.test', checkIn: day(8), checkInTime: '13:00', checkOut: day(9), checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 120000, tokenAmount: 5000, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', rules: ['The final amount must be paid before check-in, no exceptions'], notes: '' }); assert.equal(own.status, 201, JSON.stringify(own.body)); made.push(`/api/v1/admin/bookings/${own.body.data.id}`)
  await fetch(`${API}/api/v1/enquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Phone Enquiry', phone: '9876543210', source: 'property', propertyId: farm.id, propertyTitle: farm.title, guests: '6', message: 'Is the pool heated?' }) })
  const page = await newPage(SMALL), bad = []; page.setDefaultTimeout(8000)
  let asked = 0; page.on('response', r => { if (!r.url().includes('/api/')) return; asked++; if (r.status() === 429) bad.push(`too many requests after ${asked}: ${r.url().replace(/.*\/api/, '')}`) })
  const check = async name => {
    await page.waitForTimeout(400); for (const p of await problems(page)) bad.push(`${name}: ${p}`)
    if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `ph-${name}.png`), fullPage: !(await page.locator('dialog[open],[role=dialog]').count()) })
  }
  const step = async (name, f) => { try { await f(); await check(name) } catch (e) { if (!REPORT) throw e; bad.push(`${name}: STEP ${e.message.split('\n').slice(0, 4).join(' ')}`) } }
  const tab = t => page.locator('nav.adm-tabs button', { hasText: t }).first().click(), btn = n => page.getByRole('button', { name: n }).first(), esc = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
  await page.goto(`${process.env.E2E_BASE}/admin`); await page.locator('input[type="password"]').waitFor(); await step('login', async () => {})
  await uiLogin(page)
  for (const t of ['Overview', 'Properties', 'Hero', 'What Our Guests Say', 'Trusted', 'Send Us', 'Website Texts', 'Enquiries', 'Bookings', 'Revenue', 'Notes & Finance', 'Admin team', 'Recovery']) await step(t.split(' ')[0].toLowerCase(), () => tab(t))
  await step('menu', () => btn('Menu').click())
  await step('menu-pick', () => page.getByRole('dialog', { name: 'All sections' }).getByRole('button', { name: 'Bookings' }).click())
  if (!REPORT) { assert.equal(await page.locator('nav.adm-tabs [aria-current=page]').innerText(), 'Bookings'); assert.equal(await page.locator('dialog').count(), 0) }
  await step('texts-open', async () => { await tab('Website Texts'); await page.locator('.tx-pages button').first().click() })
  await step('revenue-one', async () => { await tab('Revenue'); await page.locator('button.rv-card', { hasText: farm.code }).click() })
  await step('finance-one', async () => { await tab('Notes & Finance'); await page.locator('button.rv-card', { hasText: farm.code }).click() })
  await step('finance-add', () => btn('+ Add expense').click()); await esc()
  await step('finance-notes', () => page.getByRole('group', { name: 'Section' }).getByRole('button', { name: 'Notes' }).click())
  await step('booking-new', async () => { await tab('Bookings'); await btn('+ New booking').click(); await page.getByLabel('Property name and code *').selectOption(farm.id) })
  await step('booking-back', () => btn('Cancel').click())
  await step('booking-one', async () => { await tab('Bookings'); await page.getByLabel('Search bookings').fill('Phone Asha'); await page.getByRole('button', { name: /Phone Asha/ }).first().click() })
  await step('platform', async () => { await tab('Overview'); await tab('Bookings'); await btn('+ Platform booking').click(); await page.getByLabel('Booking from *').waitFor() })
  await step('platform-back', () => btn('Cancel').click())
  await step('edit', async () => { await tab('Properties'); await btn(/^Edit/).click() })
  // a finger on the handle moves the row
  await step('edit-drag', async () => {
    const group = page.getByRole('group', { name: 'Amenities', exact: true }), words = () => group.locator('textarea').evaluateAll(l => l.map(e => e.value)), was = await words(); assert.ok(was.length > 1)
    await group.evaluate(e => scrollBy(0, e.getBoundingClientRect().top - 250)); await page.waitForTimeout(200)
    const at = async i => { const b = await group.locator('.drag-h').nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }, a = await at(0), z = await at(1), cdp = await page.context().newCDPSession(page), send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    await send('touchStart', a); for (let k = 1; k <= 6; k++) await send('touchMove', { x: a.x, y: a.y + (z.y - a.y) * k / 6 }); await send('touchEnd')
    const want = [was[1], was[0], ...was.slice(2)]; for (let k = 0; k < 30 && String(await words()) !== String(want); k++) await page.waitForTimeout(100) // drawn a moment after the finger is lifted
    assert.deepEqual(await words(), want)
  })
  await step('edit-leave', () => btn(/All properties/).click()) // the moved row is not saved: asked first
  await step('edit-back', () => btn('Continue without saving').click())
  await step('copy', () => btn(/^Duplicate|^Copy/).click()); await esc()
  await step('wizard', () => btn(/add (new )?property/i).click())
  for (let i = 1; i < 6; i++) await step(`wizard-${i}`, () => page.locator('.wz-steps button').nth(i).click())
  for (const u of made) await api.del(u)
  if (REPORT) { console.log('REPORT\n' + bad.join('\n')); return }
  assert.deepEqual(bad, []); assert.deepEqual(page.errors, [])
})
