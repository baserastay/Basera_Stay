// Loading shapes, changes shown at once and taken back when they fail, one booking for one click, soft page changes.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, API, MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = async (page, name) => { if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true }) }
const wait = ms => new Promise(r => setTimeout(r, ms))

test('enquiries: loading shapes, changes are shown at once and put back when the server refuses', async () => {
  const api = await adminApi(); for (const e of await api.enquiries()) await api.del(`/api/v1/admin/enquiries/${e.id}`)
  for (const name of ['Riya', 'Arjun', 'Nisha']) assert.equal((await fetch(`${API}/api/v1/enquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', source: 'contact', name }) })).status, 201)
  const page = await newPage(MOBILE); page.setDefaultTimeout(8000); await uiLogin(page)
  let slow = 1200, fail = false
  await page.route(/\/api\/v1\/admin\/enquiries/, async r => { await wait(slow); if (fail && r.request().method() !== 'GET') return r.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"error":"Server problem"}' }); return r.continue() })
  await page.locator('nav.adm-tabs button', { hasText: 'Enquiries' }).first().click()
  await page.locator('.sk-card').waitFor(); assert.equal(await page.locator('.sk-card').getByText('Loading…').count(), 1); await shot(page, 'sk-m.png')
  const row = n => page.getByRole('article', { name: n }), names = () => page.getByRole('article').evaluateAll(a => a.map(x => x.getAttribute('aria-label')))
  await row(/Riya/).waitFor(); assert.equal(await page.locator('.sk').count(), 0); const start = await names()
  // at once, long before the answer (1.2 s)
  let t = Date.now(); await row(/Arjun/).getByRole('button', { name: 'Mark as read' }).click(); await row('Read enquiry from Arjun').waitFor(); assert.ok(Date.now() - t < 900, `${Date.now() - t} ms`)
  await wait(1500); assert.ok((await api.enquiries()).find(e => e.name === 'Arjun').readAt, 'really saved')
  // refused: everything is as before
  // typing goes on only when the message is really gone, as for a person
  const refused = async () => { await page.getByText('Server problem').waitFor(); await page.getByRole('button', { name: 'OK', exact: true }).click(); await page.locator('dialog').waitFor({ state: 'detached' }) }
  fail = true; slow = 700
  await row(/Riya/).getByRole('button', { name: 'Mark contacted' }).click(); await row(/Riya/).getByText('contacted', { exact: true }).waitFor(); await refused()
  await row(/Riya/).getByText('contacted', { exact: true }).waitFor({ state: 'detached' })
  await row(/Arjun/).getByRole('button', { name: 'Delete' }).click(); await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }).click()
  await row(/Arjun/).waitFor({ state: 'detached' }); await refused(); await row(/Arjun/).waitFor()
  assert.deepEqual(await names(), start.map(n => n.replace('Unread enquiry from Arjun', 'Read enquiry from Arjun')), 'same order')
  assert.equal((await api.enquiries()).length, 3)
  for (const e of await api.enquiries()) await api.del(`/api/v1/admin/enquiries/${e.id}`)
  fail = false; slow = 0; await page.getByLabel('Search enquiries').fill('nobody'); await page.locator('.es', { hasText: 'No enquiries match your filters.' }).waitFor(); await shot(page, 'es-m.png')
  await page.getByRole('button', { name: 'Clear filters' }).click(); await page.locator('.es', { hasText: 'No enquiries yet.' }).waitFor()
  assert.deepEqual(page.errors, [])
})

test('a request whose answer got lost is sent again with the same key and carried out once', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Admin team' }).first().click()
  const keys = []; let lose = true
  await page.route('**/api/v1/admin/users', async r => {
    if (r.request().method() !== 'POST') return r.continue()
    keys.push(r.request().headers()['idempotency-key']); const real = await r.fetch(); assert.equal(real.status(), 201)
    if (lose) { lose = false; return r.abort() } return r.fulfill({ response: real })
  })
  await page.getByRole('button', { name: '+ Add viewer' }).click(); const form = page.locator('form').first()
  await form.getByLabel(/Full name/).fill('Once Only'); await form.getByLabel(/Login ID|Username/).fill('onceonly'); await form.locator('input[autocomplete="new-password"]').first().fill('Viewer12345')
  const save = form.locator('button[type="submit"]'); await save.click(); await page.getByText('Cannot reach the server.').waitFor(); await save.click(); await page.getByText('Once Only').first().waitFor()
  assert.equal(keys.length, 2); assert.match(keys[0], /^[0-9a-f]{32}$/); assert.equal(keys[0], keys[1])
  const made = (await api.get('/api/v1/admin/users?role=viewer&limit=100')).body.data.filter(u => u.username === 'onceonly'); assert.equal(made.length, 1); await api.del(`/api/v1/admin/users/${made[0].id}`)
})

test('website: soft change of page, none for people who turned animations off, nothing jumps', async () => {
  for (const [motion, count] of [['no-preference', 1], ['reduce', 0]]) {
    const page = await newPage({ reducedMotion: motion })
    await page.addInitScript(() => { window.fades = 0; const a = Element.prototype.animate; Element.prototype.animate = function (...x) { if (this === document.body) window.fades++; return a.apply(this, x) }
      window.cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.cls += e.value }).observe({ type: 'layout-shift', buffered: true }) })
    await page.goto(BASE); await page.waitForTimeout(800); assert.equal(await page.evaluate(() => window.fades), 0, 'not on the first view'); assert.ok(await page.evaluate(() => window.cls) < 0.1)
    await page.locator('a[href="/contact"]:visible').first().click(); await page.waitForURL('**/contact'); await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.fades), count, motion); assert.equal(await page.evaluate(() => getComputedStyle(document.body).opacity), '1')
    assert.deepEqual(page.errors, [])
  }
})
