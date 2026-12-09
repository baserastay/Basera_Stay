// Access control, data-loss guards and security headers, checked over HTTP through the website (as a browser would).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, adminApi, publicContent } from './helpers.mjs'

const json = (method, url, body, headers = {}) => fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })

test('pages send security headers and cannot be framed', async () => {
  for (const p of ['/', '/admin', '/property/1']) {
    const r = await fetch(BASE + p)
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p)
    assert.match(r.headers.get('content-security-policy') || '', /frame-ancestors 'none'/, p)
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p)
    assert.equal(r.headers.get('x-powered-by'), null, p)
  }
  assert.match((await fetch(`${BASE}/admin`)).headers.get('cache-control') || '', /no-store/)
  assert.match(await (await fetch(`${BASE}/admin`)).text(), /<meta name="robots" content="noindex/)
  assert.match(await (await fetch(`${BASE}/robots.txt`)).text(), /Disallow: \/admin/)
})

test('a visitor cannot change anything: every admin API answers 401 without a login', async () => {
  const calls = [
    ['PUT', '/api/content', {}], ['POST', '/api/upload'], ['PATCH', '/api/v1/settings', {}],
    ['GET', '/api/v1/admin/dashboard'], ['GET', '/api/v1/admin/users'], ['POST', '/api/v1/admin/users', {}],
    ['GET', '/api/v1/admin/enquiries'], ['GET', '/api/v1/admin/properties'], ['POST', '/api/v1/admin/properties', {}],
    ['DELETE', '/api/v1/admin/properties/1'], ['PATCH', '/api/v1/admin/properties/1/availability', {}], ['GET', '/api/v1/admin/backups'],
  ]
  for (const [m, u, b] of calls) assert.equal((await json(m, u, b)).status, 401, `${m} ${u}`)
})

test('a normal (non-admin) account gets 403 on admin APIs and cannot make itself admin', async () => {
  const email = `user${Date.now()}@example.test`
  const reg = await json('POST', '/api/v1/auth/register', { name: 'Normal User', email, password: 'Passw0rd-e2e', role: 'admin' })
  assert.equal(reg.status, 400, 'role is not accepted on sign-up')
  const ok = await json('POST', '/api/v1/auth/register', { name: 'Normal User', email, password: 'Passw0rd-e2e' })
  assert.equal(ok.status, 201)
  const cookie = ok.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  assert.equal((await json('PATCH', '/api/v1/users/me', { role: 'admin' }, { Cookie: cookie })).status, 400)
  for (const [m, u, b] of [['PUT', '/api/content', {}], ['GET', '/api/v1/admin/users'], ['GET', '/api/v1/admin/dashboard'], ['PATCH', '/api/v1/settings', { hero: { title: 'x' } }]])
    assert.equal((await json(m, u, b, { Cookie: cookie })).status, 403, `${m} ${u}`)
  const admin = await adminApi()
  const u = (await admin.get(`/api/v1/admin/users?search=${encodeURIComponent(email)}`)).body.data[0]
  assert.equal(u.role, 'user')
  await admin.del(`/api/v1/admin/users/${u.id}`)
})

test('public content never contains hidden or deleted properties or admin-only fields', async () => {
  const admin = await adminApi()
  await admin.saveContent(c => { c.properties[2].hidden = true })
  const pub = await publicContent()
  assert.equal(pub.properties.some(p => p.id === '3'), false)
  assert.deepEqual(pub.trash, [])
  assert.equal('nextPropertyId' in pub, false)
  assert.equal((await fetch(`${BASE}/property/3`)).status, 404, 'hidden property page is a 404')
  assert.equal((await fetch(`${BASE}/api/v1/properties/3`)).status, 404)
  await admin.saveContent(c => { c.properties.find(p => p.id === '3').hidden = false })
  assert.equal((await fetch(`${BASE}/property/3`)).status, 200)
})

test('one bad save cannot wipe the site: missing properties go to Recovery, and a save without a version is refused', async () => {
  const admin = await adminApi()
  const full = await admin.content()
  const { version, ...noVersion } = full
  assert.equal((await admin.put('/api/content', noVersion)).status, 400, 'version is required')

  const wiped = await admin.put('/api/content', { ...full, properties: [], trash: [] })
  assert.equal(wiped.status, 200)
  const after = await admin.content()
  assert.equal(after.properties.length, 0)
  assert.equal(after.trash.length, full.properties.length, 'everything is recoverable')

  const backups = (await admin.get('/api/v1/admin/backups')).body.data
  const good = backups.find(b => b.properties === full.properties.length)
  assert.ok(good, 'a backup of the previous state exists')
  assert.equal((await admin.post(`/api/v1/admin/backups/${good.id}/restore`)).status, 200)
  const restored = await admin.content()
  assert.deepEqual(restored.properties.map(p => p.id), full.properties.map(p => p.id))
  assert.equal(restored.trash.length, 0)
})

test('requests from another website are blocked, and script cannot be injected through content', async () => {
  const admin = await adminApi()
  const evil = await fetch(`${BASE}/api/v1/admin/properties/1/hide`, { method: 'PATCH', headers: { Cookie: admin.cookie, Origin: 'https://evil.example' } })
  assert.equal(evil.status, 403)

  const full = await admin.content()
  assert.equal((await admin.put('/api/content', { ...full, hero: { ...full.hero, buttonLink: 'javascript:alert(1)' } })).status, 400)

  const payload = '</script><script>window.__xss=1</script>'
  await admin.saveContent(c => { c.reviews.items[0].reviewer = payload; c.reviews.items[0].reviewText = payload })
  const html = await (await fetch(BASE)).text()
  assert.equal(html.includes(payload), false, 'review text is escaped inside the page source')
  await admin.saveContent(c => { c.reviews.items[0].reviewer = 'E2E Guest'; c.reviews.items[0].reviewText = 'Lovely stay, great pool.' })
})

test('uploads: only logged-in admins, only real images/videos', async () => {
  const admin = await adminApi()
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  const send = (blob, name, cookie) => { const f = new FormData(); f.append('files', blob, name); return fetch(`${BASE}/api/upload`, { method: 'POST', body: f, headers: cookie ? { Cookie: cookie } : {} }) }
  assert.equal((await send(new Blob([png], { type: 'image/png' }), 'a.png')).status, 401)
  const ok = await send(new Blob([png], { type: 'image/png' }), '../../evil.html', admin.cookie)
  assert.equal(ok.status, 200)
  const [url] = (await ok.json()).urls
  assert.match(url, /^\/uploads\/[\w-]+\.png$/, 'random name, extension from the type')
  const served = await fetch(BASE + url)
  assert.equal(served.status, 200); assert.equal(served.headers.get('content-type'), 'image/png')
  assert.equal((await send(new Blob(['<html><script>alert(1)</script>'], { type: 'image/png' }), 'x.png', admin.cookie)).status, 400, 'html pretending to be a png')
  assert.equal((await send(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }), 'x.svg', admin.cookie)).status, 400)
  assert.equal((await send(new Blob([], { type: 'image/png' }), 'empty.png', admin.cookie)).status, 400)
})
