// Draft Properties: "Add New Property" left halfway (refresh, closed browser, ✕, no connection) goes on exactly where it stopped.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { newPage, uiLogin, adminApi, closeBrowser, MOBILE } from './helpers.mjs'

after(closeBrowser)
const PNG = 'public/icon-512.png', U = '/api/v1/admin/property-drafts'
const tab = (p, t) => p.locator('nav.adm-tabs button', { hasText: t }).first().click()
const wiz = p => p.getByRole('dialog', { name: 'Add new property' })
const ready = p => p.getByRole('button', { name: /log ?out/i }).first().waitFor({ timeout: 30_000 })
const add = async p => { await tab(p, 'Properties'); await p.getByRole('button', { name: '+ Add New Property' }).first().click(); await wiz(p).waitFor(); return wiz(p) }
const resume = async (p, name) => { await tab(p, 'Draft'); await p.getByRole('button', { name: `Continue ${name}` }).click(); await wiz(p).waitFor(); return wiz(p) }
const open = async opts => { const p = await newPage(opts); p.setDefaultTimeout(10_000); p.asked = 0; p.on('dialog', d => { p.asked++; void d.accept() }); await uiLogin(p); return p }
const drafts = async api => (await api.get(U)).body.data
const clean = async () => { const api = await adminApi(); for (const d of await drafts(api)) await api.del(`${U}/${d.id}`); return api }
const until = async (what, fn) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 150)) } assert.fail(what) }
const shot = (p, name) => process.env.DRAFT_SHOT && p.screenshot({ path: `${process.env.DRAFT_SHOT}/${name}.png` })

test('refresh in the middle, then again in a new browser: everything is there', async () => {
  const api = await clean(), page = await open()
  let w = await add(page); await w.getByLabel(/^Property name/).fill('Draft Test Farm'); await w.getByLabel(/^Location shown/).fill('Sohna'); await w.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e'); await w.locator('#wz-bedrooms').fill('4')
  await w.locator('.wz-steps button', { hasText: 'Photos' }).click(); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.wz-ph').first().waitFor(); await w.locator('.wz-phw textarea').fill('Pool at night')
  await w.locator('.wz-steps button', { hasText: 'Details' }).click(); await w.locator('.chip', { hasText: 'Gazebo' }).click(); await w.getByLabel('Add your own amenity').fill('Half typed am'); await w.locator('textarea').first().fill('A farm that was not finished yet, only a test')
  await page.reload() // at once: nothing had time to be sent
  await ready(page); assert.equal(page.asked, 0, 'the browser does not ask'); assert.equal(await wiz(page).count(), 0)
  await tab(page, 'Draft'); await page.getByText('Stopped at step 3 of 6').waitFor(); await shot(page, 'list')
  w = await resume(page, 'Draft Test Farm'); assert.match(await w.locator('.wz-head').innerText(), /Step 3 of 6/); await w.getByText('Draft saved ✓').waitFor(); await shot(page, 'wizard')
  await page.context().close()

  const two = await open(); w = await resume(two, 'Draft Test Farm') // another browser: from the server
  assert.equal(await w.locator('textarea').first().inputValue(), 'A farm that was not finished yet, only a test'); assert.equal(await w.getByLabel('Add your own amenity').inputValue(), 'Half typed am'); assert.equal(await w.locator('.chip.on').count(), 1)
  await w.locator('.wz-steps button', { hasText: 'Photos' }).click(); assert.equal(await w.locator('.wz-ph').count(), 1); assert.equal(await w.locator('.wz-phw textarea').inputValue(), 'Pool at night')
  await w.locator('.wz-steps button', { hasText: 'Basics' }).click(); assert.equal(await w.getByLabel(/^Property name/).inputValue(), 'Draft Test Farm'); assert.equal(await w.locator('#wz-bedrooms').inputValue(), '4')
  await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' }); await until('sent', async () => (await drafts(api))[0].data.step === 0)
  assert.equal(await two.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('fs_draft_')).length), 0); assert.deepEqual(two.errors, [])
})

test('✕ keeps a draft, an untouched form leaves none, several drafts side by side, delete', async () => {
  const api = await clean(), page = await open()
  let w = await add(page); await w.locator('.wz-steps button', { hasText: 'Rules' }).click(); await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' }); await page.waitForTimeout(500); assert.deepEqual(await drafts(api), [], 'only looked around')
  const draftTab = page.locator('.adm-tabs-in button', { hasText: 'Draft' }); assert.equal(await draftTab.count(), 0, 'no draft: no tab')
  for (const n of ['First Draft', 'Second Draft']) { w = await add(page); await w.getByLabel(/^Property name/).fill(n); await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' }) }
  await until('both saved', async () => (await drafts(api)).length === 2); assert.equal(new Set((await drafts(api)).map(d => d.id)).size, 2)
  await tab(page, 'Draft Properties (2)')
  assert.match((await page.locator('.adm-tabs-in button').allInnerTexts()).slice(-2).join('|'), /Draft.*\|.*Recovery/s, 'next to Recovery')
  w = await resume(page, 'First Draft'); await w.getByRole('radio', { name: /Hotel/ }).last().click(); await w.getByLabel('Room category 2 name').fill('Garden Room'); await page.keyboard.press('Escape'); await w.waitFor({ state: 'detached' })
  w = await resume(page, 'First Draft'); assert.equal(await w.getByLabel('Room category 2 name').inputValue(), 'Garden Room'); await w.getByRole('button', { name: 'Save draft & close' }).click(); await w.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Delete draft Second Draft' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Delete draft' }).click(); await page.getByRole('button', { name: 'Continue Second Draft' }).waitFor({ state: 'detached' })
  assert.deepEqual((await drafts(api)).map(d => d.data.d.title), ['First Draft']); assert.equal((await api.content()).properties.some(p => /Draft/.test(p.title)), false, 'not on the website')

  // created from the draft. While the save fails the draft stays; it goes when the property is saved
  const step = t => w.locator('.wz-steps button', { hasText: t }).click(), id = (await drafts(api))[0].id
  w = await resume(page, 'First Draft'); await w.getByLabel(/^Location shown/).fill('Noida'); await w.getByLabel(/^Google Maps link/).fill('https://maps.app.goo.gl/e2e');
  await step('Photos'); for (const n of ['Standard', 'Garden Room', 'Super Deluxe']) { await w.getByRole('tab', { name: new RegExp(`^${n}`) }).click(); await w.locator('input[type=file]').first().setInputFiles(PNG); await w.locator('.wz-ph').first().waitFor() }
  await step('Details'); await w.locator('textarea').first().fill('A quiet hotel close to the metro, for a test only.'); await step('Review')
  await page.route('**/api/content', r => (r.request().method() === 'PUT' ? r.abort() : r.continue())); await w.getByRole('button', { name: /^Create/ }).click(); await w.waitFor({ state: 'detached' }); await page.getByText(/^Save failed/).first().waitFor()
  assert.equal((await drafts(api))[0].data.d.location, 'Noida', 'not saved: the draft is still there'); await page.unroute('**/api/content'); await page.locator('.hb-save').click()
  await until('the draft goes', async () => !(await drafts(api)).length); const p = (await api.content()).properties.find(x => x.title === 'First Draft'); assert.equal(p.id, id); assert.deepEqual(p.roomTypes.map(r => r.name), ['Standard', 'Garden Room', 'Super Deluxe'])
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('fs_draft_')).length), 0); assert.deepEqual(page.errors, [])
})

test('the last draft is deleted: the tab goes and Properties opens', async () => {
  const api = await clean(), page = await open(), w = await add(page); await w.getByLabel(/^Property name/).fill('Only Draft'); await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' })
  await tab(page, 'Draft'); await page.getByRole('button', { name: 'Delete draft Only Draft' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Delete draft' }).click()
  await page.locator('.adm-tabs-in button[aria-current=page]', { hasText: 'Properties & Availability' }).waitFor(); assert.equal(await page.locator('.adm-tabs-in button', { hasText: 'Draft' }).count(), 0)
  assert.deepEqual(await drafts(api), []); assert.deepEqual(page.errors, [])
})

test('no connection: kept in this browser, sent later; two windows never overwrite each other unseen', async () => {
  const api = await clean(), page = await open(), url = '**/api/v1/admin/property-drafts/*'
  let w = await add(page); await page.route(url, r => r.abort()); await w.getByLabel(/^Property name/).fill('Offline Draft'); await w.getByText('Draft kept in this browser').waitFor(); await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' })
  assert.deepEqual(await drafts(api), []); await tab(page, 'Draft'); await page.getByText('in this browser only').waitFor(); await page.unroute(url)
  w = await resume(page, 'Offline Draft'); await w.getByText('Draft saved ✓').waitFor(); assert.equal((await drafts(api))[0].data.d.title, 'Offline Draft')

  const other = await open(), w2 = await resume(other, 'Offline Draft'); await w2.getByLabel(/^Location shown/).fill('Other window'); await until('saved', async () => (await drafts(api))[0].data.d.location === 'Other window')
  await w.getByLabel(/^Location shown/).fill('This window'); await w.getByText('changed in another window').waitFor(); assert.equal((await drafts(api))[0].data.d.location, 'Other window')
  await w.getByRole('button', { name: 'Save mine instead' }).click(); await w.getByText('Draft saved ✓').waitFor(); assert.equal((await drafts(api))[0].data.d.location, 'This window')
  await api.del(`${U}/${(await drafts(api))[0].id}`); assert.deepEqual(page.errors, []); assert.deepEqual(other.errors, [])
})

test('on a phone; a Viewer leaves nothing behind', async () => {
  const api = await clean(), page = await open(MOBILE), w = await add(page); await w.getByLabel(/^Property name/).fill('Phone Draft'); await w.getByRole('button', { name: 'Close', exact: true }).click(); await w.waitFor({ state: 'detached' })
  await tab(page, 'Draft'); await page.getByRole('button', { name: 'Continue Phone Draft' }).waitFor(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits'); await shot(page, 'phone')
  await api.post('/api/v1/admin/users', { name: 'Vi', username: 'vi.drafts', password: 'ViewerE2e123', role: 'viewer' })
  const v = await newPage(), sent = []; v.setDefaultTimeout(10_000); await v.goto(page.url()); await v.locator('#adm-user').fill('vi.drafts'); await v.locator('#adm-pw').fill('ViewerE2e123'); await v.locator('form button[type="submit"]').click(); await v.locator('.adm-viewer').waitFor()
  v.on('request', r => { if (r.method() !== 'GET') sent.push(r.url()) }); const x = await resume(v, 'Phone Draft'); await x.getByLabel(/^Property name/).fill('Changed by a viewer'); await v.waitForTimeout(2000)
  await x.getByRole('button', { name: 'Close', exact: true }).click(); await v.locator('dialog.ask').getByRole('button', { name: 'Discard' }).click(); await x.waitFor({ state: 'detached' }); assert.deepEqual(sent, []); assert.equal((await drafts(api))[0].data.d.title, 'Phone Draft'); assert.deepEqual(v.errors, [])
})
