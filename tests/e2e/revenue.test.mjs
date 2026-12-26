// Admin → Revenue: one month's money by type and by property, with diesel written beside each stay but never added
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, n) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, n), fullPage: true })

test('revenue: October by type and property, diesel apart, other months', async () => {
  const api = await adminApi(), props = (await api.content()).properties, farm = props.find(p => p.code?.startsWith('FM')), air = props.find(p => p.code?.startsWith('AB')) ?? props[1]
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  const send = (url, body, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() } }, [url, body, method])
  const base = { propertyId: farm.id, bookingDate: '2025-09-20', phone: '9876543210', email: 'asha@example.test', checkInTime: '13:00', checkOutTime: '11:00', visitors: 12, staying: 10, aadhaar: '123456789012', extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', rules: ['R'] }
  // check-in, check-out, amount, advance, diesel, paid by, done
  const list = [['10-01', '10-02', 8000, 1000, 1000, 'Cash', 1], ['10-02', '10-03', 13000, 1000, 2000, 'Cash', 1], ['10-03', '10-04', 16000, 1000, 2000, 'Cash', 1], ['10-08', '10-09', 6000, 0, 2000, 'Online', 1], ['10-26', '10-27', 8000, 2000, 1100, 'Online', 1], ['10-30', '10-31', 12000, 2000, 1000, 'Online', 0], ['10-31', '11-01', 13500, 1000, 0, '', 0]]
  let last
  for (const [i, [a, b, finalAmount, tokenAmount, diesel, mode, done]] of list.entries()) {
    const r = await send('/api/v1/admin/bookings', { ...base, guestName: `Guest ${i + 1}`, checkIn: `2025-${a}`, checkOut: `2025-${b}`, finalAmount, tokenAmount, payments: done ? [{ amount: finalAmount - tokenAmount, date: `2025-${a}`, mode: 'Cash' }] : [] })
    assert.equal(r.status, 201, JSON.stringify(r.body)); last = r.body.data.booking.id
    if (diesel) assert.equal((await send(`/api/v1/admin/bookings/${last}/diesel`, { amount: diesel, mode }, 'PATCH')).status, 200)
  }
  assert.equal((await send('/api/v1/admin/platform-bookings', { propertyId: air.id, platform: 'MakeMyTrip', guestName: 'Ravi', checkIn: '2025-10-10', checkOut: '2025-10-12', amount: 5000, commission: 1000 })).status, 201)

  await page.locator('nav.adm-tabs button', { hasText: 'Revenue' }).click()
  const month = page.locator('.rv-mon b'), before = page.getByRole('button', { name: 'Month before' }), total = page.getByRole('region', { name: 'Total' })
  await total.waitFor(); assert.equal(await month.textContent(), new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), 'opens on this month')
  for (let i = 0; i < 60 && (await month.textContent()) !== 'October 2025'; i++) await before.click()
  await total.getByText('₹80,500').first().waitFor() // 76,500 + 4,000 after commission
  const text = await total.innerText(); for (const s of ['8 bookings', '₹8,000', '₹72,500', '₹50,000 received', '₹22,500 pending', '₹9,100']) assert.ok(text.includes(s), `${s} in ${text}`)
  assert.match(await page.getByRole('region', { name: 'By type' }).innerText(), /₹76,500[\s\S]*7\s*bookings[\s\S]*₹4,000[\s\S]*1\s*booking/); await shot(page, 'rv-top.png')
  // one type only
  const tabs = page.getByRole('group', { name: 'Choose property type' }); await tabs.getByRole('button', { name: /Farmhouse/ }).click(); await total.getByText('₹76,500').first().waitFor()
  assert.equal(await page.getByRole('region', { name: 'By type' }).count(), 0); assert.ok(!(await page.getByRole('region', { name: 'By property' }).innerText()).includes(air.code)); await tabs.getByRole('button', { name: 'All properties' }).click(); await total.getByText('₹80,500').first().waitFor()
  const row = page.locator('button.rv-card', { hasText: farm.code }); assert.match(await row.innerText(), /₹76,500[\s\S]*7\s*bookings[\s\S]*₹68,500\s*remaining balance[\s\S]*₹46,000 received\s*₹22,500 pending/)
  await row.click(); const stays = page.getByRole('region', { name: `Bookings of ${farm.code}` })
  await total.getByText('₹76,500').first().waitFor(); assert.match(await total.innerText(), /7 bookings[\s\S]*₹8,000[\s\S]*₹68,500[\s\S]*₹46,000 received\s*₹22,500 pending/, 'the boxes follow the property')
  assert.match((await stays.innerText()).replace(/\s+/g, ' '), /01 Oct → 02 Oct Guest 1 Token ₹1,000 Remaining balance ₹7,000 ₹7,000 received Diesel ₹1,000 Cash Total ₹8,000[\s\S]*Guest 6 Token ₹2,000 Remaining balance ₹10,000 ₹10,000 pending[\s\S]*All 7 bookings Token ₹8,000 Remaining balance ₹68,500 ₹46,000 received ₹22,500 pending Diesel ₹9,100 Total ₹76,500/); assert.match(await stays.innerText(), /31 Oct → 01 Nov/)
  // diesel typed here: beside the stay, the revenue stays the same
  const g7 = stays.getByRole('listitem').filter({ hasText: 'Guest 7' }); await g7.getByRole('button', { name: /add$/ }).click(); await shot(page, 'rv-edit.png')
  await g7.getByLabel('Diesel amount (₹)').fill('1500'); await g7.getByLabel('Diesel paid by').selectOption('Online'); await g7.getByLabel('Diesel amount (₹)').press('Enter')
  await g7.getByText('₹1,500').waitFor(); assert.match(await total.innerText(), /₹76,500[\s\S]*₹10,600/); await shot(page, 'rv-d.png')
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone'); await shot(page, 'rv-m.png'); await page.setViewportSize({ width: 1366, height: 900 })
  await page.getByRole('button', { name: 'Month after' }).click(); await page.waitForFunction(() => /Total revenue\s*₹0/.test(document.querySelector('.rv-tiles')?.innerText)); assert.equal(await month.textContent(), 'November 2025', '31 Oct → 1 Nov counts in October')
  await page.getByRole('button', { name: 'This month' }).click(); await page.getByRole('button', { name: 'This month' }).waitFor({ state: 'detached' })
  for (let i = 0; i < 60 && (await month.textContent()) !== 'October 2025'; i++) await before.click()
  // another property from the row of properties, then back
  const pick = page.getByRole('group', { name: 'Choose property', exact: true }), other = props.find(p => p.code?.startsWith('FM') && p.id !== farm.id)
  if (other) { await pick.getByRole('button', { name: new RegExp(other.code) }).click(); await page.getByText('No bookings with check-in in this month.').waitFor(); assert.match(await total.innerText(), /₹0/) }
  await pick.getByRole('button', { name: new RegExp(farm.code) }).click(); await stays.getByRole('button', { name: 'Guest 7', exact: true }).click(); await page.getByText('Send to guest').waitFor()
  assert.deepEqual(page.errors, [])
})
