// Booking form → Rules: the "Fixed" tick decides about the next bookings, ✕ about this one.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)

test('rules: tick, untick, remove, put back, edit; next booking; an older booking changes nothing by itself', async () => {
  const api = await adminApi(), FM = ['Pay first.', 'No damage.', 'Bring ID.'], [p1, p2] = (await api.content()).properties
  await api.saveContent(c => { c.strictRules = { ...c.strictRules, FM }; c.properties[0].strictRules = ['Own A', 'Own B']; c.properties[1].strictRules = [] })
  const saved = async () => { const c = await api.content(); return [c.strictRules.FM, c.properties[0].strictRules] }
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click()
  const f = l => page.getByLabel(l, { exact: true }), btn = n => page.getByRole('button', { name: n, exact: true }), tick = n => f(`Fixed: ${n}`), group = n => page.getByRole('group', { name: n })
  const texts = async k => page.getByLabel(new RegExp(`^${k} rule \\d+$`)).evaluateAll(l => l.map(e => e.value + (e.readOnly ? ' (off)' : '')))
  const start = async p => { await btn('+ New booking').click(); await f('Property name and code *').selectOption(p.id) }
  const fill = async day => { for (const [l, v] of [['Guest name *', 'Rule Guest'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'r@example.test'], ['Aadhaar number *', '123456789012'], ['Check-in date *', `2035-03-${day}`], ['Check-out date *', `2035-03-${day + 1}`], ['People coming *', '2'], ['People staying *', '2'], ['Final amount (₹) *', '3000'], ['Token amount received (₹) *', '1000'], ['Wi-Fi name *', 'N'], ['Wi-Fi password *', 'P'], ['Caretaker name *', 'C'], ['Caretaker number *', '9000000009']]) await f(l).fill(v) }
  const send = async () => { const r = page.waitForResponse(x => x.url().includes('/admin/bookings') && ['POST', 'PUT'].includes(x.request().method())); await page.getByRole('button', { name: /^(Create booking and PDF|Save booking)$/ }).click(); const x = await r, j = await x.json(); assert.ok(x.ok(), JSON.stringify(j)); await page.getByRole('heading', { name: /Rule Guest/ }).waitFor(); return j.data.booking ?? j.data }
  const home = () => btn('← All bookings').click()

  // 1: nothing touched, but a rule only for this booking and one ✕ → saved lists stay
  await start(p1); assert.deepEqual(await texts('Fixed'), FM); await fill(10)
  await btn('+ Add fixed rule').click(); assert.equal(await tick('fixed rule 4').isChecked(), false); await f('Fixed rule 4').fill('Only now')
  await btn('Remove fixed rule 2').click(); await page.getByText('Not in this booking. It comes back in the next one.').waitFor(); await btn('Remove property rule 1').click(); await btn('Put back property rule 1').click()
  assert.equal(await page.getByRole('status').filter({ hasText: 'After you save' }).count(), 0)
  let b = await send(); const ref = b.ref; assert.match(ref, /^FM\d+-MAR-\d{3}$/); assert.deepEqual([b.rules, b.propertyRules], [['Pay first.', 'Bring ID.', 'Only now'], ['Own A', 'Own B']]); assert.deepEqual(await saved(), [FM, ['Own A', 'Own B']]); await home()

  // 2: new + ticked, unticked, text changed; typed fixed rules stay when another farmhouse is chosen
  await start(p2); assert.deepEqual(await texts('Fixed'), FM); assert.deepEqual(await texts('Property'), [])
  await btn('+ Add fixed rule').click(); await f('Fixed rule 4').fill('New for all'); await tick('fixed rule 4').check(); await tick('fixed rule 1').uncheck(); await page.getByText('In this booking, but not in the next ones.').waitFor(); await f('Fixed rule 3').fill('Bring your Aadhaar.')
  await f('Property name and code *').selectOption(p1.id); assert.deepEqual(await texts('Fixed'), ['Pay first.', 'No damage.', 'Bring your Aadhaar.', 'New for all'])
  await group('Fixed rules for all farmhouses').getByText(/1 added, 1 changed, 1 removed/).waitFor()
  await btn('+ Add property rule').click(); await f('Property rule 3').fill('own b'); await tick('property rule 3').check() // the same rule twice is kept once
  await btn('Remove property rule 1').click(); await tick('property rule 1').uncheck(); await page.getByText('Not in this booking and not in the next ones.').waitFor(); await fill(12)
  if (process.env.STRICT_SHOT) { const r = page.getByRole('region', { name: 'Rules', exact: true }); await r.screenshot({ path: path.join(process.env.STRICT_SHOT, 'rules.png') }); await page.setViewportSize({ width: 390, height: 844 }); await r.screenshot({ path: path.join(process.env.STRICT_SHOT, 'rules-m.png') }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone'); await page.setViewportSize({ width: 1366, height: 900 }) }
  b = await send(); assert.deepEqual(b.rules, ['Pay first.', 'No damage.', 'Bring your Aadhaar.', 'New for all'])
  const FM2 = ['No damage.', 'Bring your Aadhaar.', 'New for all']; assert.deepEqual(await saved(), [FM2, ['Own B']]); await home()

  // 3: the next booking (without a reload) starts with them, for the other farmhouse too
  await start(p2); assert.deepEqual(await texts('Fixed'), FM2); await f('Property name and code *').selectOption(p1.id); assert.deepEqual(await texts('Property'), ['Own B']); await btn('Cancel').click()

  // 4: the first booking keeps its rules; saving it again changes no list
  await page.getByRole('list', { name: /^Future bookings/ }).getByRole('button', { name: new RegExp(ref) }).click(); await btn('Edit').click()
  assert.deepEqual(await texts('Fixed'), ['Pay first.', 'Bring ID.', 'Only now', 'No damage. (off)', 'Bring your Aadhaar. (off)', 'New for all (off)']); assert.equal(await tick('fixed rule 1').isChecked(), false)
  await send(); assert.deepEqual(await saved(), [FM2, ['Own B']])
  // a tick on an old rule brings it back for everyone; the last rule of a booking cannot go
  await btn('Edit').click(); await tick('fixed rule 1').check(); await send(); assert.deepEqual((await saved())[0], [...FM2, 'Pay first.'])
  await btn('Edit').click(); for (const g of ['Fixed', 'Property']) for (let i = 0; i < 9; i++) { const x = page.getByRole('button', { name: new RegExp(`^Remove ${g.toLowerCase()} rule`) }).first(); if (await x.count()) await x.click() }
  await page.getByRole('button', { name: /^(Create booking and PDF|Save booking)$/ }).click(); await page.getByText('Add at least one rule.').waitFor(); assert.deepEqual(page.errors, [])
})
