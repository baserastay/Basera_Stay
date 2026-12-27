// Admin → website: what the admin saves must show on the public pages (fresh visitor, after reload) and be reversible.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, newPage, uiLogin, adminApi, closeBrowser, publicContent, uniq, isoDay } from './helpers.mjs'

after(closeBrowser)

const text = async path => { const page = await newPage(); await page.goto(BASE + path); await page.waitForTimeout(300); const t = await page.evaluate(() => document.body.innerText); const html = await page.content(); await page.context().close(); return { t, html } }

test('contact settings: the admin phone number and form texts are used on every page; old fixed numbers are gone', async () => {
  const admin = await adminApi()
  const before = (await admin.content()).contact
  await admin.saveContent(c => { c.contact = { ...c.contact, formTitle: 'E2E Form Title', buttonText: 'E2E Send', successTitle: 'E2E Thanks', phones: [{ number: '+91 91234 56789', whatsapp: '919123456789' }] } })
  for (const p of ['/', '/Gallery', '/contact', '/property/1']) {
    const { html } = await text(p)
    assert.ok(html.includes('919123456789'), `${p} links to the admin number`)
    for (const old of ['9211255393', '7903962473']) assert.equal(html.includes(old), false, `${p} still contains ${old}`)
  }
  for (const p of ['/contact', '/property/1']) {
    const { t } = await text(p)
    assert.match(t, /E2E Form Title/i, `${p} form title`); assert.match(t, /E2E Send/i, `${p} button text`)
  }
  await admin.saveContent(c => { c.contact = before })
  assert.ok((await text('/')).html.includes('919000000001'), 'reversed')
})

test('property edits: title, price, hide, booked dates and order show on the site and reverse', async () => {
  const admin = await adminApi()
  const title = uniq('Renamed Stay')
  await admin.saveContent(c => { const p = c.properties.find(p => p.id === '2'); p.title = title; p.cardTitle = title; p.bookedDates = [isoDay(5), isoDay(6)] })
  assert.match((await text('/')).t.toLowerCase(), new RegExp(title.toLowerCase()))
  assert.match((await text('/Gallery')).t.toLowerCase(), new RegExp(title.toLowerCase()))
  assert.match((await text('/property/2')).t.toLowerCase(), new RegExp(title.toLowerCase()))
  assert.deepEqual((await publicContent()).properties.find(p => p.id === '2').bookedDates, [isoDay(5), isoDay(6)].sort())

  await admin.saveContent(c => { c.properties.find(p => p.id === '2').hidden = true })
  assert.equal((await text('/Gallery')).t.toLowerCase().includes(title.toLowerCase()), false, 'hidden property is not listed')
  assert.equal((await fetch(`${BASE}/property/2`)).status, 404)
  await admin.saveContent(c => { c.properties.find(p => p.id === '2').hidden = false; c.properties.reverse() })
  assert.deepEqual((await publicContent()).properties.map(p => p.id), ['3', '2', '1'], 'new order is public')
  await admin.saveContent(c => { c.properties.reverse(); const p = c.properties.find(p => p.id === '2'); p.title = p.cardTitle = 'E2E Garden Farmhouse Noida'; p.bookedDates = [] })
  assert.deepEqual((await publicContent()).properties.map(p => p.id), ['1', '2', '3'])
})

test('delete → Recovery → restore through the admin UI; the public site follows each step; ids are never reused', async () => {
  const page = await newPage()
  page.on('dialog', d => d.accept())
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click()
  await page.getByRole('button', { name: /delete/i }).nth(2).click() // third card = id 3
  const confirm = page.getByRole('dialog')
  if (await confirm.count()) await confirm.getByRole('button', { name: /delete|recovery|yes/i }).first().click()
  await page.locator('button.hb-save').click()
  await page.getByText('Saved ✓').waitFor()
  const admin = await adminApi()
  let c = await admin.content()
  assert.deepEqual(c.properties.map(p => p.id), ['1', '2']); assert.deepEqual(c.trash.map(p => p.id), ['3'])
  assert.equal((await fetch(`${BASE}/property/3`)).status, 404)
  assert.equal((await publicContent()).properties.length, 2)

  await page.locator('nav.adm-tabs button', { hasText: 'Recovery' }).first().click()
  await page.getByRole('button', { name: /restore/i }).first().click()
  await page.locator('button.hb-save').click()
  await page.getByText('Saved ✓').waitFor()
  c = await admin.content()
  assert.deepEqual(c.properties.map(p => p.id).sort(), ['1', '2', '3']); assert.equal(c.trash.length, 0)
  assert.equal((await fetch(`${BASE}/property/3`)).status, 200)
  await page.context().close()

  // a new property made after the highest id was permanently deleted must not get that id again
  const made = (await admin.post('/api/v1/admin/properties', { title: 'Temp' })).body.data
  await admin.del(`/api/v1/admin/properties/${made.id}`); await admin.del(`/api/v1/admin/properties/${made.id}/permanent`)
  const again = (await admin.post('/api/v1/admin/properties', { title: 'Temp 2' })).body.data
  assert.notEqual(again.id, made.id)
  assert.ok(Number((await admin.content()).nextPropertyId) > Number(again.id))
  await admin.del(`/api/v1/admin/properties/${again.id}`); await admin.del(`/api/v1/admin/properties/${again.id}/permanent`)
  await admin.saveContent(c => { c.properties.sort((a, b) => a.id - b.id) })
})

test('hero slides and reviews: changes show on the home page; an empty site still renders', async () => {
  const admin = await adminApi()
  const full = await admin.content()
  const reviewer = uniq('Reviewer')
  await admin.saveContent(c => { c.reviews.items[0].reviewer = reviewer; c.hero.buttonText = 'E2E Explore' })
  const home = await text('/')
  assert.match(home.t, new RegExp(reviewer, 'i')); assert.match(home.t, /E2E Explore/i)

  await admin.saveContent(c => { c.hero.slides = []; c.reviews.items = []; for (const p of c.properties) p.hidden = true })
  const page = await newPage()
  for (const p of ['/', '/Gallery', '/contact']) { await page.goto(BASE + p); await page.waitForTimeout(300) }
  await page.goto(`${BASE}/Gallery`)
  await page.getByText(/no stays are listed right now/i).first().waitFor()
  assert.deepEqual(page.errors, [])
  await page.context().close()
  await admin.saveContent(c => { c.hero = full.hero; c.reviews = full.reviews; for (const p of c.properties) p.hidden = false })
})

test('"Delete" then "Delete permanently" before saving really removes the property (it does not come back after a refresh)', async () => {
  const admin = await adminApi()
  const made = (await admin.post('/api/v1/admin/properties', { title: 'E2E Throwaway Stay', images: ['/Images/Basera_logo.png'] })).body.data
  const page = await newPage()
  page.on('dialog', d => d.accept())
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click()
  await page.locator('h3.pc-title', { hasText: 'E2E Throwaway Stay' }).first().click() // open the throwaway property
  await page.locator('button.ab-del').first().click()
  let dlg = page.getByRole('dialog')
  if (await dlg.count()) await dlg.getByRole('button', { name: /delete|recovery|yes/i }).first().click()
  await page.locator('nav.adm-tabs button', { hasText: 'Recovery' }).first().click(); await page.getByRole('button', { name: 'Continue without saving' }).click() // the delete is not saved yet: asked first
  await page.getByRole('button', { name: /delete permanently|delete forever/i }).first().click()
  dlg = page.getByRole('dialog')
  if (await dlg.count()) await dlg.getByRole('button', { name: /forever|permanent|delete/i }).first().click()
  // both are on the website once saved
  await page.waitForTimeout(800)
  if (await page.locator('button.hb-save').isEnabled()) { await page.locator('button.hb-save').click(); await page.getByText('Saved ✓').waitFor() }
  const c = await admin.content()
  assert.equal([...c.properties, ...c.trash].some(p => p.id === made.id), false, 'gone from the site and from Recovery')
  assert.deepEqual(c.properties.map(p => p.id), ['1', '2', '3'], 'the other properties are untouched')
  // and the panel can keep saving normally afterwards
  await page.locator('nav.adm-tabs button', { hasText: 'Hero' }).first().click()
  const t = await page.getByLabel('Hero title').inputValue()
  await page.getByLabel('Hero title').fill(t + '!')
  await page.locator('button.hb-save').click(); await page.getByText('Saved ✓').waitFor()
  await page.getByLabel('Hero title').fill(t)
  await page.locator('button.hb-save').click(); await page.getByText('Saved ✓').waitFor()
  await page.context().close()
})
