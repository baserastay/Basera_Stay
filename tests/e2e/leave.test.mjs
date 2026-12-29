// Going to another section with something unsaved: save and continue, continue without saving, or stay.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
for (const [name, opts] of [['computer', undefined], ['phone', MOBILE]]) test(`unsaved changes are asked about before another section opens (${name})`, async () => {
  const api = await adminApi(), page = await newPage(opts); page.setDefaultTimeout(15000); await uiLogin(page)
  const tab = n => page.locator('nav.adm-tabs button:visible', { hasText: n }).first(), hero = page.getByLabel('Hero title'), q = page.getByRole('dialog', { name: 'Save your changes first?' }), answer = async n => { await q.getByRole('button', { name: n }).click(); await q.waitFor({ state: 'detached' }) }
  const go = async n => { if (opts) await page.evaluate(n => [...document.querySelectorAll('nav.adm-tabs button.tab')].find(b => b.textContent.includes(n)).click(), n); else await tab(n).click() }
  const title = async () => (await api.content()).hero.title

  await go('Hero'); await hero.waitFor(); await go('Contact'); await hero.waitFor({ state: 'detached' }); assert.equal(await q.count(), 0, 'nothing changed: nothing asked')
  await go('Hero'); const was = await hero.inputValue(); await hero.fill(`Stay ${name}`); await go('Contact'); await q.waitFor(); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, `leave-${name}.png`) })
  await answer('Stay here'); assert.equal(await hero.inputValue(), `Stay ${name}`)
  await go('Contact'); await answer('Continue without saving'); await hero.waitFor({ state: 'detached' }); assert.equal(await title(), was, 'not on the website')
  await go('Hero'); await answer('Continue without saving'); assert.equal(await hero.inputValue(), `Stay ${name}`, 'kept in this window')
  await go('Contact'); await answer('Save and continue'); await hero.waitFor({ state: 'detached' }); assert.equal(await title(), `Stay ${name}`)
  await go('Hero'); await hero.waitFor(); assert.equal(await q.count(), 0, 'saved: nothing asked')

  // undo all: back to the last save, the section opens, nothing is asked any more
  await hero.fill('Typed by mistake'); await go('Contact'); await answer('Undo all changes'); await hero.waitFor({ state: 'detached' }); await page.getByText('All changes undone').first().waitFor()
  await go('Hero'); await hero.waitFor(); assert.equal(await q.count(), 0, 'undone: nothing asked'); assert.equal(await hero.inputValue(), `Stay ${name}`); assert.equal(await title(), `Stay ${name}`)

  // a save that fails: stay where the mistake is
  await page.route('**/api/content', r => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The server is busy"}' }) : r.continue()))
  await hero.fill('Not saved'); await go('Contact'); await answer('Save and continue'); await page.locator(':visible', { hasText: 'The server is busy' }).last().waitFor(); assert.equal(await hero.inputValue(), 'Not saved'); await page.unroute('**/api/content')
  await page.getByRole('button', { name: /^Save changes|^Save$/ }).first().click(); for (let i = 0; i < 40 && await title() !== 'Not saved'; i++) await page.waitForTimeout(250); assert.equal(await title(), 'Not saved')

  // the open property → all properties
  await go('Properties'); await page.locator('.adm-card').first().getByRole('button', { name: 'Edit property' }).click()
  await page.getByLabel(/^Property name/).fill(`New name ${name}`); await page.getByRole('button', { name: 'All properties' }).click(); await answer('Undo all changes'); await page.locator('.adm-card').first().waitFor(); assert.notEqual((await api.content()).properties[0].title, `New name ${name}`)
  await page.locator('.adm-card').first().getByRole('button', { name: 'Edit property' }).click(); assert.notEqual(await page.getByLabel(/^Property name/).inputValue(), `New name ${name}`); await page.getByLabel(/^Property name/).fill(`New name ${name}`); await page.getByRole('button', { name: 'All properties' }).click(); await answer('Save and continue')
  await page.locator('.adm-card').first().waitFor(); assert.equal((await api.content()).properties[0].title, `New name ${name}`); assert.deepEqual(page.errors, [])
})
