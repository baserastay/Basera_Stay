// Guest reviews on the home page: the big logo of the site a review came from, or the guest's own photos.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, newPage, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const R = (id, source, reviewer, reviewText, more) => ({ id, source, reviewer, reviewText, image: '', rating: 5, photos: [], ...more })
test('review cards show the logo of their site; guest photos come first; an unknown site has no banner', async () => {
  const api = await adminApi(), before = (await api.content()).reviews
  await api.saveContent(c => { c.reviews.items = [
    R(1, 'Google', 'Dhruv Sharma', 'Rooms were super clean, beds comfy, and the vibe felt like our own home. Excellent value for money and great hospitality.'),
    R(2, 'MakeMyTrip', 'Rohan Anand', "It's a wonderful place to stay with family. Nice ambience and greenery. Will definitely suggest this place to enjoy."),
    R(4, 'Agoda', 'Priya Mehta', 'Amazing property with excellent facilities.'), R(3, 'Booking.com', 'Sihka Tyagi', 'Best farm-stay experience.'), R(5, 'Airbnb', 'Amit Kumar', 'Exceptional service and beautiful location.'),
    R(7, 'Google', 'With Photo', 'Has a photo of the guest.', { photos: ['/Images/no-photo.jpg'] }), R(8, 'Word of mouth', 'No Logo', 'From a site without a logo.'),
    R(6, 'MakeMyTrip', 'Neha Singh', 'Lovely farmhouse with all modern amenities. The kids enjoyed the pool and lawn area. Will definitely come back again.')] })
  try {
    for (const [name, opts] of [['computer', undefined], ['phone', { viewport: { width: 390, height: 844 } }]]) {
      const p = await newPage(opts); await p.goto(BASE); const sec = p.locator('#client-reviews'), card = sec.locator('.review-card-center'), banner = card.locator('.review-card-slideshow img')
      await sec.locator('.carousel-wrapper').scrollIntoViewIfNeeded(); await card.getByText('Dhruv Sharma').waitFor()
      const show = async n => { await sec.locator('button[aria-label^="Go to review"]').nth(n).click(); await p.waitForTimeout(600) }
      for (const [i, file] of ['google', 'makemytrip', 'agoda', 'booking', 'airbnb'].entries()) {
        await show(i); assert.match(await banner.getAttribute('src'), new RegExp(`/platforms/wide/${file}\\.webp$`)); await p.waitForFunction(() => { const i = document.querySelector('.review-card-center .review-card-slideshow img'); return i?.complete && i.naturalWidth > 0 })
        if (process.env.STRICT_SHOT) await sec.locator('.carousel-wrapper').screenshot({ path: path.join(process.env.STRICT_SHOT, `rev-${name}-${file}.png`) })
      }
      await show(5); assert.equal(await banner.count(), 1); assert.match(await banner.getAttribute('src'), /no-photo/); await show(6); assert.equal(await banner.count(), 0); await card.getByText('No Logo').waitFor()
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the screen'); assert.deepEqual(p.errors, [])
    }
  } finally { await api.saveContent(c => { c.reviews = before }) }
})
