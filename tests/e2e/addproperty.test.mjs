// Add new property: every box of every step with the things people really type, paste, forget or do twice.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, adminApi, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const PNG = 'public/icon-512.png'
async function start(type) {
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click(); await page.getByRole('button', { name: '+ Add New Property' }).first().click()
  const w = page.getByRole('dialog', { name: 'Add new property' }); if (type) await w.getByRole('radio', { name: type }).last().click()
  const next = () => w.getByRole('button', { name: 'Next →' }).click(), step = s => w.locator('.wz-steps button', { hasText: s }).click()
  /** types each value, presses Next, expects the message */
  const refuse = async (box, list) => { for (const [v, msg] of list) { await box.fill(v); await next(); await w.locator('.wz-err', { hasText: msg }).first().waitFor().catch(() => assert.fail(`${JSON.stringify(v)} → ${msg}`)) } }
  const saved = async title => { const api = await adminApi(); let p; for (let i = 0; i < 30 && !p; i++) { p = (await api.content()).properties.find(x => x.title === title); if (!p) await page.waitForTimeout(200) } assert.ok(p, `${title} saved`); await api.saveContent(c => { c.properties = c.properties.filter(x => x.id !== p.id) }); return p }
  return { page, w, next, step, refuse, saved }
}

test('farm: all six steps, field by field', async () => {
  const { page, w, next, step, refuse, saved } = await start()
  const name = w.getByLabel(/^Property name/), card = w.getByLabel(/^Card name/), loc = w.getByLabel(/^Location shown/), bed = w.locator('#wz-bedrooms'), bath = w.locator('#wz-bathrooms'), beds = w.locator('#wz-beds'), code = w.getByLabel('Property code', { exact: true }), addr = w.getByLabel(/^Address for Google Map/), map = w.getByLabel(/^Google Maps link/)
  await next(); await page.waitForTimeout(100); assert.ok(await name.evaluate(e => e === document.activeElement), 'Next goes to the first wrong box')
  await refuse(name, [['    ', 'at least 5'], ['a    b', 'at least 5'], ['1234567', 'needs letters']]); await name.fill('E2E Pool Farmhouse Gurgaon'); await w.getByText('Another property already has this name').waitFor(); await name.fill('  Edge   Case Farm ')
  await refuse(card, [['!!!', 'needs letters']]); await card.fill('')
  await refuse(loc, [['  ', 'Enter the location'], ['12345', 'not only numbers'], ['https://maps.app.goo.gl/x', 'Write the area here']]); await loc.fill('x'.repeat(300)); assert.equal((await loc.inputValue()).length, 200); await loc.fill('सेक्टर 135 · Noida')
  assert.equal(await w.getByLabel(/price/i).count(), 0, 'prices are in Pricing')
  await refuse(bed, [['', '0 to 50'], ['100', '0 to 50'], ['2.5', 'whole number']]); await bed.fill('3'); await refuse(bath, [['', '0 to 50'], ['51', '0 to 50']]); await bath.fill('2'); await refuse(beds, [['2000', '0 to 200']]); await beds.fill('')
  assert.equal(await w.getByText('Guests (min – max)').count(), 0)
  await refuse(code, [['0', 'cannot be 0'], ['1', 'already used']]); await code.fill('77')
  await refuse(addr, [['https://maps.app.goo.gl/x', 'This is a link']]); await addr.fill('')
  await refuse(map, [['', 'Paste the Google Maps link'], ['hello', 'not a complete link'], ['https://', 'not a complete link']]); await map.fill('https://example.com/x'); await w.getByText('does not look like a Google Maps link').waitFor()
  await map.fill('maps.app.goo.gl/abc'); await map.blur(); assert.equal(await map.inputValue(), 'https://maps.app.goo.gl/abc'); await map.fill('My farm\nhttps://maps.app.goo.gl/abc see you'); assert.equal(await map.inputValue(), 'https://maps.app.goo.gl/abc')
  await next(); await next(); await w.locator('.wz-err', { hasText: 'at least one photo' }).waitFor(); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.wz-ph').first().waitFor()
  await next(); const about = w.locator('textarea').first(); await refuse(about, [['short', 'at least 30'], [' '.repeat(40), 'at least 30'], ['1'.repeat(40), 'in words']])
  await about.fill('y'.repeat(10050)); assert.equal((await about.inputValue()).length, 10000); await w.getByText('the rest was cut off').waitFor(); await about.fill('A calm farm for families, made only for this test.')
  const own = w.getByLabel('Add your own amenity'); await own.fill('private  SWIMMING pool'); await own.press('Enter'); await w.locator('.chip.on', { hasText: 'Private Swimming Pool' }).waitFor(); await own.fill('Private swimming pool'); await own.press('Enter'); await w.getByText('is already selected').waitFor()
  await own.fill('🎱 Pool table'); await next() // Add was not pressed
  await w.getByRole('button', { name: '+ Add rule' }).click(); const rules = w.getByLabel(/^House rule/); await rules.last().fill(await rules.first().inputValue()); await w.getByRole('button', { name: '+ Add rule' }).click()
  await w.getByRole('button', { name: '+ Add FAQ' }).click(); const n = await w.locator('.wz-faq').count(); await w.getByLabel(`FAQ ${n} question`).fill('Is there a lift?'); await next(); await w.locator('.wz-err', { hasText: `FAQ ${n} has no answer` }).waitFor(); await w.getByLabel(`FAQ ${n} answer`).fill('No.'); await next()
  const pick = v => w.getByLabel('Add a platform').selectOption(v), link = i => w.getByLabel(/^Property link/).nth(i)
  await pick('airbnb'); await link(0).fill('https://'); await next(); await w.locator('.wz-err', { hasText: 'Airbnb link is not complete' }).waitFor()
  await link(0).fill('www.airbnb.co.in/rooms/1'); await link(0).blur(); assert.equal(await link(0).inputValue(), 'https://www.airbnb.co.in/rooms/1'); await pick('custom'); await link(1).fill('https://www.airbnb.co.in/rooms/1/'); await next(); await w.locator('.wz-err', { hasText: 'same link is there twice' }).waitFor()
  await link(1).fill(''); await next(); assert.equal(await w.locator('.wz-todo').count(), 0)
  await w.getByRole('button', { name: /^Create/ }).dblclick(); await w.waitFor({ state: 'detached' })
  await page.getByText('Saved ✓').first().waitFor()
  // Pricing opens with this farm only
  const pc = page.getByRole('region', { name: 'Edge Case Farm', exact: true }), one = pc.getByLabel('Weekday price for 1 guest', { exact: true }); await one.waitFor(); assert.equal(await page.locator('.pr-card').count(), 1); await pc.getByText('No price yet', { exact: true }).first().waitFor()
  for (const [v, want] of [['₹ 10,000/-', '10000'], ['Rs. 1,50,000', '150000'], ['१२०००', '12000'], ['', '']]) { await one.fill(v); assert.equal(await one.inputValue(), want) }
  const site = await page.context().newPage(), id = `/property/${(await (await adminApi()).content()).properties.find(x => x.title === 'Edge Case Farm').id}`; await site.goto(new URL(id, page.url()).href); await site.getByText('3 Bedrooms').first().waitFor(); assert.deepEqual(await site.locator('div').filter({ hasText: /^\s*(\d[\d-]*\+? Guests?)?\s*$/ }).filter({ has: site.locator('svg circle') }).evaluateAll(l => l.map(e => e.innerText)), [], 'no guests tag, not even an empty one'); if (process.env.SH) await site.screenshot({ path: process.env.SH + '/noguests.png' }); await site.close()
  const p = await saved('Edge Case Farm'); assert.deepEqual([p.code, p.guests, p.price, p.bedrooms, p.cardTitle, p.mapUrl], ['FM077', '', '', 3, 'Edge Case Farm', 'https://maps.app.goo.gl/abc'])
  assert.deepEqual(p.bookedDates, [], 'the double click blocks no date'); assert.equal(p.amenities.length, 2); assert.ok(p.amenities.includes('🎱 Pool table')); assert.equal(p.houseRules.length, 2, 'the double and the empty rule are left out'); assert.ok(p.faqs.some(f => f.question === 'Is there a lift?')); assert.deepEqual(page.errors, [])
})

test('hotel: room categories; photos on their way never land in another category', async () => {
  const { page, w, next, step, refuse, saved } = await start(/Hotel/)
  await w.getByLabel(/^Property name/).fill('Edge Case Hotel'); await w.getByLabel(/^Location shown/).fill('Noida'); await w.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e')
  const f = (c, what) => w.getByLabel(`${c} ${what}`, { exact: true })
  await refuse(f('Deluxe', 'number of rooms'), [['', 'at least 1 room'], ['20.5', 'whole numbers only'], ['1000', 'At most 999']]); await f('Deluxe', 'number of rooms').fill('2')
  await refuse(f('Deluxe', 'number of people'), [['100', '1 to 50'], ['', '1 to 50']]); await f('Deluxe', 'number of people').fill('3')
  await refuse(w.getByLabel('Room category 2 name'), [['', 'needs a name'], [' standard ', 'same name']]); await w.getByLabel('Room category 2 name').fill('Deluxe')
  // a photo of Standard is still being sent when Standard is removed
  let free; const held = new Promise(r => { free = r }); await page.route('**/api/upload', async r => { await held; await r.continue().catch(() => {}) }, { times: 1 })
  await step('Photos'); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.upj').first().waitFor()
  await step('Basics'); await w.getByRole('button', { name: 'Remove Standard' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Keep' }).click(); assert.equal(await w.locator('.wz-room').count(), 3)
  await w.getByRole('button', { name: 'Remove Standard' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Remove' }).click(); await w.locator('.wz-room').nth(2).waitFor({ state: 'detached' }); assert.equal(await w.locator('.wz-room').count(), 2)
  free(); await page.waitForTimeout(1200); await step('Photos'); for (const c of ['Deluxe', 'Super Deluxe']) { await w.getByRole('tab', { name: new RegExp(`^${c}`) }).click(); assert.equal(await w.locator('.wz-ph').count(), 0, c) }
  for (const c of ['Deluxe', 'Super Deluxe']) { await w.getByRole('tab', { name: new RegExp(`^${c}`) }).click(); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.wz-ph').first().waitFor() }
  await next(); await w.locator('textarea').first().fill('A quiet hotel close to the metro, for a test only.')
  await w.getByRole('tab', { name: /^Deluxe/ }).click(); await w.getByLabel('Add your own amenity').fill('Gym'); await w.getByRole('tab', { name: /^Super/ }).click(); assert.equal(await w.locator('.chip.on').count(), 0); await step('Review')
  await w.getByRole('button', { name: /^Create/ }).click(); await w.waitFor({ state: 'detached' }); const p = await saved('Edge Case Hotel')
  assert.match(p.code, /^HL\d{3}$/); assert.deepEqual(p.roomTypes.map(r => [r.name, r.price, r.count, r.guests, r.images.length, r.amenities]), [['Deluxe', 0, 2, 3, 1, ['Gym']], ['Super Deluxe', 0, 1, 2, 1, []]]); assert.deepEqual(page.errors, [])
})

test('a photo that failed is asked about; nothing typed is lost by Esc', async () => {
  const { page, w, next, step } = await start(); await step('Photos')
  await page.route('**/api/upload', r => r.fulfill({ status: 400, json: { error: 'Broken photo' } })); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.upj.failed').waitFor()
  await next(); await w.locator('.wz-err', { hasText: '1 photo not added yet' }).waitFor(); await w.locator('.upj').getByRole('button', { name: /^Remove/ }).click(); await w.locator('.wz-err', { hasText: 'not added yet' }).waitFor({ state: 'detached' })
  await step('Details'); await w.getByLabel('Add your own amenity').fill('Gym'); await page.keyboard.press('Escape'); await w.waitFor({ state: 'detached' })
  await page.locator('nav.adm-tabs button', { hasText: 'Draft' }).first().click(); await page.getByRole('button', { name: /^Continue/ }).first().click(); assert.equal(await w.getByLabel('Add your own amenity').inputValue(), 'Gym')
})
