// Admin → Properties → Tags & sections: adding a tag says what happened, and keeps it after Save and reload.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { DESKTOP, MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
for (const [size, opts, name] of [['computer', DESKTOP, 'Cottage'], ['phone', MOBILE, 'Resort']]) test(`add a tag (${size})`, async () => {
  const api = await adminApi(), page = await newPage(opts); page.setDefaultTimeout(10000)
  const open = async () => { await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click(); await page.locator('.st-ed summary').click() }
  await uiLogin(page); await open()
  const box = page.locator('#new-tag-name'), add = page.getByRole('button', { name: '+ Add tag' }), note = page.locator('#new-tag-note'), kinds = page.locator('.st-kind'), before = await kinds.count()
  await add.click(); assert.match(await note.innerText(), /Type the name/)
  await box.fill(' farmhouse '); await add.click(); assert.match(await note.innerText(), /already a tag/); assert.equal(await kinds.count(), before)
  await box.fill(name); await add.click(); assert.match(await note.innerText(), /added ✓ Now click Save changes/); assert.equal(await kinds.count(), before + 1); assert.equal(await box.inputValue(), '')
  await page.locator('.kind-tabs').getByRole('tab', { name: new RegExp(name) }).waitFor()
  await box.fill(name); await box.press('Enter'); assert.match(await note.innerText(), /already a tag/); await box.fill('')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.adm-top button', { hasText: /^Save/ }).click(); await page.getByText('Saved ✓').first().waitFor()
  assert.ok((await api.content()).stayTypes.extra.some(e => e.one === name)); await page.reload(); await open(); assert.equal(await kinds.count(), before + 1)
  // deleted: it waits in Recovery and is not replaced by a new tag with the same name
  await kinds.last().getByRole('button', { name: 'Delete tag' }).click(); await page.getByRole('button', { name: /Yes, delete tag/ }).click()
  await box.fill(name); await add.click(); assert.match(await note.innerText(), /Restore it in Recovery/); assert.deepEqual(page.errors, [])
})

for (const [size, opts] of [['computer', DESKTOP], ['phone', MOBILE]]) test(`the default tags: hide and show (${size})`, async () => {
  const api = await adminApi(), page = await newPage(opts); page.setDefaultTimeout(10000)
  const open = async () => { await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click(); await page.locator('.st-ed summary').click() }
  const save = async () => { await page.locator('.adm-top button', { hasText: /^Save/ }).click(); await page.getByText('Saved ✓').first().waitFor() }
  const sw = n => page.getByRole('switch', { name: `Show ${n} on the website` }), hidden = async () => (await api.content()).properties.map(p => p.hidden)
  await api.saveContent(c => { c.properties.forEach(p => { p.hidden = false }); c.properties[0].propertyType = 'tag:villa' })
  await uiLogin(page); await open()
  for (const n of ['Farmhouse', 'Airbnb', 'Villa', 'Hotel']) assert.ok(await sw(n).isChecked(), n)
  assert.equal(await page.locator('.st-kind', { hasText: 'Default tag' }).getByRole('button', { name: 'Delete tag' }).count(), 0)
  if (process.env.TAG_SHOT) await page.locator('.st-ed').screenshot({ path: `${process.env.TAG_SHOT}/tags-${size}.png` })
  const before = await hidden()
  await sw('Hotel').click(); assert.equal(await sw('Hotel').isChecked(), false) // empty: not asked
  assert.equal(await page.locator('.pc-move').first().locator('option', { hasText: 'Hotel' }).count(), 0, 'cannot be chosen')
  await sw('Villa').click(); await page.getByRole('button', { name: 'Hide tag' }).click(); assert.equal(await sw('Villa').isChecked(), false)
  await save(); assert.deepEqual(await hidden(), before.map((h, i) => (i ? h : true)), 'only the villa is hidden')
  await page.reload(); await open(); assert.equal(await sw('Villa').isChecked(), false)
  await sw('Villa').click(); await sw('Hotel').click(); await save(); assert.deepEqual(await hidden(), before, 'back as it was')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(page.errors, [])
})
