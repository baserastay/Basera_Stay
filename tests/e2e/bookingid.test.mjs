// Booking ID: made from property + month, own number, duplicate warning, editing, another admin was faster.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)

test('booking ID: automatic, own number, duplicate warning, change later', async () => {
  const p = (await (await adminApi()).content()).properties[0], page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click()
  const f = l => page.getByLabel(l, { exact: true }), btn = n => page.getByRole('button', { name: n, exact: true }), id = f('Booking ID'), head = page.locator('.bf-in dd').first(), M = m => `${p.code}-${m}`, part = page.getByRole('region', { name: 'Property', exact: true })
  const shot = async n => { if (process.env.STRICT_SHOT) await part.screenshot({ path: path.join(process.env.STRICT_SHOT, n) }) }
  const dates = async (m, d) => { await f('Check-in date *').fill(`2036-${m}-${d}`); await f('Check-out date *').fill(`2036-${m}-${d + 1}`) }
  const start = async (m, d) => { await btn('+ New booking').click(); await page.getByText(/Made by itself when you choose/).waitFor(); await f('Property name and code *').selectOption(p.id); await page.getByText(/Choose the check-in date below/).waitFor()
    for (const [l, v] of [['Guest name *', 'Id Guest'], ['Mobile number (WhatsApp) *', '9876543210'], ['Email *', 'i@example.test'], ['Aadhaar number *', '123456789012'], ['People coming *', '2'], ['People staying *', '2'], ['Final amount (₹) *', '9000'], ['Token amount received (₹) *', '1000']]) await f(l).fill(v)
    await dates(m, d); await id.waitFor() }
  const save = async () => { await page.getByRole('button', { name: /^(Create booking and PDF|Save booking)$/ }).click() }, title = r => page.getByRole('heading', { level: 1, name: `${r} · Id Guest` }).waitFor()
  await start('01', 10); assert.equal(await id.inputValue(), '001'); assert.equal(await head.innerText(), M('JAN-001')); await dates('02', 10); assert.equal(await head.innerText(), M('FEB-001')); await dates('01', 10); await shot('bid-new.png'); await save(); await title(M('JAN-001')); await btn('← All bookings').click()
  // duplicate: warned, cannot be saved, one click repairs it
  await start('01', 20); assert.equal(await id.inputValue(), '002'); await id.fill('1'); await part.getByRole('alert').getByText(`${M('JAN-001')} is already used by Id Guest.`).waitFor(); await shot('bid-dup.png'); await save(); await page.locator('.bf-act').getByText(/already used/).waitFor()
  await id.fill(''); await part.getByText(/enter a number/).waitFor(); await btn(`Use ${M('JAN-002')}`).click(); await id.fill('x7'); await id.press('Tab'); assert.equal(await id.inputValue(), '007'); await part.getByText(`✓ ${M('JAN-007')} is free.`).waitFor()
  // someone else took it meanwhile: said in the form, nothing lost, new suggestion
  const { ref: _r, ...copy } = await page.evaluate(async () => { const l = (await (await fetch('/api/v1/admin/bookings')).json()).data[0]; return (await (await fetch('/api/v1/admin/bookings/' + l.id)).json()).data })
  const other = Object.fromEntries(['propertyId', 'bookingDate', 'phone', 'email', 'checkInTime', 'checkOutTime', 'visitors', 'staying', 'aadhaar', 'finalAmount', 'tokenAmount', 'extras', 'wifiName', 'wifiPassword', 'caretakerName', 'caretakerPhone', 'rules', 'propertyRules', 'notes'].map(k => [k, copy[k]]))
  assert.equal((await page.request.post(BASE + '/api/v1/admin/bookings', { data: { ...other, guestName: 'Faster', checkIn: '2036-01-25', checkOut: '2036-01-26', ref: M('JAN-007') } })).status(), 201)
  await save(); await part.getByText(`${M('JAN-007')} is already used by Faster.`).waitFor(); await btn(`Use ${M('JAN-008')}`).click(); await save(); await title(M('JAN-008'))
  // edit: unchanged, moved to another month (kept until asked), changed
  await page.getByRole('button', { name: /edit/i }).first().click(); await part.getByText(M('JAN-008'), { exact: true }).waitFor(); await btn('Change').click(); assert.equal(await id.inputValue(), '008'); await btn(`Keep ${M('JAN-008')}`).click()
  await dates('03', 20); await part.getByText(new RegExp(`This booking is now ${M('MAR')}`)).waitFor(); await shot('bid-edit.png'); await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390)); await btn(`Use ${M('MAR-001')}`).click(); await shot('bid-m.png')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390)); await save(); await title(M('MAR-001'))
  assert.deepEqual(page.errors.filter(e => !/40[09]/.test(e)), [])
})
