// Property forms: Tab in an empty box uses its grey example; elsewhere Tab stays Tab.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, closeBrowser } from './helpers.mjs'

after(closeBrowser)
test('Tab fills the grey example in property forms only', async () => {
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); const tab = t => page.locator('nav.adm-tabs button', { hasText: t }).first().click()
  const here = el => el.evaluate(e => e === document.activeElement), key = k => page.keyboard.press(k)
  await tab('Properties'); await page.getByRole('button', { name: '+ Add New Property' }).first().click()
  const w = page.getByRole('dialog', { name: 'Add new property' }), name = w.getByLabel(/^Property name/), loc = w.getByLabel(/^Location shown/)
  await w.getByText('press Tab in an empty box').waitFor()
  await name.focus(); await key('Tab'); assert.equal(await name.inputValue(), "Aravali Farm – A Unit of Basera Stay's"); assert.ok(await here(name))
  await page.waitForTimeout(100); await page.keyboard.type('My Farm'); assert.equal(await name.inputValue(), 'My Farm', 'typing replaces the example')
  await key('Tab'); assert.ok(!await here(name)); await key('Shift+Tab'); assert.ok(await here(name)); assert.equal(await name.inputValue(), 'My Farm')
  await loc.focus(); await key('Tab'); assert.equal(await loc.inputValue(), 'Noida · Sector 135')
  // emptied again: Tab goes on, nobody is kept in a box
  await page.waitForTimeout(100); await key('Backspace'); await key('Tab'); assert.equal(await loc.inputValue(), ''); assert.ok(!await here(loc))
  // a box with an instruction is not filled
  const map = w.getByLabel(/^Google Maps link/); await map.focus(); await key('Tab'); assert.equal(await map.inputValue(), ''); assert.ok(!await here(map))
  await page.reload(); await tab('Website Texts'); const find = page.getByPlaceholder(/e\.g\. Enquire/).first(); await find.focus(); await key('Tab'); assert.equal(await find.inputValue(), ''); assert.ok(!await here(find))
  // editor of a property: saved like typed text
  await tab('Properties'); await page.locator('.pc-title').first().click(); await page.locator('.ed-sq[data-tabfill]').waitFor()
  if (process.env.SH) await page.screenshot({ path: process.env.SH + '/tf-edit.png' })
  const alt = page.locator('.ed-sq[data-tabfill]').getByPlaceholder(/e\.g\. /).first(); await alt.focus(); const want = (await alt.getAttribute('placeholder')).split('e.g. ')[1]; await key('Tab'); assert.equal(await alt.inputValue(), want)
  await page.getByRole('button', { name: /^Save changes/ }).first().click(); await page.getByText('Saved ✓').first().waitFor(); assert.deepEqual(page.errors, [])
})
