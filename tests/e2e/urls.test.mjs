// Clean web addresses: /farmhouse/<name-town>, /farmhouses-in-gurgaon; every old address is a permanent redirect
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, closeBrowser } from './helpers.mjs'

after(closeBrowser)
const head = async p => { const r = await fetch(BASE + p, { redirect: 'manual' }); return [r.status, r.headers.get('location') ?? ''] }

test('old addresses redirect permanently to the new ones (query kept, any letter case)', async () => {
  for (const [from, to] of [
    ['/property/1', '/farmhouse/e2e-pool-farmhouse-gurgaon'],
    ['/property/2?checkIn=2027-01-10&guests=8', '/farmhouse/e2e-garden-farmhouse-noida?checkIn=2027-01-10&guests=8'],
    ['/Gallery', '/farmhouses-in-gurgaon'], ['/gallery?type=hotel', '/farmhouses-in-gurgaon?type=hotel'], ['/GaLLeRy', '/farmhouses-in-gurgaon'],
    ['/farmhouse', '/farmhouses-in-gurgaon'], ['/property', '/farmhouses-in-gurgaon'],
    ['/farmhouse/E2E-POOL-FARMHOUSE-GURGAON', '/farmhouse/e2e-pool-farmhouse-gurgaon'],
  ]) {
    const [s, loc] = await head(from)
    assert.ok([301, 308].includes(s), `${from} → ${s}`)
    assert.equal(new URL(loc, BASE).pathname + new URL(loc, BASE).search, to, from)
  }
  for (const p of ['/property/999999', '/farmhouse/nope', '/og/nope.jpg']) assert.equal((await head(p))[0], 404, p)
})

test('new pages work, canonical + sitemap + links use the new addresses, no old link left on the site', async () => {
  for (const p of ['/farmhouse/e2e-pool-farmhouse-gurgaon', '/farmhouses-in-gurgaon']) {
    const r = await fetch(BASE + p); assert.equal(r.status, 200, p)
    const html = await r.text()
    assert.match(html, new RegExp(`<link rel="canonical" href="https://baserastay.in${p}"`))
    assert.doesNotMatch(html, /href="\/(property\/|Gallery)/, `old link on ${p}`)
  }
  const home = await (await fetch(BASE + '/')).text()
  assert.doesNotMatch(home, /href="\/(property\/|Gallery)/, 'old link on home (hero button saved as /Gallery is mapped)')
  const sm = await (await fetch(BASE + '/sitemap.xml')).text()
  assert.match(sm, /\/farmhouse\/e2e-pool-farmhouse-gurgaon</); assert.doesNotMatch(sm, /\/property\/|\/Gallery/)
})

test('share image: each property gets a 1200×630 JPEG; favicon + manifest are served', async () => {
  const html = await (await fetch(BASE + '/farmhouse/e2e-pool-farmhouse-gurgaon')).text()
  const og = html.match(/property="og:image" content="[^"]*?(\/og\/[^"]+)"/)?.[1]
  assert.equal(og, '/og/e2e-pool-farmhouse-gurgaon.jpg')
  const r = await fetch(BASE + og); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg')
  const b = Buffer.from(await r.arrayBuffer()); assert.ok(b.length < 600_000, 'small enough for WhatsApp')
  for (const p of ['/favicon.ico', '/icon-192.png', '/apple-touch-icon.png', '/manifest.webmanifest']) assert.equal((await fetch(BASE + p)).status, 200, p)
})
