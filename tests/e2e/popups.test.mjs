// The admin portal shows its own popups, never the browser's confirm / alert / prompt.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const tab = (page, name) => page.locator('nav.adm-tabs button', { hasText: name }).first()

test('own popups instead of browser ones: log out with unsaved edits, new password for a team member', async () => {
  const page = await newPage()
  page.on('dialog', d => { page.errors.push('browser popup: ' + d.message()); d.dismiss() })
  await uiLogin(page)
  // a team member (test data): your own row has no reset / block buttons
  const made = await page.evaluate(() => fetch('/api/v1/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Popup Member', email: 'popup@example.test', password: 'popup12345', role: 'admin' }) }).then(r => r.status))
  assert.ok([201, 409].includes(made), String(made))
  const pop = page.getByRole('dialog')
  await tab(page, 'Hero').click(); await page.getByLabel('Hero title').fill('Not saved')
  await page.getByRole('button', { name: /log out/i }).first().click()
  assert.match(await pop.innerText(), /Log out without saving/); await pop.getByRole('button', { name: 'Stay' }).click(); await pop.waitFor({ state: 'detached' })
  assert.equal(await page.getByLabel('Hero title').inputValue(), 'Not saved')
  await tab(page, 'Admin team').click(); await pop.getByRole('button', { name: 'Continue without saving' }).click(); await pop.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Reset password' }).first().click()
  const field = pop.getByLabel('New password'); assert.ok((await field.inputValue()).length >= 8)
  await field.fill('short'); await field.press('Enter'); await pop.getByRole('alert').waitFor(); assert.ok(await pop.isVisible())
  if (process.env.STRICT_SHOT) await page.screenshot({ path: process.env.STRICT_SHOT + '/pop-pw.png' })
  await page.keyboard.press('Escape'); await pop.waitFor({ state: 'detached' }) // nothing changed
  await page.getByRole('button', { name: 'Reset password' }).first().click(); await field.fill('newpass123'); await field.press('Enter')
  await page.getByRole('dialog', { name: 'Password updated for Popup Member' }).getByText('newpass123').waitFor(); await pop.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('button', { name: 'Block', exact: true }).first().click(); await pop.getByLabel('Reason (optional)').waitFor(); await pop.getByRole('button', { name: 'Cancel' }).click(); await pop.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /log out/i }).first().click(); await pop.getByRole('button', { name: 'Log out' }).click()
  await page.getByRole('button', { name: /log ?in/i }).first().waitFor()
  assert.deepEqual(page.errors, []); await page.context().close()
})
