// Enquiries tab: property cards, read and unread.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, API, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = async (page, name) => { if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true }) }

test('enquiries: all, one property, read and unread', async () => {
  const api = await adminApi(); for (const e of await api.enquiries()) await api.del(`/api/v1/admin/enquiries/${e.id}`)
  const [p1, p2] = (await api.content()).properties
  const send = async b => { const r = await fetch(`${API}/api/v1/enquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', source: 'property', ...b }) }); assert.equal(r.status, 201) }
  await send({ name: 'Riya', propertyId: p1.id, propertyTitle: p1.title, guests: '6', message: 'Is the pool heated?' }); await send({ name: 'Arjun', propertyId: p1.id, propertyTitle: p1.title }); await send({ name: 'Nisha', propertyId: p2.id, propertyTitle: p2.title }); await send({ name: 'Vikram', source: 'contact', message: 'Do you do weddings?' })
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Enquiries' }).first().click()
  const tiles = page.getByRole('group', { name: 'Properties' }), tile = n => tiles.getByRole('button', { name: n }), view = n => page.getByRole('group', { name: 'Read or unread' }).getByRole('button', { name: n }), row = n => page.getByRole('article', { name: n }), rows = page.getByRole('article')
  await row('Unread enquiry from Riya').waitFor(); assert.equal(await rows.count(), 4); assert.match(await tile(/^All properties/).innerText(), /4 unread/); assert.match(await tile(/^Other/).innerText(), /1 unread/)
  assert.equal(await row('Unread enquiry from Riya').getByRole('button', { name: 'Mark as read' }).evaluate(b => getComputedStyle(b).color), 'rgb(255, 255, 255)', 'white text on the dark button')
  // read: stays in "All", numbers change
  await row('Unread enquiry from Riya').getByRole('button', { name: 'Mark as read' }).click(); await row('Read enquiry from Riya').waitFor(); await tile(/^All properties/).getByText('3 unread').waitFor(); await view('Read (1)').waitFor()
  await shot(page, 'enq-all.png')
  // one property, then its unread and read ones
  await tile(new RegExp(p1.code)).click(); await row(/Nisha/).waitFor({ state: 'detached' }); assert.deepEqual(await rows.evaluateAll(a => a.map(x => x.getAttribute('aria-label'))), ['Unread enquiry from Arjun', 'Read enquiry from Riya'], 'unread first')
  await view('Unread (1)').click(); await row(/Riya/).waitFor({ state: 'detached' }); await row(/Arjun/).getByRole('button', { name: 'Mark as read' }).click(); await page.getByText('No unread enquiries.').waitFor(); await tile(new RegExp(p1.code)).getByText('All read').waitFor()
  await view('Read (2)').click(); await row(/Riya/).waitFor(); assert.equal(await rows.count(), 2); await row(/Riya/).getByRole('button', { name: 'Mark as unread' }).click(); await row(/Riya/).waitFor({ state: 'detached' })
  // contacted also means read
  await view(/^All/).click(); await row('Unread enquiry from Riya').getByRole('button', { name: 'Mark contacted' }).click(); await row('Read enquiry from Riya').getByText('contacted', { exact: true }).waitFor()
  await tile(/^Other/).click(); await row(/Vikram/).waitFor(); assert.equal(await rows.count(), 1)
  await page.getByLabel('Search enquiries').fill('zzz'); await page.getByText('No enquiries match your filters.').waitFor()
  const phone = await newPage(MOBILE); await uiLogin(phone); await phone.locator('nav.adm-tabs button', { hasText: 'Enquiries' }).first().click(); await phone.getByRole('article').first().waitFor()
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); await shot(phone, 'enq-m.png')
  for (const e of await api.enquiries()) await api.del(`/api/v1/admin/enquiries/${e.id}`)
  assert.deepEqual(page.errors, []); assert.deepEqual(phone.errors, [])
})
