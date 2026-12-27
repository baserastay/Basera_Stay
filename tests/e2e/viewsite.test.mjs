// "View site" and a property's "View" always open another tab; the admin stays where it was, unsaved edits included.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, closeBrowser, BASE, MOBILE } from './helpers.mjs'

after(closeBrowser)
for (const [name, opts] of [['laptop', undefined], ['phone', MOBILE]]) test(`View site opens another tab every time (${name})`, async () => {
  const page = await newPage(opts); await uiLogin(page)
  const ctx = page.context(), start = ctx.pages().length
  const opens = async (link, url) => { const [t] = await Promise.all([ctx.waitForEvent('page', { timeout: 8000 }), link.click()]); await t.waitForLoadState(); assert.match(t.url(), url); assert.equal(page.url(), BASE + '/admin') }
  const view = page.getByRole('link', { name: 'View site' })
  await opens(view, new RegExp(`^${BASE}/$`)); await opens(view, new RegExp(`^${BASE}/$`)) // a second click: one more tab, not the same one
  await page.locator('nav.adm-tabs button', { hasText: 'Hero' }).first().click(); await page.getByLabel('Hero title').fill('Not saved')
  await opens(view, new RegExp(`^${BASE}/$`)); assert.equal(await page.getByLabel('Hero title').inputValue(), 'Not saved')
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click(); await page.getByRole('button', { name: 'Continue without saving' }).click()
  await opens(page.getByRole('link', { name: 'View', exact: true }).first(), /\/(property|farmhouse)\//)
  assert.equal(ctx.pages().length, start + 4)
})
