// Admin panel: login, tabs, saving, failure handling — in a real browser.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, ADMIN, newPage, uiLogin, adminApi, closeBrowser, publicContent, uniq, MOBILE } from './helpers.mjs'

after(closeBrowser)

const tab = (page, name) => page.locator('nav.adm-tabs button', { hasText: name }).first()
const saveBtn = page => page.locator('button.hb-save')

test('login: wrong password is refused, right one opens the panel, refresh keeps the session, logout ends it', async () => {
  const page = await newPage()
  await page.goto(`${BASE}/admin`)
  await page.locator('#adm-user').fill(ADMIN.username)
  await page.locator('input[type="password"]').fill('definitely-wrong-1')
  await page.locator('form button[type="submit"]').click()
  await page.getByText(/wrong .*password/i).waitFor()
  assert.equal(await page.getByRole('button', { name: /log ?out/i }).count(), 0)

  await uiLogin(page)
  await page.reload()
  await page.getByRole('button', { name: /log ?out/i }).first().waitFor()
  await page.getByRole('button', { name: /log ?out/i }).first().click()
  await page.locator('input[type="password"]').waitFor()
  const r = await page.evaluate(() => fetch('/api/admin/login').then(r => r.json()))
  assert.equal(r.loggedIn, false)
  assert.deepEqual(page.errors, [])
  await page.context().close()
})

test('every admin tab is visible on a laptop screen and opens without errors', async () => {
  for (const width of [1024, 1366, 1920]) {
    const page = await newPage({ viewport: { width, height: 800 } })
    await uiLogin(page)
    const names = ['Overview', 'Properties', 'Hero', 'What Our Guests Say', 'Trusted By', 'Send Us a Message', 'Enquiries', 'Admin team', 'Recovery']
    for (const n of names) {
      const box = await tab(page, n).boundingBox()
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, `tab "${n}" is fully on screen at ${width}px`)
    }
    if (width === 1366) for (const n of names) { await tab(page, n).click(); await page.waitForTimeout(250) }
    assert.deepEqual(page.errors, [], `no page errors at ${width}px`)
    await page.context().close()
  }
})

test('editing the hero title and saving shows on the public home page, survives reload, and can be reversed', async () => {
  const before = (await publicContent()).hero.title
  const title = uniq('Hero title')
  const page = await newPage()
  await uiLogin(page)
  await tab(page, 'Hero').click()
  await page.getByLabel('Hero title').fill(title)
  await saveBtn(page).click()
  await page.getByText('Saved ✓').waitFor()
  assert.equal((await publicContent()).hero.title, title, 'stored')

  const visitor = await newPage()
  await visitor.goto(BASE)
  await visitor.getByText(title).first().waitFor()
  await visitor.context().close()

  await page.reload() // persistence in the panel itself
  await tab(page, 'Hero').click()
  assert.equal(await page.getByLabel('Hero title').inputValue(), title)
  await page.getByLabel('Hero title').fill(before)
  await saveBtn(page).click()
  await page.getByText('Saved ✓').waitFor()
  assert.equal((await publicContent()).hero.title, before, 'reversed')
  await page.context().close()
})

test('text typed while a slow save is in flight stays "unsaved" and is sent by the next save (no silent loss)', async () => {
  const before = (await publicContent()).hero.title
  const page = await newPage()
  await uiLogin(page)
  await tab(page, 'Hero').click()
  let puts = 0
  await page.route('**/api/content', async route => {
    if (route.request().method() !== 'PUT') return route.continue()
    if (++puts === 1) await new Promise(r => setTimeout(r, 2500))
    return route.continue()
  })
  const input = page.getByLabel('Hero title')
  await input.fill(before + ' AAA')
  await saveBtn(page).click()
  await page.getByText('Saving…').first().waitFor()
  assert.equal(await saveBtn(page).isDisabled(), true, 'Save is disabled while saving')
  await input.fill(before + ' AAA BBB')
  await page.waitForFunction(() => !document.querySelector('button.hb-save')?.disabled, null, { timeout: 15_000 })
  assert.equal((await publicContent()).hero.title, before + ' AAA', 'first save stored the first text')
  assert.equal(await saveBtn(page).isEnabled(), true, 'the newer edit is still unsaved')
  await saveBtn(page).click()
  await page.getByText('Saved ✓').waitFor()
  assert.equal((await publicContent()).hero.title, before + ' AAA BBB')
  await input.fill(before)
  await saveBtn(page).click()
  await page.getByText('Saved ✓').waitFor()
  await page.context().close()
})

test('a failed save says so in red, keeps the edit, and Save stays reachable on a phone', async () => {
  const page = await newPage(MOBILE)
  await uiLogin(page)
  await tab(page, 'Hero').click()
  await page.route('**/api/content', route => (route.request().method() === 'PUT' ? route.abort() : route.continue()))
  const input = page.getByLabel('Hero title')
  const value = (await input.inputValue()) + ' x'
  await input.fill(value)
  await saveBtn(page).click()
  await page.locator('.adm-errbar', { hasText: /save failed/i }).waitFor()
  const box = await saveBtn(page).boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390, 'Save button is on screen')
  assert.equal(await saveBtn(page).isEnabled(), true)
  assert.equal(await input.inputValue(), value, 'edit kept')
  await page.context().close()
})

test('when the content cannot be loaded the panel shows an error with Retry instead of a blank page', async () => {
  const page = await newPage()
  let fail = true
  await page.route('**/api/content', route => (route.request().method() === 'GET' && fail ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"error":"down"}' }) : route.continue()))
  await page.goto(`${BASE}/admin`)
  await page.locator('#adm-user').fill(ADMIN.username)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.locator('form button[type="submit"]').click()
  await page.getByText(/couldn't load the website content/i).waitFor()
  fail = false
  await page.getByRole('button', { name: /retry|try again/i }).first().click()
  await page.locator('nav.adm-tabs').waitFor()
  assert.deepEqual(page.errors, [])
  await page.context().close()
})

test('an expired session while editing asks to log in again and keeps the unsaved edit', async () => {
  const page = await newPage()
  await uiLogin(page)
  await tab(page, 'Hero').click()
  const input = page.getByLabel('Hero title')
  const before = await input.inputValue()
  await input.fill(before + ' kept')
  await (await adminApi()).del('/api/admin/login') // logs this admin out everywhere
  await saveBtn(page).click()
  await page.locator('input[type="password"]').waitFor()
  await page.locator('#adm-user').fill(ADMIN.username)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.locator('form button[type="submit"]').click()
  await tab(page, 'Hero').waitFor()
  await tab(page, 'Hero').click()
  assert.equal(await page.getByLabel('Hero title').inputValue(), before + ' kept')
  await page.context().close()
})

test('two admin tabs: the second (stale) save is refused instead of overwriting the first', async () => {
  const a = await newPage(), b = await newPage()
  await uiLogin(a); await uiLogin(b)
  const before = (await publicContent()).hero.title
  await tab(a, 'Hero').click(); await tab(b, 'Hero').click()
  await a.getByLabel('Hero title').fill(before + ' from A')
  await saveBtn(a).click(); await a.getByText('Saved ✓').waitFor()
  await b.getByLabel('Hero title').fill(before + ' from B')
  await saveBtn(b).click()
  await b.getByText(/not saved/i).first().waitFor()
  const told = b.getByRole('dialog'); assert.match(await told.innerText(), /another tab|another admin|changed/i)
  await told.getByRole('button', { name: 'OK' }).click()
  assert.equal((await publicContent()).hero.title, before + ' from A')
  await (await adminApi()).saveContent(c => { c.hero.title = before })
  await a.context().close(); await b.context().close()
})
