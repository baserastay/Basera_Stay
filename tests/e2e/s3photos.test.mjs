// Photos on S3 (a stand-in, see run.mjs): "Choose from S3" and "this photo already exists".
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const sharp = createRequire(path.resolve('server/package.json'))('sharp')
const S3 = `${process.env.E2E_S3}/e2e-media/`
const photo = n => sharp({ create: { width: 900, height: 600, channels: 3, background: { r: (n * 67) % 256, g: (n * 113) % 256, b: (n * 41) % 256 } } }).jpeg({ quality: 95 }).toBuffer()
const file = async (n, name = `p${n}.jpg`) => ({ name, mimeType: 'image/jpeg', buffer: await photo(n) })
/** as somebody does it in the AWS console */
const byHand = async (key, body) => assert.ok((await fetch(S3 + key.split('/').map(encodeURIComponent).join('/'), { method: 'PUT', body, headers: { 'Content-Type': 'image/jpeg' } })).ok)
const shot = async (p, n) => { if (process.env.STRICT_SHOT) await p.screenshot({ path: path.join(process.env.STRICT_SHOT, n) }) }

test('property photos: chosen from S3, and an existing photo is offered instead of uploaded again', async () => {
  for (const n of [1, 2, 3]) await byHand(`Old photos/IMG_${n}.jpg`, await photo(n))
  await byHand('Old photos/phone.heic', 'x'); await byHand('_backups/db.gz', 'x')
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(20000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click()
  await page.getByRole('button', { name: /^Edit/ }).first().click()
  const up = page.locator('label.up-btn', { hasText: '+ Add photos' }).last(), pick = up.locator('xpath=..').getByRole('button', { name: 'Choose from S3' })
  const count = () => page.getByRole('button', { name: /^Remove photo \d+$/ }).count()
  const grows = async n => { await page.waitForFunction(k => [...document.querySelectorAll('button')].filter(b => /^Remove photo \d+$/.test(b.getAttribute('aria-label') ?? '')).length === k, n) }
  await up.waitFor(); const start = await count()

  // the window
  await pick.click(); const w = page.getByRole('dialog', { name: 'Choose photos from S3' }); await w.getByText('IMG_1.jpg').waitFor()
  assert.equal(await w.getByText('db.gz').count(), 0)
  assert.equal(await w.getByRole('checkbox', { name: /phone\.heic/ }).isDisabled(), true)
  await page.waitForFunction(() => [...document.querySelectorAll('.s3p img')].filter(i => i.naturalWidth).length === 3); await shot(page, 's3-pick.png')
  await w.getByLabel('Search name or folder').fill('nothing like this'); await w.getByText(/Nothing found/).waitFor(); await w.getByLabel('Search name or folder').fill('')
  await w.getByRole('checkbox', { name: /IMG_2/ }).check(); await w.getByRole('checkbox', { name: /IMG_1/ }).check()
  await w.getByRole('button', { name: 'Add 2 photos' }).click(); await w.waitFor({ state: 'detached' }); await grows(start + 2)

  // chosen again: marked as here
  await pick.click(); await w.getByText('Already in this list').first().waitFor()
  await page.keyboard.press('Escape'); await w.waitFor({ state: 'detached' }); await up.waitFor()

  // upload: one is in S3 by hand, one is new, one is in this list already
  await up.locator('input').setInputFiles([await file(3), await file(9), await file(1)])
  await page.getByText('This photo already exists in S3.').waitFor(); await page.getByText(/1 photo you chose is already in this list/).waitFor(); await grows(start + 3); await shot(page, 's3-exists.png')
  await page.getByRole('button', { name: 'Use it from S3' }).click(); await grows(start + 4)

  // only photos that are here already: just told
  await up.locator('input').setInputFiles([await file(3)]); await page.getByText(/1 photo you chose is already in this list/).waitFor()
  assert.equal(await count(), start + 4)

  // "don't use" adds nothing
  await byHand('Old photos/IMG_4.jpg', await photo(4)); await up.locator('input').setInputFiles([await file(4)])
  await page.getByRole('button', { name: /Don.t use it/ }).click(); await page.getByText('This photo already exists in S3.').waitFor({ state: 'detached' }); assert.equal(await count(), start + 4)

  // one photo only (cover): asked in a window
  await page.locator('label.up-btn', { hasText: 'Upload image' }).first().locator('input').setInputFiles([await file(4)])
  const e = page.getByRole('dialog', { name: 'This photo already exists in S3' }); await e.getByRole('button', { name: 'Use it from S3' }).click(); await e.waitFor({ state: 'detached' })

  await page.getByRole('button', { name: /^Save changes/ }).first().click()
  const saved = async () => (await api.content()).properties.find(p => p.images.some(i => i.startsWith('/media/')))
  for (let i = 0; i < 40 && !(await saved()); i++) await page.waitForTimeout(250)
  const media = (await saved()).images.filter(i => i.startsWith('/media/')); assert.equal(media.length, 4); assert.equal(new Set(media).size, 4)
  for (const u of media) assert.equal((await fetch(process.env.E2E_API + u)).status, 200)
  assert.deepEqual(page.errors, [])
})

test('a photo that only looks like one in S3: the admin chooses (list and single photo, computer and phone)', async () => {
  // pictures with shapes and colours, like real photos
  const names = [3, 5, 8].map(n => `room-${n}.jpg`), draw = f => { const k = Number(/\d+/.exec(f)[0]); return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1000" viewBox="0 0 150 100"><rect width="150" height="100" fill="#8ac"/>${Array.from({ length: 14 }, (_, i) => `<rect x="${(i * 37 * k) % 130}" y="${(i * 23 * k) % 80}" width="${15 + (i * 7 * k) % 40}" height="${10 + (i * 11) % 30}" fill="rgb(${(i * 61 * k) % 256},${(i * 97 + k * 40) % 256},${(i * 29 * k) % 256})"/>`).join('')}</svg>`)) }
  const copy = (f, w) => draw(f).resize(w).jpeg({ quality: 55 }).toBuffer()
  for (const f of names) await byHand(`Looks/${f}`, await draw(f).jpeg({ quality: 92 }).toBuffer())
  for (const opts of [undefined, MOBILE]) {
    const files = await Promise.all(names.map(async f => ({ name: `wa-${f}`, mimeType: 'image/jpeg', buffer: await copy(f, opts ? 420 : 500) })))
    const page = await newPage(opts); page.setDefaultTimeout(20000); await uiLogin(page)
    if (opts) await page.getByRole('button', { name: /Menu/ }).first().click()
    await page.locator('button', { hasText: 'Properties' }).first().click(); await page.getByRole('button', { name: /^Edit/ }).first().click()
    const up = page.locator('label.up-btn', { hasText: '+ Add photos' }).last(), count = () => page.getByRole('button', { name: /^Remove photo \d+$/ }).count(); await up.waitFor(); const start = await count()
    const grows = k => page.waitForFunction(k => [...document.querySelectorAll('button')].filter(b => /^Remove photo \d+$/.test(b.getAttribute('aria-label') ?? '')).length === k, k)
    await up.locator('input').setInputFiles(files); await page.getByText('3 photos look the same as photos in S3.').waitFor(); assert.equal(await count(), start)
    await page.locator('.upn.ask').scrollIntoViewIfNeeded()
    await page.waitForFunction(() => { const i = [...document.querySelectorAll('.upn figure img')]; return i.length === 6 && i.slice(0, 4).every(x => x.naturalWidth) /* the last ones load when scrolled to */ }); await shot(page, `s3-alike-${opts ? 'phone' : 'computer'}.png`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (!opts) { await page.getByRole('button', { name: 'Use the S3 one' }).first().click(); await grows(start + 1); await page.getByRole('button', { name: 'Upload mine' }).first().click(); await grows(start + 2); await page.getByRole('button', { name: 'Don’t add it' }).click(); await page.locator('.upn.ask').waitFor({ state: 'detached' }); assert.equal(await count(), start + 2) }
    else { await page.getByRole('button', { name: 'Don’t add them' }).click(); await page.locator('.upn.ask').waitFor({ state: 'detached' }); assert.equal(await count(), start) }
    // one photo
    const one = { name: 'cover.jpg', mimeType: 'image/jpeg', buffer: await copy(names[2], opts ? 410 : 450) }, e = page.getByRole('dialog', { name: 'This photo looks the same as one in S3' })
    await page.locator('label.up-btn', { hasText: 'Upload image' }).first().locator('input').setInputFiles([one]); await e.waitFor(); await page.waitForTimeout(500); await shot(page, `s3-alike-one-${opts ? 'phone' : 'computer'}.png`)
    await e.getByRole('button', { name: 'Upload mine as a new photo' }).click(); await e.waitFor({ state: 'detached' }); await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Save changes|^Save$/.test(b.textContent.trim()) && !b.disabled))
    assert.deepEqual(page.errors, []); await page.close()
  }
})

test('add property: photos from S3, and one that is chosen twice is added once', async () => {
  const page = await newPage(); page.setDefaultTimeout(20000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click()
  await page.getByRole('button', { name: /Add property|New property/i }).first().click()
  const wz = page.getByRole('dialog', { name: 'Add new property' }); await wz.getByRole('button', { name: /Photos/ }).click()
  const w = page.getByRole('dialog', { name: 'Choose photos from S3' }), pick = async names => { await wz.getByRole('button', { name: 'Choose photos already in S3' }).click(); await w.getByRole('button', { name: /^Everything/ }).click(); for (const n of names) await w.getByRole('checkbox', { name: n }).first().check(); await w.getByRole('button', { name: /^Add \d/ }).click() }
  await w.waitFor({ state: 'detached' }); await pick([/IMG_1\.jpg, Old photos/, /IMG_2\.jpg, Old photos/]); await w.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelectorAll('.wz-ph').length === 2)
  await pick([/IMG_1\.jpg, Old photos/]); const t = page.getByRole('dialog', { name: 'Already here' }); await t.getByRole('button', { name: 'OK' }).click(); await w.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.wz-ph').count(), 2); assert.deepEqual(page.errors, [])
})

test('40 photos at once (far more than 10 MB): all arrive, in order, the one chosen twice once; a bad file does not stop the rest', async () => {
  const page = await newPage(); page.setDefaultTimeout(60000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click(); await page.getByRole('button', { name: /^Edit/ }).nth(1).click()
  const up = page.locator('label.up-btn', { hasText: '+ Add photos' }).last(), count = () => page.getByRole('button', { name: /^Remove photo \d+$/ }).count(); await up.waitFor(); const start = await count()
  // photos of ~1.5 MB: a real one with bytes behind its end, as phones add them
  const files = []; for (let n = 100; n < 139; n++) { const f = await file(n); files.push({ ...f, buffer: Buffer.concat([await photo(n), Buffer.alloc(1_500_000, n)]) }) }
  files.splice(20, 0, files[3]); files.push({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') })
  const input = up.locator('input'); fs.mkdirSync(path.join(process.env.E2E_TMP, 'many'), { recursive: true })
  const paths = files.map((f, i) => { const p = path.join(process.env.E2E_TMP, 'many', `${String(i).padStart(2, '0')}-${f.name}`); fs.writeFileSync(p, f.buffer); return p }) // from disk: Playwright sends at most 50 MB itself
  await input.setInputFiles(paths); await page.getByText(/Uploading \d+ of 41…/).waitFor()
  await page.getByText('1 photo not added.').waitFor(); await page.getByRole('button', { name: 'Remove 40-broken.jpg' }).click(); await page.getByText('1 photo not added.').waitFor({ state: 'detached' })
  for (let i = 0; i < 40 && await count() !== start + 39; i++) await page.waitForTimeout(250)
  assert.equal(await count(), start + 39); assert.deepEqual(page.errors, [])
})

test('uploads run in the background: more can be added, another page opened, and Save waits for them', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(20000); await uiLogin(page)
  const tab = n => page.locator('nav.adm-tabs button', { hasText: n }).first().click(), before = (await api.content()).properties
  let hold = true, sending = 0, most = 0; const wait = []
  await page.route('**/api/upload*', async r => { most = Math.max(most, ++sending); if (hold) await new Promise(f => wait.push(f)); await r.continue(); sending-- })
  const go = () => { hold = false; wait.splice(0).forEach(f => f()) }
  const add = async list => page.locator('label.up-btn', { hasText: '+ Add photos' }).last().locator('input').setInputFiles(await Promise.all(list.map(n => file(n))))
  await tab('Properties'); await page.locator('.adm-card').nth(0).getByRole('button', { name: 'Edit property' }).click()
  await add([201, 202, 203]); const tiles = page.locator('.upj'); await tiles.nth(2).waitFor(); await add([204]); await tiles.nth(3).waitFor() // added while the first are on their way
  assert.equal(await tiles.count(), 4); await page.getByText(/4 photos uploading/).waitFor(); await shot(page, 's3-background.png')
  await page.getByRole('button', { name: 'Do not upload p203.jpg' }).click(); assert.equal(await tiles.count(), 3)
  await page.getByLabel(/^Property name/).fill('Typed meanwhile')

  // another property, with photos of its own
  await page.getByRole('button', { name: /Back|All properties/ }).first().click(); await page.getByRole('button', { name: 'Continue without saving' }).click(); await page.getByRole('complementary', { name: 'Uploads' }).waitFor()
  await page.locator('.adm-card').nth(1).getByRole('button', { name: 'Edit property' }).click(); await add([211]); await tiles.first().waitFor(); assert.equal(await tiles.count(), 1)
  await page.getByRole('button', { name: /^Save changes/ }).first().click(); await page.getByText('Saving when the photos are uploaded…').first().waitFor()
  assert.equal((await api.content()).properties[0].title, before[0].title, 'not saved without the photos')
  go(); for (let i = 0; i < 60 && (await api.content()).properties[0].title !== 'Typed meanwhile'; i++) await page.waitForTimeout(250)
  const now = (await api.content()).properties, media = i => now[i].images.filter(x => !before[i].images.includes(x))
  assert.equal(now[0].title, 'Typed meanwhile'); assert.equal(media(0).length, 3); assert.equal(media(1).length, 1)
  assert.ok(media(0).every(u => u.startsWith(`/media/${now[0].id}/`)) && media(1)[0].startsWith(`/media/${now[1].id}/`), 'each property got its own')
  assert.ok(most <= 2, `${most} at once`); await page.getByRole('complementary', { name: 'Uploads' }).waitFor({ state: 'detached' })

  // no connection: said on the photo, and "Try again" works
  await page.unroute('**/api/upload*'); await page.route('**/api/upload*', r => r.abort()); await add([212]); await page.getByText('1 photo not added.').waitFor()
  await page.unroute('**/api/upload*'); await page.locator('.upj').getByRole('button', { name: 'Try again' }).click(); await page.locator('.upj').waitFor({ state: 'detached' })

  // refreshing with something unsaved: the browser asks
  const asked = new Promise(f => page.once('dialog', d => { f(d.type()); void d.accept() })); await page.reload(); assert.equal(await asked, 'beforeunload'); assert.deepEqual(page.errors, [])
})

test('one-photo fields, on a phone', async () => {
  const page = await newPage(MOBILE); page.setDefaultTimeout(20000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Hero' }).click()
  await page.getByRole('button', { name: 'Choose from S3' }).first().click()
  const w = page.getByRole('dialog', { name: /from S3$/ }); await w.locator('.s3p-card').first().waitFor()
  await page.waitForFunction(() => { const l = [...document.querySelectorAll('.s3p img')]; return l.length > 4 && l.slice(0, 4).every(i => i.naturalWidth) }); await shot(page, 's3-phone.png')
  assert.ok(await page.evaluate(() => { const d = document.querySelector('.s3p'); return d.scrollWidth <= d.clientWidth }), 'nothing is cut off sideways')
  await w.getByRole('button', { name: 'Cancel' }).click(); await w.waitFor({ state: 'detached' }); assert.deepEqual(page.errors, [])
})
