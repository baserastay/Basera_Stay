// Strict rules: editable in the admin panel, common per type + own per property, never sent to visitors.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, API, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const values = list => list.locator('input,textarea').evaluateAll(els => els.map(e => e.value))

test('admin edits common + own strict rules; visitors never receive them', async () => {
  const api = await adminApi()
  // bookings of other tests also change the property's extras and rules: start clean
  await api.saveContent(c => { c.properties[0].strictRules = []; c.properties[0].paidExtras = ['Bonfire', 'Barbecue', 'Card games'].map(name => ({ name, price: '₹500' })) })
  const before = await api.content()
  assert.equal(before.strictRules.FM.length, 4); assert.equal(before.strictRules.AB.length, 3); assert.equal(before.strictRules.HL.length, 4)

  const page = await newPage()
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click()
  await page.getByRole('button', { name: /edit property/i }).first().click()
  const box = page.getByRole('region', { name: 'Strict rules' })
  const common = box.getByRole('group', { name: 'Fixed rules for all farmhouses' }), own = box.getByRole('group', { name: /^Rules only for FM/ })
  assert.deepEqual(await values(common), before.strictRules.FM)
  await common.getByRole('button', { name: '+ Add' }).click(); await common.locator('input,textarea').last().fill('E2E-COMMON-SECRET')
  await common.getByRole('button', { name: /^Remove / }).nth(1).click()
  await own.getByRole('button', { name: '+ Add' }).click(); await own.locator('input,textarea').last().fill('E2E-OWN-SECRET')
  await box.screenshot({ path: path.join(process.env.STRICT_SHOT || process.env.E2E_TMP, 'strict-rules.png') })
  const wifi = page.getByRole('region', { name: 'Wi-Fi' }), extras = page.getByRole('region', { name: 'Extra amenities (paid)' })
  await wifi.getByLabel('Wi-Fi name').fill('E2E-OWN-SECRET-net'); await wifi.getByLabel('Wi-Fi password').fill('E2E-OWN-SECRET-pw')
  // a farm starts with the usual three; the admin can remove them all
  for (const n of ['Bonfire', 'Barbecue', 'Card games']) { assert.equal(await extras.getByLabel('Extra amenity 1', { exact: true }).inputValue(), n); await extras.getByRole('button', { name: 'Remove extra amenity 1' }).click() }
  await extras.getByRole('button', { name: '+ Add usual: Bonfire, Barbecue, Card games' }).waitFor()
  for (const [i, [n, c]] of [['E2E-OWN-SECRET-bonfire', '₹1,500 per night'], ['Extra mattress', '₹300']].entries()) {
    await extras.getByRole('button', { name: '+ Add', exact: true }).click()
    await extras.getByLabel(`Extra amenity ${i + 1}`, { exact: true }).fill(n); await extras.getByLabel(`Charge for extra amenity ${i + 1}`).fill(c)
  }
  if (process.env.STRICT_SHOT) { await wifi.screenshot({ path: path.join(process.env.STRICT_SHOT, 'wifi.png') }); await extras.screenshot({ path: path.join(process.env.STRICT_SHOT, 'extras.png') }) }
  await page.getByRole('button', { name: /^save/i }).first().click()
  await page.getByText('Saved ✓').first().waitFor()

  const c = await api.content()
  assert.equal(c.strictRules.FM.length, 4); assert.equal(c.strictRules.FM[3], 'E2E-COMMON-SECRET')
  assert.deepEqual(c.strictRules.AB, before.strictRules.AB, 'Airbnb list untouched')
  assert.deepEqual(c.properties.map(p => p.strictRules), [['E2E-OWN-SECRET'], [], []])

  const saved = p => [p.wifiName, p.wifiPassword, p.paidExtras]
  const mine = ['E2E-OWN-SECRET-net', 'E2E-OWN-SECRET-pw', [{ name: 'E2E-OWN-SECRET-bonfire', price: '₹1,500 per night' }, { name: 'Extra mattress', price: '₹300' }]]
  assert.deepEqual(saved(c.properties[0]), mine); assert.deepEqual(saved(c.properties[1]), saved(before.properties[1]))

  // an emptied list stays empty; a save without strict rules (old backup) keeps them
  await api.saveContent(x => { x.strictRules.AB = [] })
  await api.saveContent(x => { delete x.strictRules; x.properties.forEach(p => { for (const k of ['strictRules', 'wifiName', 'wifiPassword', 'paidExtras']) delete p[k] }) })
  const kept = await api.content()
  assert.deepEqual(kept.strictRules.AB, []); assert.deepEqual(kept.properties[0].strictRules, ['E2E-OWN-SECRET']); assert.deepEqual(saved(kept.properties[0]), mine)

  const id = c.properties[0].id
  for (const u of [`${API}/api/content`, `${API}/api/v1/properties`, `${API}/api/v1/properties/${id}`, `${API}/api/v1/settings`, `${BASE}/`, `${BASE}/property/${id}`, `${BASE}/farmhouses-in-gurgaon`, `${BASE}/llms.txt`]) {
    const r = await fetch(u); const t = await r.text()
    assert.equal(r.status, 200, u)
    assert.ok(!/strictRules|wifiName|wifiPassword|paidExtras|caretakerName|caretakerPhone|E2E-(OWN|COMMON)-SECRET/.test(t), `strict rules leaked in ${u}`)
  }
  assert.deepEqual(page.errors, [])
})
