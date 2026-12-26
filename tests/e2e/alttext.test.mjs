// Photo descriptions (alt text): typed per photo in Admin → property → Photos, used as the <img alt> on the website
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, newPage, uiLogin, adminApi, closeBrowser, publicContent } from './helpers.mjs'

after(closeBrowser)

test('alt text: admin types a description under a photo, saves, and the property page uses it as the photo alt', async () => {
  const admin = await adminApi()
  const page = await newPage()
  page.on('dialog', d => d.accept())
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Properties' }).first().click()
  await page.getByRole('button', { name: /edit/i }).first().click()
  const box = page.getByLabel('Description of photo 1 (alt text)')
  await box.scrollIntoViewIfNeeded()
  await box.fill('Private swimming pool at farmhouse in Gurgaon')
  if (process.env.ALT_SHOT) await box.locator('xpath=ancestor::div[contains(@style,"grid")][1]/..').screenshot({ path: process.env.ALT_SHOT })
  await page.locator('button.hb-save').click()
  await page.getByText('Saved ✓').waitFor()
  const withAlt = (await admin.content()).properties.filter(p => Object.keys(p.imageAlts ?? {}).length)
  assert.equal(withAlt.length, 1, 'only the edited property got a description')
  const target = withAlt[0]
  assert.equal(target.imageAlts[target.images[0]], 'Private swimming pool at farmhouse in Gurgaon', 'stored against photo 1')

  // the server-rendered property page carries it (what Google reads)
  const html = await (await fetch(`${BASE}/property/${target.id}`)).text()
  assert.match(html, /alt="Private swimming pool at farmhouse in Gurgaon"/)
  // photos without a description fall back to the property name, never "Property image 2"
  assert.doesNotMatch(html, /alt="Property image \d"/)
  await page.context().close()
})

test('alt text: home page slides are real photos (Google can index them) with the admin\'s description', async () => {
  const admin = await adminApi()
  await admin.saveContent(c => { if (c.hero.slides[0]) c.hero.slides[0].alt = 'Farmhouse lawn with pool at night in Gurgaon' })
  const slides = (await publicContent()).hero.slides
  if (!slides.length) return
  const html = await (await fetch(`${BASE}/`)).text()
  assert.match(html, /<img[^>]+alt="Farmhouse lawn with pool at night in Gurgaon"/)
  const page = await newPage()
  await page.goto(`${BASE}/`)
  const first = page.locator('.slideshow-container img:not(.slide-img-blur)').first()
  await first.waitFor()
  assert.ok(await first.evaluate(el => el.complete && el.naturalWidth > 0 && el.getBoundingClientRect().height > 300), 'first slide photo loads and fills the hero')
  if (process.env.ALT_SHOT) await page.screenshot({ path: process.env.ALT_SHOT.replace('.png', '-home.png') })
  await page.context().close()
})
