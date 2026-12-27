// Admin → Notes & Finance: expenses, income, a record per property, notes with reminders
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { parseItems, itemsToText } from '../../lib/itemText.ts'
import { newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, n) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, `fin-${n}.png`), fullPage: true })
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }

test('items typed in one box', () => {
  const ok = t => { const x = parseItems(t); assert.deepEqual(x.problems, [], t); return x.items.map(i => `${i.name}|${i.qty}|${i.price}`).join(' ') }
  assert.equal(ok('Milk 60, Rice 10 x 45,Oil 5 kg 700\n\nSoap: ₹1,200; दूध 60/-'), 'Milk|1|60 Rice|10|45 Oil 5 kg|1|700 Soap|1|1200 दूध|1|60'); assert.equal(ok('TV 1,20,000\nEggs 12 x 7 = 84\nAloo 2.5kg x 30\nBox 20\n7 Up 40\nTea - 10.50'), 'TV|1|120000 Eggs|12|7 Aloo (kg)|2.5|30 Box|1|20 7 Up|1|40 Tea|1|10.50')
  assert.equal(ok(' , \n'), ''); for (const [t, re] of [['Milk', /price at the end/], ['60', /name of the item/], ['Milk 60 Rice 45', /comma or a new line/], ['Rice 10 45', /10 x 45/]]) { const x = parseItems(t); assert.equal(x.items.length, 0, t); assert.match(x.problems[0], re) }
  const text = 'Milk 60\nRice 10 x 45'; assert.equal(itemsToText(parseItems(text).items), text)
})

test('notes and finance: everything in one place, property by property', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM')), month = iso(0).slice(0, 7), next = new Date(+month.slice(0, 4), +month.slice(5), 2).toLocaleDateString('en-CA')
  // a booking of this month: 9,000 after commission; its diesel is an expense
  const b = await api.post('/api/v1/admin/platform-bookings', { propertyId: farm.id, platform: 'Airbnb', guestName: 'Ravi', checkIn: `${month}-10`, checkOut: `${month}-12`, amount: 10000, commission: 1000 }); assert.equal(b.status, 201)
  await api.patch(`/api/v1/admin/platform-bookings/${b.body.data.id}/diesel`, { amount: 700, mode: 'Cash' })
  const page = await newPage(); page.setDefaultTimeout(8000); page.on('dialog', d => { page.errors.push('browser popup'); d.dismiss() }); await uiLogin(page)
  const tab = page.locator('nav.adm-tabs button', { hasText: 'Notes & Finance' }), dlg = page.getByRole('dialog'), d = l => dlg.getByLabel(l, { exact: true }), total = page.getByRole('region', { name: 'Total' })
  const sec = n => page.getByRole('group', { name: 'Section' }).getByRole('button', { name: n }), exp = page.getByRole('region', { name: 'Expenses', exact: true }), die = page.getByRole('region', { name: 'Diesel', exact: true })
  const types = page.getByRole('group', { name: 'Choose property type' }), all = () => types.getByRole('button', { name: 'All properties' }).click(), card = page.locator('button.rv-card', { hasText: farm.code }), general = page.locator('button.rv-card', { hasText: 'General' })
  await tab.click(); await total.getByText('₹8,300').waitFor(); assert.equal(await exp.count(), 0, 'first only the properties'); assert.match(await card.innerText(), /₹9,000\s*revenue received\s*₹0\s*expenses\s*₹700\s*diesel\s*₹8,300\s*profit\s*0\s*open notes/); await card.click(); await exp.getByText('No expenses written down yet.').waitFor(); await sec('Diesel').click(); assert.match(await die.innerText(), /Diesel[\s\S]*Stay of Ravi[\s\S]*From the booking/)
  // diesel: its own button and tab, never among the expenses
  await die.getByRole('button', { name: '+ Add diesel' }).click(); assert.equal(await d('Category *').count(), 0); await d('Amount (₹) *').fill('2000'); await d('Details').fill('20 litres'); await shot(page, 'dieselform'); await dlg.getByRole('button', { name: 'Save diesel' }).click(); await dlg.waitFor({ state: 'detached' })
  await die.getByText('20 litres').waitFor(); await total.getByText('₹6,300').waitFor(); assert.match(await total.innerText(), /Expenses\s*₹0[\s\S]*Diesel\s*₹2,700/); await shot(page, 'diesel')
  await die.getByRole('button', { name: /^Delete Diesel/ }).click(); await page.getByRole('dialog', { name: 'Delete this diesel entry?' }).getByRole('button', { name: 'Delete' }).click(); await total.getByText('₹8,300').waitFor(); await sec('Expenses').click()
  await exp.getByRole('button', { name: '+ Add expense' }).click(); assert.ok(!(await d('Category *').innerText()).includes('Diesel')); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog'))
  // expense
  await exp.getByRole('button', { name: '+ Add expense' }).click(); await dlg.waitFor(); assert.equal(await d('Date *').inputValue(), iso(0))
  await d('Amount (₹) *').fill('0'); await d('Category *').selectOption('Electricity'); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.getByText(/more than ₹0/).waitFor()
  await d('Amount (₹) *').fill('4500'); assert.equal(await d('Property').inputValue(), farm.id); await d('Details').fill('Meter bill'); await shot(page, 'form'); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.waitFor({ state: 'detached' })
  await exp.getByText('Meter bill').waitFor(); await total.getByText('₹3,800').waitFor()
  // own category, general; offered again next time
  await exp.getByRole('button', { name: '+ Add expense' }).click(); await d('Amount (₹) *').fill('6000'); await d('Category *').selectOption('Other…'); await d('Name it *').fill('Office tea'); await d('Property').selectOption(''); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.waitFor({ state: 'detached' })
  await exp.getByText('Office tea').first().waitFor(); await total.getByText('Loss').waitFor(); assert.ok(!(await exp.innerText()).includes('Meter bill'), 'opens General, only its own'); await all(); await total.getByText('₹2,200').waitFor(); await general.click()
  assert.equal(await exp.getByRole('listitem').count(), 1); await exp.getByRole('button', { name: /^Edit Office tea/ }).click(); assert.equal(await d('Category *').inputValue(), 'Office tea')
  await d('Amount (₹) *').fill('600'); await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: 'Close without saving?' }).getByRole('button', { name: 'Keep editing' }).click(); await dlg.getByRole('button', { name: 'Save expense' }).click(); await total.getByText('₹600').first().waitFor(); await all(); await total.getByText('₹3,200').waitFor(); await shot(page, 'cards'); await card.click(); await exp.getByText('Meter bill').waitFor(); assert.equal(await exp.getByRole('listitem').count(), 1); await shot(page, 'expenses')
  await exp.getByLabel('Search').fill('meter'); assert.equal(await exp.getByRole('listitem').count(), 1)
  // a shopping list: the total adds itself up; typed prices are offered again
  const add = exp.getByRole('button', { name: '+ Add expense' }), before = exp.getByRole('listitem')
  await exp.getByLabel('Search').fill(''); await add.click(); await d('Category *').selectOption('Groceries'); await d('Item 1').fill('Milk'); await d('Quantity 1').fill('2.5'); await d('Price 1').fill('60'); await d('Price 1').press('Enter')
  await page.waitForTimeout(100); await page.keyboard.type('Rice'); assert.equal(await d('Item 2').inputValue(), 'Rice'); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.getByText(/quantity and price of Rice/).waitFor()
  await d('Quantity 2').fill('10'); await d('Price 2').fill('45'); await dlg.getByText('₹600').waitFor(); await d('Paid to').fill('Gupta Store'); await shot(page, 'items'); await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'm-items'); assert.ok(await dlg.evaluate(e => e.querySelector('.pfd-body').scrollWidth <= e.clientWidth)); await page.setViewportSize({ width: 1366, height: 768 })
  await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.waitFor({ state: 'detached' }); await exp.getByText('Paid to Gupta Store').waitFor(); await exp.getByText('2 items').click(); assert.match((await exp.innerText()).replace(/\s+/g, ' '), /Milk 2.5 × ₹60 ₹150 Rice 10 × ₹45 ₹450/); await shot(page, 'itemlist')
  await exp.getByLabel('Search').fill('rice'); assert.equal(await before.count(), 1); await exp.getByLabel('Search').fill('')
  await add.click(); await d('Category *').selectOption('New items'); await d('Item 1').fill('milk'); assert.equal(await d('Price 1').inputValue(), '60', 'last price'); await dlg.getByRole('button', { name: 'Write only the total' }).click(); assert.equal(await d('Amount (₹) *').inputValue(), '60'); await dlg.getByRole('button', { name: 'Cancel' }).click(); await page.getByRole('dialog', { name: 'Close without saving?' }).getByRole('button', { name: 'Close', exact: true }).click(); await page.waitForFunction(() => !document.querySelector('dialog'))
  // a bill of 5,000, everything in one box
  await add.click(); await d('Category *').selectOption('Groceries'); await dlg.getByRole('button', { name: 'All in one box' }).click(); await d('Bill total (₹), optional').fill('5000'); const box = d('Items with their price')
  await box.fill('Atta 10 x 45, Oil 5 kg 700\nChicken 3,000\nMilk'); await dlg.getByText(/“Milk”: write the price/).waitFor(); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.getByRole('alert').getByText(/write the price/).waitFor(); await box.press('End'); await box.pressSequentially(' 60')
  await dlg.getByText('₹790 of the bill is not in the list yet.').waitFor(); await shot(page, 'box'); await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'm-box'); await page.setViewportSize({ width: 1366, height: 768 })
  await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.getByRole('alert').getByText(/add up to ₹4,210, but the bill total is ₹5,000/).waitFor(); await dlg.getByRole('button', { name: /Other items/ }).click(); assert.equal(await dlg.getByText('of the bill').count(), 0)
  await dlg.getByRole('button', { name: 'One by one' }).click(); assert.deepEqual([await d('Item 5').inputValue(), await d('Price 5').inputValue(), await d('Quantity 1').inputValue()], ['Other items', '790', '10']); await dlg.getByRole('button', { name: 'All in one box' }).click(); assert.match(await box.inputValue(), /^Atta 10 x 45\nOil 5 kg 700\nChicken 3000\nMilk 60\nOther items 790$/)
  await dlg.getByRole('button', { name: 'Save expense' }).click(); await page.waitForFunction(() => !document.querySelector('dialog')); await exp.getByText('5 items').waitFor(); await exp.getByText('− ₹5,000').waitFor()
  await exp.getByRole('button', { name: /^Edit Groceries.*5,000/ }).click(); assert.equal(await d('Item 3').inputValue(), 'Chicken'); await dlg.getByRole('button', { name: 'Cancel' }).click(); await page.waitForFunction(() => !document.querySelector('dialog'))
  await exp.getByRole('button', { name: /^Delete Groceries.*5,000/ }).click(); await page.getByRole('dialog', { name: 'Delete this expense?' }).getByRole('button', { name: 'Delete' }).click(); await exp.getByText('5 items').waitFor({ state: 'detached' })
  // salary: the caretaker is filled in, and it is repeated with one click
  await add.click(); await d('Category *').selectOption('Caretaker salary'); if (farm.caretakerName) assert.equal(await d('Paid to').inputValue(), farm.caretakerName); await d('Paid to').fill('Ramesh'); await d('Amount (₹) *').fill('12000'); await d('Date *').fill(`${month}-01`); await dlg.getByRole('button', { name: 'Save expense' }).click(); await dlg.waitFor({ state: 'detached' })
  await exp.getByRole('button', { name: /^Repeat Caretaker salary/ }).click(); assert.deepEqual([await d('Date *').inputValue(), await d('Amount (₹) *').inputValue(), await d('Paid to').inputValue()], [iso(0), '12000', 'Ramesh']); await dlg.getByRole('button', { name: 'Save expense' }).click(); const twice = page.getByRole('dialog', { name: 'Already written down?' }); await twice.getByText(/Ramesh already got ₹12,000 salary this month/).waitFor(); await shot(page, 'twice'); await twice.getByRole('button', { name: 'Save anyway' }).click(); await page.waitForFunction(() => !document.querySelector('dialog')); await exp.getByRole('button', { name: /^Delete Caretaker salary/ }).nth(1).waitFor()
  for (const n of [/^Delete Caretaker/, /^Delete Caretaker/, /^Delete Groceries/]) { const c = await before.count(); await exp.getByRole('button', { name: n }).first().click(); await page.getByRole('dialog', { name: 'Delete this expense?' }).getByRole('button', { name: 'Delete' }).click(); await page.waitForFunction(k => document.querySelectorAll('.rv-list ul>li').length === k, c - 1) }
  // income, in another month: the page goes there
  await sec('Revenue').click(); const inc = page.getByRole('region', { name: 'Revenue', exact: true }); assert.match(await inc.innerText(), /Booking[\s\S]*Ravi, Airbnb[\s\S]*₹9,000/)
  await inc.getByRole('button', { name: '+ Add income' }).click(); await d('Amount (₹) *').fill('2000'); await d('Source *').selectOption('Food'); await d('Date *').fill(next); await dlg.getByText(/in the future/).waitFor(); await dlg.getByRole('button', { name: 'Save income' }).click(); await page.getByRole('dialog', { name: 'Is this date right?' }).getByRole('button', { name: 'Save with this date' }).click(); await page.getByRole('dialog', { name: 'Is this date right?' }).waitFor({ state: 'detached' }); await dlg.waitFor({ state: 'detached' })
  await inc.getByText('Food').waitFor(); await total.getByText('₹2,000').first().waitFor(); assert.ok(!(await inc.innerText()).includes('Ravi')); await page.getByRole('button', { name: 'Month before' }).click(); await inc.getByText('Ravi, Airbnb').waitFor()
  // one type: its properties only
  await all(); await types.getByRole('button', { name: /Farmhouse/ }).click(); assert.equal(await general.count(), 0); assert.equal(await page.locator('button.rv-card').count(), 2); await total.getByText('₹3,800').waitFor(); await shot(page, 'type')
  await page.getByRole('group', { name: 'Choose property', exact: true }).getByRole('button', { name: new RegExp(farm.code) }).click(); await inc.waitFor(); assert.match(await total.innerText(), /₹9,000[\s\S]*₹4,500[\s\S]*₹700[\s\S]*₹3,800/)
  // notes: a notepad that saves by itself
  await sec('Notes').click(); const notes = page.getByRole('region', { name: 'Notes', exact: true }), title = notes.getByLabel('Title'), text = notes.getByLabel('Note', { exact: true }), saved = () => notes.getByRole('status').getByText('Saved', { exact: true }).waitFor(), row = n => notes.locator('.np-list').getByRole('button', { name: n }), btn = n => notes.getByRole('button', { name: n, exact: true })
  const stored = async () => (await api.get('/api/v1/admin/finance/notes')).body.data
  await notes.getByText('No notes yet.').waitFor(); await btn('New note').click(); await btn('New note').click(); await page.waitForTimeout(1500); assert.equal((await stored()).length, 0, 'an empty page is not saved')
  await title.click(); await page.keyboard.type('Pay the pool man'); await page.keyboard.press('Enter'); await page.keyboard.type('Call first\n90000 00000'); await saved(); let all1 = await stored(); assert.deepEqual([all1.length, all1[0].title, all1[0].body, all1[0].propertyId], [1, 'Pay the pool man', 'Call first\n90000 00000', farm.id])
  // slow server, still typing: one note, newest text wins
  await page.route(/finance\/notes/, async x => { if (x.request().method() !== 'GET') await new Promise(f => setTimeout(f, 700)); await x.continue() })
  await btn('New note').click(); await page.keyboard.type('Towels'); await page.waitForTimeout(1500); await page.keyboard.type(' and soap'); await saved(); await page.unroute(/finance\/notes/)
  all1 = await stored(); assert.equal(all1.length, 2); assert.deepEqual(all1.map(n => n.title).sort(), ['Pay the pool man', 'Towels and soap'])
  // no connection: says so, stays on the page, saves later
  await page.route(/finance\/notes/, x => x.abort()); await text.fill('20 pieces'); await notes.getByRole('alert').filter({ hasText: 'Not saved yet' }).waitFor(); await row('Pay the pool man').click(); await page.waitForTimeout(300); assert.equal(await title.inputValue(), 'Towels and soap', 'the unsaved page stays open')
  await page.unroute(/finance\/notes/); await btn('Try again').click(); await saved(); assert.equal((await stored()).find(n => n.title === 'Towels and soap').body, '20 pieces')
  // switching at once saves too; reminder, pin, search
  await text.fill('30 pieces'); await row('Pay the pool man').click(); await page.waitForFunction(() => document.querySelector('.np-title').value === 'Pay the pool man'); assert.equal((await stored()).find(n => n.title === 'Towels and soap').body, '30 pieces')
  await notes.getByLabel('Remind me on').fill(iso(-1)); await notes.getByRole('group', { name: 'Due' }).getByText('Pay the pool man').waitFor(); await tab.getByText('Notes & Finance (1)').first().waitFor(); await saved()
  await row('Towels and soap').click(); await btn('Pin to the top').click(); await notes.getByRole('group', { name: 'Pinned' }).getByText('Towels').waitFor(); await saved(); await shot(page, 'notes')
  await notes.getByLabel('Search notes').fill('90000'); assert.equal(await notes.locator('.np-row').count(), 1); await notes.getByLabel('Search notes').fill('zzz'); await notes.getByText('Nothing found.').waitFor(); await notes.getByLabel('Search notes').fill('')
  // other property, reload
  await notes.getByLabel('Property of this note').selectOption(''); await page.waitForFunction(() => document.querySelectorAll('.np-row').length === 1); assert.equal(await title.inputValue(), 'Towels and soap'); assert.equal(await row('Pay the pool man').count(), 0, 'General shows only its own notes')
  await all(); assert.match(await card.innerText(), /1\s*open note\s*1 due/); await card.click(); await notes.waitFor(); assert.equal(await title.inputValue(), 'Pay the pool man')
  // deleted in another window while open here: the text is kept as a new note
  await api.del(`/api/v1/admin/finance/notes/${(await stored()).find(n => n.title === 'Pay the pool man').id}`); await text.fill('Call at 5'); await saved(); assert.equal((await stored()).filter(n => n.body === 'Call at 5').length, 1)
  await btn('Mark as done').click(); await notes.getByRole('group', { name: 'Done' }).getByText('Pay the pool man').waitFor(); assert.equal(await notes.locator('.np-row').count(), 1, 'the deleted one is gone from the list'); await tab.getByText('(1)').first().waitFor({ state: 'detached' })
  await btn('New note').click(); await page.keyboard.type('Old list'); await saved(); await btn('Delete note').click(); await page.getByRole('dialog', { name: 'Delete this note?' }).getByRole('button', { name: 'Delete' }).click(); await row('Old list').waitFor({ state: 'detached' }); assert.equal((await stored()).length, 2)
  // the window is reloaded right after the last key: nothing is lost
  const p2 = await newPage(); p2.on('dialog', x => x.accept()); await uiLogin(p2); await p2.locator('nav.adm-tabs button', { hasText: 'Notes & Finance' }).click(); await p2.locator('button.rv-card', { hasText: farm.code }).click(); await p2.getByRole('group', { name: 'Section' }).getByRole('button', { name: 'Notes' }).click()
  await p2.getByLabel('Note', { exact: true }).fill('Last words'); await p2.reload(); await p2.waitForTimeout(500); assert.equal((await stored()).filter(n => n.body === 'Last words').length, 1); await p2.close()
  // phone
  await page.setViewportSize({ width: 390, height: 844 })
  const fits = async n => { await page.waitForTimeout(150); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), `${n} fits a phone`); await shot(page, `m-${n}`) }
  for (const s of ['Notes', 'Revenue', 'Diesel', 'Expenses']) { await sec(s).click(); await fits(s) }
  await sec('Notes').click(); await row('Pay the pool man').click(); await title.waitFor(); await fits('page'); await notes.locator('.np-back').click(); await row('Pay the pool man').waitFor(); await sec('Expenses').click()
  await all(); await fits('cards')
  await page.setViewportSize({ width: 1366, height: 768 }); await general.click(); await exp.getByRole('button', { name: /^Delete Office tea/ }).click(); await page.getByRole('dialog', { name: 'Delete this expense?' }).getByRole('button', { name: 'Delete' }).click(); await exp.getByText('Office tea').first().waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Whole year' }).click(); await exp.getByText(`Expenses in ${month.slice(0, 4)}`).waitFor()
  assert.equal((await api.del(`/api/v1/admin/platform-bookings/${b.body.data.id}`)).status, 204) // the other tests expect free dates
  assert.deepEqual(page.errors, [])
})
