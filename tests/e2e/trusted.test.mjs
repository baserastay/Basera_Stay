// Home page "Trusted by": property photos until a guest video is uploaded in the admin, then the video.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, BASE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const sec = p => p.locator('#trusted-by')

test('trusted by: photos without videos, uploaded video afterwards, photos again if it is removed', async () => {
  const api = await adminApi(); await api.saveContent(c => { c.trustedBy = { title: 'Trusted by 130k+ People', reels: [] } })
  const shot = async (p, n) => { if (process.env.STRICT_SHOT) await sec(p).screenshot({ path: path.join(process.env.STRICT_SHOT, n) }) }
  for (const [opts, n, name] of [[undefined, 3, 'trusted.png'], [MOBILE, 1, 'trusted-m.png']]) {
    const p = await newPage(opts); await p.goto(BASE); await sec(p).scrollIntoViewIfNeeded(); await p.getByRole('heading', { name: 'Trusted by 130k+ People' }).waitFor()
    await p.waitForFunction(k => [...document.querySelectorAll('#trusted-by img')].filter(i => i.offsetParent && i.naturalWidth).length === k, n); await shot(p, name); assert.equal(await sec(p).locator('video').count(), 0)
  }
  const page = await newPage(); page.setDefaultTimeout(15000); await uiLogin(page); await page.locator('nav.adm-tabs button', { hasText: 'Trusted' }).click(); await page.getByText(/^Nothing added yet/).waitFor()
  const bytes = await page.evaluate(async () => { // a real one-second video
    const c = document.createElement('canvas'); c.width = 90; c.height = 126; const x = c.getContext('2d'), r = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' }), parts = []
    r.ondataavailable = e => parts.push(e.data); const end = new Promise(o => { r.onstop = o }); r.start(); for (let i = 0; i < 20; i++) { x.fillStyle = `hsl(${i * 18} 60% 50%)`; x.fillRect(0, 0, 90, 126); await new Promise(o => setTimeout(o, 50)) } r.stop(); await end
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())]
  })
  await page.locator('label.up-btn', { hasText: 'Add videos' }).locator('input').setInputFiles({ name: 'guest.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) })
  await page.getByText('Video 1', { exact: true }).waitFor()
  await page.locator('label.up-btn', { hasText: 'Add photos' }).locator('input').setInputFiles('public/icon-512.png'); await page.getByText('Photo 2', { exact: true }).waitFor(); await page.getByRole('button', { name: /^Save changes/ }).click()
  for (let i = 0; i < 40 && !(await api.content()).trustedBy.reels.length; i++) await page.waitForTimeout(250)
  assert.equal((await api.content()).trustedBy.reels.length, 2)
  const p = await newPage(); await p.goto(BASE); await sec(p).scrollIntoViewIfNeeded(); await p.waitForFunction(() => [...document.querySelectorAll('#trusted-by video')].some(v => v.videoWidth && v.currentTime > 0)); await sec(p).locator('img[alt="Guest photo"]').first().waitFor()
  // the switch: off hides the section but keeps what was added; on brings it back
  const sw = page.getByRole('switch', { name: 'Show this section on the website' }), saved = async h => { await page.getByRole('button', { name: /^Save changes/ }).click(); for (let i = 0; i < 40 && (await api.content()).trustedBy.hidden !== h; i++) await page.waitForTimeout(250); const t = (await api.content()).trustedBy; assert.deepEqual([t.hidden, t.reels.length], [h, 2]) }
  if (process.env.STRICT_SHOT) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'trusted-admin.png'), fullPage: true }) }
  assert.equal(await sw.isChecked(), true); await sw.click(); await page.getByText('Hidden. Your photos and videos stay saved here.').waitFor(); await saved(true)
  await p.goto(BASE); await p.getByRole('heading', { name: 'What Our Guests Say' }).waitFor(); assert.equal(await sec(p).count(), 0)
  await sw.click(); await saved(false); await p.goto(BASE); await sec(p).waitFor()
  await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Trusted' }).click(); await page.getByText('Photo 2', { exact: true }).waitFor()
  await api.saveContent(c => { c.trustedBy.reels = [{ id: 1, title: 'x', subtitle: '', videoUrl: '/Images/not-there.mp4' }] }) // a broken video: photos again
  await p.goto(BASE); await sec(p).scrollIntoViewIfNeeded(); await sec(p).locator('img').first().waitFor(); await api.saveContent(c => { c.trustedBy.reels = [] })
})

test('toggles: reviews section and a property are switched off and on; every tick box is a switch', async () => {
  const api = await adminApi(), page = await newPage(), p = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  const save = async ok => { await page.getByRole('button', { name: /^Save changes/ }).click(); for (let i = 0; i < 40 && !ok(await api.content()); i++) await page.waitForTimeout(250); assert.ok(ok(await api.content())) }
  await page.locator('nav.adm-tabs button', { hasText: 'What Our Guests Say' }).click(); const rev = page.getByRole('switch', { name: 'Show this section on the website' })
  await rev.click(); await save(c => c.reviews.hidden === true); await p.goto(BASE); await sec(p).waitFor(); assert.equal(await p.getByRole('heading', { name: 'What Our Guests Say' }).count(), 0)
  await rev.click(); await save(c => c.reviews.hidden === false); await p.goto(BASE); await p.getByRole('heading', { name: 'What Our Guests Say' }).waitFor()
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click(); const id = (await api.content()).properties[0], on = page.getByRole('switch', { name: `Show ${id.code} on the website` }), hid = c => c.properties.find(x => x.id === id.id).hidden
  if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'tg-list.png'), fullPage: true })
  await on.click(); await save(c => hid(c) === true); await on.click(); await save(c => hid(c) === false)
  assert.deepEqual(await page.locator('input[type=checkbox]').evaluateAll(l => [...new Set(l.filter(e => e.offsetParent).map(e => getComputedStyle(e).appearance))]), ['none']); assert.deepEqual(page.errors, [])
})
