// A Viewer in the real admin panel: made by the admin, opens and fills everything, and is stopped at every final action.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name) })
const PHOTO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/Images/no-photo.jpg'), TEXT = /^You are logged in as a Viewer\. You have permission to explore and preview all features/

test('Viewer: full look around, nothing saved or sent', async () => {
  const api = await adminApi(), page = await newPage(), LOGIN = 'viewer.e2e', PW = 'ViewerE2e123'
  const tab = (p, t) => p.locator('nav.adm-tabs button', { hasText: t }).first().click()
  await uiLogin(page); await tab(page, 'Admin team'); await page.getByRole('button', { name: '+ Add viewer' }).click(); await page.getByRole('button', { name: 'Create viewer' }).click(); await page.getByText('Enter the full name').waitFor()
  await page.getByLabel(/^Full name/).fill('Vi Ewer'); await page.getByRole('button', { name: 'Create viewer' }).click(); await page.getByText('Enter a login ID.').waitFor(); await page.getByLabel(/^Login ID/).fill(LOGIN); await page.getByLabel(/^Password/).fill(PW); await shot(page, 'v-add.png')
  await page.getByRole('button', { name: 'Create viewer' }).click(); await page.getByText('Viewer login created for Vi Ewer').waitFor(); await page.getByRole('button', { name: 'OK', exact: true }).click(); await page.getByText('viewer', { exact: true }).waitFor(); await shot(page, 'v-team.png')
  const p0 = (await api.content()).properties[0]
  const made = await api.post('/api/v1/admin/bookings', { propertyId: p0.id, bookingDate: '2035-01-01', guestName: 'Real Guest', phone: '9876543210', email: 'real@example.test', checkIn: '2035-02-10', checkInTime: '13:00', checkOut: '2035-02-11', checkOutTime: '11:00', visitors: 3, staying: 2, aadhaar: '123456789012', finalAmount: 9000, tokenAmount: 1000, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'R', caretakerPhone: '9000000009', rules: ['No glass'], notes: '' })
  assert.equal(made.status, 201, JSON.stringify(made.body)); await api.post('/api/v1/enquiries', { name: 'Asks Something', phone: '9876543210', email: 'q@example.test', source: 'contact' })
  const all = async () => JSON.stringify([await api.content(), ...(await Promise.all(['bookings?limit=100', 'enquiries?limit=100', 'finance/notes', 'finance/entries?year=2035', 'users?limit=100'].map(async u => (await api.get('/api/v1/admin/' + u)).body.data)))]).replace(/"(lastLoginAt|updatedAt)":"[^"]*",?/g, '')

  for (const [name, opts] of [['laptop', undefined], ['phone', MOBILE]]) {
    const v = await newPage(opts), sent = [], phone = name === 'phone'; v.setDefaultTimeout(10_000)
    await v.goto(`${BASE}/admin`); await v.locator('#adm-user').fill(LOGIN); await v.locator('#adm-pw').fill(PW); await v.locator('form button[type="submit"]').click(); await v.locator('.adm-viewer').waitFor()
    const was = await all()
    v.on('request', r => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`) })
    const b = n => v.getByRole('button', { name: n }), f = l => v.getByLabel(l, { exact: true }), dlg = v.locator('dialog.ask', { hasText: 'Viewer access' })
    const stopped = async what => { await dlg.waitFor({ timeout: 8000 }).catch(() => assert.fail(`${name}: no message at ${what}`)); assert.equal(await dlg.count(), 1); assert.match(await dlg.locator('.ask-text').innerText(), TEXT); if (what === 'booking') { await v.waitForTimeout(700); assert.equal(await v.evaluate(() => Math.round(document.querySelector('.adm-header').getBoundingClientRect().top)), 0, 'the header stays at the top'); await shot(v, `v-${name}.png`) } await dlg.getByRole('button', { name: 'OK', exact: true }).click(); await dlg.waitFor({ state: 'detached' }); assert.equal(await v.locator('dialog.ask').count(), 0, `one message at ${what}`) }
    if (phone) assert.ok(await v.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone')

    // a booking, filled in completely
    await tab(v, 'Bookings')
    await b('+ New booking').click(); await v.getByLabel('Property name and code *').selectOption(p0.id)
    for (const [l, x] of [['Guest name *', 'Try Out'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'v@example.test'], ['Aadhaar number *', '123456789012'], ['Check-in date *', '2035-03-10'], ['Check-out date *', '2035-03-11'], ['People coming *', '3'], ['People staying *', '2'], ['Final amount (₹) *', '9000'], ['Token amount received (₹) *', '1000'], ['Wi-Fi name *', 'W'], ['Wi-Fi password *', 'W'], ['Caretaker name *', 'R'], ['Caretaker number *', '9000000009']]) await f(l).fill(x)
    assert.equal(await f('Remaining balance').textContent(), '₹8,000', 'the form works'); await b('Create booking and PDF').click(); await stopped('booking'); assert.equal(await f('Guest name *').inputValue(), 'Try Out', 'what was typed stays')
    if (phone) { assert.equal(await all(), was); assert.deepEqual(sent, []); assert.deepEqual(v.errors, []); break }

    // an existing booking: email, WhatsApp, payment, cancel, delete
    await v.reload(); await v.locator('.adm-viewer').waitFor(); await tab(v, 'Bookings'); await v.getByRole('searchbox').first().fill('Real Guest'); await v.getByRole('button', { name: /Real Guest/ }).first().click()
    const wa = v.getByRole('link', { name: 'Send on WhatsApp' }); await wa.click(); await stopped('WhatsApp'); await wa.click({ button: 'middle' }); await stopped('WhatsApp in a new tab'); assert.equal(v.context().pages().length, 1)
    let saved = 0; v.on('download', () => saved++); await v.getByRole('link', { name: 'Share PDF on WhatsApp' }).click(); await stopped('PDF'); assert.equal(saved, 0)
    await b(/^Send email/).click(); await stopped('email'); await b(/^Cancel booking/).click(); await v.locator('dialog.ask button.red').click(); await stopped('cancel'); await b(/^Delete booking|^Delete$/).first().click(); await v.locator('dialog.ask button.red').click(); await stopped('delete'); await v.getByRole('heading', { name: /Real Guest/ }).waitFor()

    // a new property with a photo, up to the last button
    await tab(v, 'Properties'); await b(/add (new )?property/i).click(); const step = n => v.locator('.wz-steps button').nth(n).click()
    await step(1); await v.locator('input[type=file][multiple]').first().setInputFiles(PHOTO); await v.waitForFunction(() => [...document.querySelectorAll('.wz img, img')].some(i => i.src.startsWith('blob:') && i.naturalWidth > 0)); await shot(v, 'v-wizard.png')
    await step(0); for (const i of await v.locator('input[aria-invalid], .wz input[type=text], .wz input:not([type])').all()) if (await i.isVisible() && !(await i.inputValue()) && !/map|link|code/i.test(await i.evaluate(e => (e.labels?.[0]?.innerText ?? '') + e.placeholder))) await i.fill('120').catch(() => {})
    await v.getByLabel(/^Card name/).fill(''); await v.getByLabel(/^Location shown/).fill('Noida'); await v.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e')
    await v.getByLabel(/^(Property )?(name|title)/i).first().fill('Try Farm').catch(() => {}); await step(2); await v.locator('textarea').first().fill('A long enough description of a farm to try out.'); await step(5)
    process.env.STRICT_SHOT && await v.screenshot({ path: path.join(process.env.STRICT_SHOT, 'v-review.png'), fullPage: true })
    await v.locator('.wz-btn.primary').last().click(); if (await dlg.isVisible().catch(() => false) || await dlg.waitFor({ timeout: 4000 }).then(() => true, () => false)) await stopped('new property'); else { await shot(v, 'v-wizard-stuck.png'); assert.fail('wizard: ' + (await v.locator('.wz-err').allInnerTexts()).join('; ')) }
    assert.equal(await v.locator('.wz-steps').count(), 1, 'the form stays open')

    // editing a property and the website texts: Save is where it stops
    await v.reload(); await v.locator('.adm-viewer').waitFor(); await tab(v, 'Hero'); await f('Hero title').fill('Changed by a viewer'); await v.locator('.hb-save').click(); await stopped('save'); assert.equal(await f('Hero title').inputValue(), 'Changed by a viewer')
    await v.reload(); await v.locator('.adm-viewer').waitFor(); await tab(v, 'Hero'); assert.notEqual(await f('Hero title').inputValue(), 'Changed by a viewer')
    // enquiries, notes, people
    await tab(v, 'Enquiries'); await b('Mark as read').first().click(); await stopped('enquiry'); await v.locator('a[href^="tel:"]').first().click(); await stopped('call'); await v.locator('a[href^="mailto:"]').first().click(); await stopped('mail')
    await tab(v, 'Notes & Finance'); await v.locator('button.rv-card', { hasText: p0.code }).click(); await v.getByRole('group', { name: 'Section' }).getByRole('button', { name: 'Notes' }).click(); const note = v.locator('.np-page textarea'); await note.fill('A note by the viewer'); await v.waitForTimeout(2500); assert.equal(await dlg.count(), 0, 'typing is not interrupted'); await v.getByText('Preview, not saved').waitFor(); await b('Mark as done').click(); await stopped('note')
    await tab(v, 'Admin team'); await stopped('leaving a note'); await b('Block').first().click(); await v.locator('dialog.ask button.red').click(); await stopped('block')
    // the website's own form in another tab of this browser
    const w = await v.context().newPage(), says = []; w.on('dialog', d => { says.push(d.message()); d.accept() }); await w.goto(`${BASE}/contact`)
    assert.equal(await w.evaluate(async () => (await fetch('/api/v1/enquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Vi', phone: '9876543210', source: 'contact' }) })).status), 403)
    await w.waitForLoadState('networkidle'); for (const [k, x] of [['name', 'Vi Site'], ['phone', '9876543210'], ['email', 'v@example.test'], ['checkInDate', isoDay(10)], ['checkOutDate', isoDay(12)], ['message', 'by a viewer']]) await w.locator(`#contact-${k}`).fill(x)
    await w.locator('#contact-form button[type="submit"]').click(); for (let i = 0; i < 40 && !says.length; i++) await w.waitForTimeout(200); assert.match(says[0] ?? 'no message', TEXT); await w.close()
    assert.deepEqual(sent, [], 'the panel does not even ask the server'); assert.equal(v.context().emailCalls ?? 0, 0); assert.deepEqual(v.errors, []); assert.equal(await all(), was, 'nothing changed')
    await v.getByRole('button', { name: /log ?out/i }).first().click(); await v.locator('#adm-user').waitFor(); assert.equal(await v.evaluate(() => localStorage.getItem('fs_viewer')), null)
  }
  // the admin still saves
  await uiLogin(page).catch(() => {}); assert.equal(await page.locator('.adm-viewer').count(), 0); await tab(page, 'Hero'); await page.getByLabel('Hero title').fill('Saved by the admin'); await page.locator('.hb-save').click(); await page.getByText('Saved ✓').waitFor(); assert.equal((await api.content()).hero.title, 'Saved by the admin'); assert.deepEqual(page.errors, [])
})
