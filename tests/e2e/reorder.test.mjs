// Drag & drop reordering in the admin panel (house rules, amenities, FAQs…): handle drag, keyboard, text boxes still usable.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)

const values = list => list.locator('input,textarea').evaluateAll(els => els.map(e => e.value))

async function openFirstProperty(page) {
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click()
  await page.getByRole('button', { name: /edit property/i }).first().click()
}

async function setList(page, group, items) {
  // replace the list's rows with known values
  while (await group.locator('input,textarea').count() > 0) await group.getByRole('button', { name: /^Remove / }).first().click()
  for (const v of items) {
    await group.getByRole('button', { name: '+ Add' }).click()
    await group.locator('input,textarea').last().fill(v)
  }
}

test('amenities + house rules: drag by the ⠿ handle reorders; arrow keys reorder; typing and selecting text still work', async () => {
  const page = await newPage()
  await openFirstProperty(page)
  const am = page.getByRole('group', { name: 'Amenities' })
  await setList(page, am, ['Pool', 'Wifi', 'Parking', 'BBQ'])
  assert.deepEqual(await values(am), ['Pool', 'Wifi', 'Parking', 'BBQ'])

  // drag row 1 (Pool) by its handle onto row 3 (Parking)
  const handles = am.locator('button.drag-h')
  await handles.nth(0).dragTo(am.locator('input,textarea').nth(2))
  assert.deepEqual(await values(am), ['Wifi', 'Parking', 'Pool', 'BBQ'], 'dragged Pool to 3rd place')

  // dragging inside a text box (selecting text) must NOT move rows
  const box = await am.locator('input,textarea').nth(0).boundingBox()
  await page.mouse.move(box.x + 5, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + 5, box.y + box.height * 3, { steps: 8 }); await page.mouse.up()
  assert.deepEqual(await values(am), ['Wifi', 'Parking', 'Pool', 'BBQ'], 'selecting text did not reorder')

  // keyboard: focus the BBQ handle, ArrowUp twice → BBQ second; focus follows the row
  await handles.nth(3).focus()
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp')
  assert.deepEqual(await values(am), ['Wifi', 'BBQ', 'Parking', 'Pool'], 'arrow keys moved BBQ up twice')
  await page.keyboard.press('ArrowUp')
  assert.deepEqual(await values(am), ['BBQ', 'Wifi', 'Parking', 'Pool'], 'focus stayed on the moved row')
  await page.keyboard.press('ArrowUp') // already first: nothing happens
  assert.deepEqual(await values(am), ['BBQ', 'Wifi', 'Parking', 'Pool'])

  // typing still works after reordering
  await am.locator('input,textarea').nth(1).fill('Free Wifi')
  assert.deepEqual(await values(am), ['BBQ', 'Free Wifi', 'Parking', 'Pool'])

  // house rules use the same list
  const hr = page.getByRole('group', { name: 'House rules' })
  await setList(page, hr, ['No smoking', 'No pets', 'Quiet after 10'])
  await hr.locator('button.drag-h').nth(2).dragTo(hr.locator('input,textarea').nth(0))
  assert.deepEqual(await values(hr), ['Quiet after 10', 'No smoking', 'No pets'])

  // saved order reaches the server
  await page.locator('.ed-actions button', { hasText: /save changes/i }).click()
  await page.locator('.ed-actions button', { hasText: /^Saved$/ }).waitFor({ timeout: 20_000 })
  const c = await (await adminApi()).content()
  const p = c.properties.find(x => x.amenities.includes('Free Wifi'))
  assert.deepEqual(p.amenities, ['BBQ', 'Free Wifi', 'Parking', 'Pool'])
  assert.deepEqual(p.houseRules, ['Quiet after 10', 'No smoking', 'No pets'])
  assert.deepEqual(page.errors, [])
  await page.context().close()
})

test('FAQs: drag by the handle reorders question + answer together', async () => {
  const page = await newPage({ viewport: { width: 1366, height: 1400 } }) // whole FAQ card on screen: no scrolling mid-drag
  await openFirstProperty(page)
  const faqCard = page.getByRole('button', { name: '+ Add FAQ' }).locator('xpath=..') // the FAQs card
  while (await faqCard.getByRole('button', { name: 'Remove FAQ' }).count() > 0) await faqCard.getByRole('button', { name: 'Remove FAQ' }).first().click()
  for (const [q, a] of [['Q1', 'A1'], ['Q2', 'A2'], ['Q3', 'A3']]) {
    await faqCard.getByRole('button', { name: '+ Add FAQ' }).click()
    await faqCard.locator('input').last().fill(q)
    await faqCard.locator('textarea').last().fill(a)
  }
  await faqCard.scrollIntoViewIfNeeded()
  await faqCard.locator('button.drag-h').nth(0).dragTo(faqCard.locator('textarea').nth(2))
  assert.deepEqual(await faqCard.locator('input').evaluateAll(e => e.map(x => x.value)), ['Q2', 'Q3', 'Q1'])
  assert.deepEqual(await faqCard.locator('textarea').evaluateAll(e => e.map(x => x.value)), ['A2', 'A3', 'A1'], 'answers moved with their questions')
  assert.deepEqual(page.errors, [])
  await page.context().close()
})
