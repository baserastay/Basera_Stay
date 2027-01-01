// Bookings: a platform booking can be removed on its own page; its dates are free again
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)

test('Bookings: open a platform booking and remove it', async () => {
  const p = (await (await adminApi()).content()).properties[0], page = await newPage()
  await uiLogin(page)
  await page.evaluate(async b => { const r = await fetch('/api/v1/admin/platform-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (r.status !== 201) throw new Error(await r.text()) }, { propertyId: p.id, platform: 'Airbnb', guestName: 'Remove Me', checkIn: isoDay(40), checkOut: isoDay(42), amount: 12000, commission: 2000 })
  const left = () => page.evaluate(async y => { const l = []; for (const x of [y, y + 1]) l.push(...(await (await fetch('/api/v1/admin/platform-bookings/report?year=' + x)).json()).data); return l.filter(b => b.guestName === 'Remove Me').length }, Number(isoDay(0).slice(0, 4)))
  assert.ok(await left())
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click()
  const row = page.locator('.bh-list button', { hasText: 'Remove Me' }).first(), d = page.getByRole('heading', { name: /Remove Me/ })
  await row.click(); await page.setViewportSize({ width: 360, height: 740 }); const del = page.getByRole('button', { name: 'Delete', exact: true }); await del.waitFor(); await page.getByText('Booked on Airbnb').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone'); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'rm-m.png'), fullPage: true })
  await page.setViewportSize({ width: 1366, height: 900 }); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'rm-d.png'), fullPage: true })
  const asked = page.getByRole('dialog', { name: 'Remove this booking?' })
  await del.click(); await asked.getByRole('button', { name: 'Keep' }).click(); await d.waitFor(); assert.ok(await left(), 'Keep: nothing is removed')
  await del.click(); await asked.getByRole('button', { name: 'Remove booking' }).click(); await d.waitFor({ state: 'detached' })
  await row.waitFor({ state: 'detached' }); assert.equal(await left(), 0)
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('Bookings: cancel on the row of one property, offline and platform; Keep changes nothing; a finished stay has no cancel; undo', async () => {
  const p = (await (await adminApi()).content()).properties[0], page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  const post = (url, b) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (r.status !== 201) throw new Error(await r.text()); return (await r.json()).data }, [url, b])
  const plat = x => post('/api/v1/admin/platform-bookings', { propertyId: p.id, platform: 'Airbnb', amount: 12000, commission: 2000, ...x })
  await plat({ guestName: 'Row Airbnb', checkIn: isoDay(50), checkOut: isoDay(52) }); await plat({ guestName: 'Row Finished', checkIn: isoDay(-6), checkOut: isoDay(-4) })
  const { booking } = await post('/api/v1/admin/bookings', { propertyId: p.id, bookingDate: isoDay(-1), guestName: 'Row Offline', phone: '9876543210', email: 'o@example.test', checkIn: isoDay(54), checkInTime: '13:00', checkOut: isoDay(55), checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'N', wifiPassword: 'P', caretakerName: 'C', caretakerPhone: '9000000009', rules: ['R'], notes: '' })
  const taken = async () => { const l = (await (await fetch(process.env.E2E_BASE + '/api/content')).json()).properties.find(x => x.id === p.id).bookedDates; return [50, 51, 54].filter(n => l.includes(isoDay(n))) }
  await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click(); assert.deepEqual(await taken(), [50, 51, 54])
  const li = name => page.locator('.bh-list li', { hasText: name }).first(), cancel = name => li(name).getByRole('button', { name: 'Cancel', exact: true })
  await li('Row Airbnb').waitFor(); assert.equal(await page.locator('.bh-acts').count(), 0, 'no buttons in the list of all properties'); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: new RegExp(p.code) }).click()
  const off = page.getByRole('dialog', { name: 'Cancel this booking?' })
  await cancel('Row Offline').click(); await off.getByRole('button', { name: 'Keep booking' }).click(); await off.waitFor({ state: 'detached' }); await cancel('Row Airbnb').click(); await off.getByText(/not cancelled on Airbnb itself/).waitFor(); await off.getByRole('button', { name: 'Keep booking' }).click(); await off.waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [50, 51, 54])
  if (process.env.STRICT_SHOT) for (const width of [360, 1366]) { await page.setViewportSize({ width, height: 900 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.getByRole('region', { name: 'Future bookings' }).screenshot({ path: path.join(process.env.STRICT_SHOT, `cx-${width}.png`) }) }
  assert.ok(await page.evaluate(() => { const box = document.querySelector('.bh-range input').getBoundingClientRect(), l = document.querySelector('.bh-range label').getBoundingClientRect(); return Math.abs(box.top + box.height / 2 - l.top - l.height / 2) < 1 }), 'From and its box are in one line')
  await page.getByRole('button', { name: /^Completed bookings/ }).click(); await li('Row Finished').getByRole('button', { name: 'Guest did not come' }).waitFor(); assert.equal(await cancel('Row Finished').count(), 0)
  await cancel('Row Offline').click(); await off.getByRole('button', { name: 'Cancel booking' }).click(); await li('Row Offline').waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [50, 51])
  await cancel('Row Airbnb').click(); await off.getByRole('button', { name: 'Cancel booking' }).click(); await li('Row Airbnb').waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [])
  await page.getByRole('button', { name: '← All properties' }).click()
  // both are kept as cancelled: also on the page of all properties, with the number on the card of the property
  await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: new RegExp(p.code) }).getByText(/\d+ cancelled/).waitFor()
  const offs = page.getByRole('region', { name: 'Cancelled and no-show' }); await offs.getByRole('button', { name: /^Cancelled and no-show/ }).click(); const gone = offs.getByRole('listitem').filter({ hasText: 'Row Offline' }); await gone.getByText('Cancelled').waitFor()
  if (process.env.STRICT_SHOT) for (const width of [360, 1366]) { await page.setViewportSize({ width, height: 900 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await offs.screenshot({ path: path.join(process.env.STRICT_SHOT, `off-${width}.png`) }) }
  await page.getByRole('button', { name: 'Online', exact: true }).click(); await gone.waitFor({ state: 'detached' }); await page.getByRole('button', { name: 'All bookings', exact: true }).click(); await gone.or(offs.getByRole('button', { name: /^Cancelled and no-show/ })).first().waitFor()
  await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: new RegExp(p.code) }).click(); if (!(await li('Row Offline').count())) await page.getByRole('button', { name: /^Cancelled and no-show/ }).click(); await li('Row Offline').getByText('Cancelled').waitFor()
  // undo on the row and in the window; dates that somebody else has by now are asked about
  const undo = name => li(name).getByRole('button', { name: 'Undo cancellation' }), list = page.getByRole('region', { name: 'Cancelled and no-show' }), left = name => list.getByRole('listitem').filter({ hasText: name })
  if (process.env.STRICT_SHOT) for (const width of [360, 1366]) { await page.setViewportSize({ width, height: 900 }); await list.screenshot({ path: path.join(process.env.STRICT_SHOT, `undo-${width}.png`) }) }
  await left('Row Offline').getByRole('button', { name: 'Undo cancellation' }).click(); await left('Row Offline').waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [54])
  const other = await plat({ guestName: 'Row Other', checkIn: isoDay(51), checkOut: isoDay(52) }), clash = page.getByRole('dialog', { name: 'Possible double booking' })
  await undo('Row Airbnb').click(); await clash.getByText(/Row Other/).waitFor(); await clash.getByRole('button', { name: 'Go back' }).click(); await clash.waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [51, 54])
  await page.evaluate(id => fetch('/api/v1/admin/platform-bookings/' + id, { method: 'DELETE' }), other.id)
  await left('Row Airbnb').getByRole('button').first().click(); await page.getByRole('heading', { name: /Row Airbnb/ }).waitFor(); await page.getByRole('button', { name: 'Undo cancellation' }).click(); await page.getByRole('button', { name: 'Cancel booking' }).waitFor(); await page.getByRole('button', { name: '← All bookings' }).click(); await left('Row Airbnb').waitFor({ state: 'detached' }); assert.deepEqual(await taken(), [50, 51, 54])
  await page.evaluate(async id => { await fetch('/api/v1/admin/bookings/' + id, { method: 'DELETE' }); const { data } = await (await fetch('/api/v1/admin/platform-bookings/completed?to=' + new Date().toLocaleDateString('en-CA'))).json(); data.push(...(await (await fetch('/api/v1/admin/bookings/dates')).json()).data); for (const b of data.filter(b => ['Row Finished', 'Row Airbnb'].includes(b.guestName))) await fetch('/api/v1/admin/platform-bookings/' + b.id, { method: 'DELETE' }) }, booking.id)
  assert.deepEqual(page.errors, []); await page.context().close()
})
