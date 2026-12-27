// End-to-end API tests against an empty PostgreSQL test database (see testDb.js).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-uploads-'))
let request, app, disconnectDB

before(async () => {
  const dbUrl = await freshTestDb()
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: dbUrl, JWT_SECRET: 'x'.repeat(48), UPLOAD_DIR: uploadDir,
    ADMIN_EMAIL: 'admin@test.com', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'Admin12345',
  })
  ;({ default: request } = await import('supertest'))
  const db = await import('../src/config/db.js')
  const { connectDB } = db
  disconnectDB = db.disconnectDB
  const { createApp } = await import('../src/app.js')
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp()
})
after(async () => { await disconnectDB(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const agent = () => request.agent(app)
const adminAgent = async () => { const a = agent(); const r = await a.post('/api/admin/login').set('X-Forwarded-For', `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`).send({ username: 'ADMIN', password: 'Admin12345' }); assert.equal(r.status, 200, JSON.stringify(r.body)); return a }

test('health', async () => {
  const r = await request(app).get('/health')
  assert.equal(r.body.db, 'up')
})

test('register: validation, success, duplicate', async () => {
  let r = await request(app).post('/api/v1/auth/register').send({ name: 'A', email: 'bad', password: 'short' })
  assert.equal(r.status, 400); assert.ok(r.body.details.length >= 2)
  r = await request(app).post('/api/v1/auth/register').send({ name: 'Ravi', email: 'ravi@test.com', password: 'abcdefgh' })
  assert.equal(r.status, 400, 'password needs a number')
  r = await request(app).post('/api/v1/auth/register').send({ name: 'Ravi', email: 'Ravi@Test.com', password: 'secret123', role: 'admin' })
  assert.equal(r.status, 400, 'unknown field "role" rejected — users cannot make themselves admin')
  r = await request(app).post('/api/v1/auth/register').send({ name: 'Ravi', email: 'Ravi@Test.com', password: 'secret123' })
  assert.equal(r.status, 201); assert.equal(r.body.data.user.role, 'user'); assert.equal(r.body.data.user.email, 'ravi@test.com')
  assert.equal(r.body.data.user.password, undefined); assert.ok(r.headers['set-cookie'][0].includes('HttpOnly'))
  r = await request(app).post('/api/v1/auth/register').send({ name: 'Ravi 2', email: 'ravi@test.com', password: 'secret123' })
  assert.equal(r.status, 409)
})

test('login, me, logout invalidates token', async () => {
  let r = await request(app).post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'wrong123' })
  assert.equal(r.status, 401); assert.equal(r.body.error, 'Wrong email or password')
  r = await request(app).post('/api/v1/auth/login').send({ login: 'nobody@test.com', password: 'wrong123' })
  assert.equal(r.status, 401); assert.equal(r.body.error, 'Wrong email or password', 'same message for unknown email')
  r = await request(app).post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'secret123' })
  assert.equal(r.status, 200)
  const token = r.body.data.token
  r = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`)
  assert.equal(r.body.data.name, 'Ravi')
  await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${token}`)
  r = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`)
  assert.equal(r.status, 401, 'old token rejected after logout')
  r = await request(app).get('/api/v1/users/me').set('Authorization', 'Bearer garbage.token.here')
  assert.equal(r.status, 401)
})

test('profile update + change password', async () => {
  const a = agent()
  await a.post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'secret123' })
  let r = await a.patch('/api/v1/users/me').send({ name: 'Ravi Kumar', phone: '+91 98765 43210' })
  assert.equal(r.body.data.name, 'Ravi Kumar')
  r = await a.patch('/api/v1/users/me').send({ email: 'x@y.com' })
  assert.equal(r.status, 400, 'email cannot be changed via profile')
  r = await a.patch('/api/v1/users/me/password').send({ currentPassword: 'nope', newPassword: 'newpass123' })
  assert.equal(r.status, 400)
  r = await a.patch('/api/v1/users/me/password').send({ currentPassword: 'secret123', newPassword: 'newpass123' })
  assert.equal(r.status, 200)
  r = await a.get('/api/v1/users/me'); assert.equal(r.status, 401, 'logged out after password change')
  r = await request(app).post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'newpass123' }); assert.equal(r.status, 200)
})

test('RBAC: normal user cannot use admin APIs', async () => {
  const a = agent()
  await a.post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'newpass123' })
  for (const [m, u] of [['get', '/api/v1/admin/users'], ['get', '/api/v1/admin/dashboard'], ['post', '/api/v1/admin/properties'], ['put', '/api/content'], ['post', '/api/upload']])
    assert.equal((await a[m](u).send({})).status, 403, `${m} ${u}`)
  assert.equal((await request(app).get('/api/v1/admin/users')).status, 401, 'anonymous → 401')
  const r = await request(app).post('/api/admin/login').send({ username: 'ravi@test.com', password: 'newpass123' })
  assert.equal(r.status, 401, 'non-admin cannot log into the admin panel')
})

test('admin: list/search users, block & unblock, guards', async () => {
  const a = await adminAgent()
  let r = await a.get('/api/v1/admin/users?search=ravi&limit=5')
  assert.equal(r.body.meta.total, 1); const ravi = r.body.data[0]
  r = await a.get('/api/v1/admin/users?search=.*'); assert.equal(r.body.meta.total, 0, 'regex characters are escaped')
  r = await a.get('/api/v1/admin/users/not-an-id'); assert.equal(r.status, 400)
  r = await a.get('/api/v1/admin/users/507f1f77bcf86cd799439011'); assert.equal(r.status, 404)

  const ru = agent(); await ru.post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'newpass123' })
  r = await a.patch(`/api/v1/admin/users/${ravi.id}/block`).send({ reason: 'Spam' })
  assert.equal(r.body.data.status, 'blocked')
  assert.equal((await ru.get('/api/v1/users/me')).status, 401, 'blocked user is logged out immediately')
  r = await request(app).post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'newpass123' })
  assert.equal(r.status, 403); assert.match(r.body.error, /blocked/)
  assert.equal((await a.patch(`/api/v1/admin/users/${ravi.id}/block`).send({})).status, 400, 'already blocked')
  r = await a.patch(`/api/v1/admin/users/${ravi.id}/unblock`); assert.equal(r.body.data.status, 'active')
  assert.equal((await request(app).post('/api/v1/auth/login').send({ login: 'ravi@test.com', password: 'newpass123' })).status, 200)

  const me = (await a.get('/api/v1/users/me')).body.data
  assert.equal((await a.patch(`/api/v1/admin/users/${me.id}/block`).send({})).status, 400, 'cannot block yourself')
  assert.equal((await a.delete(`/api/v1/admin/users/${me.id}`)).status, 400, 'cannot delete yourself')
  // promote Ravi, then Ravi tries to demote the only other admin → allowed (2 admins); demoting the last admin is not
  r = await a.patch(`/api/v1/admin/users/${ravi.id}`).send({ role: 'admin' }); assert.equal(r.body.data.role, 'admin')
  r = await a.patch(`/api/v1/admin/users/${ravi.id}`).send({ role: 'user' }); assert.equal(r.body.data.role, 'user')
  r = await a.patch(`/api/v1/admin/users/${ravi.id}`).send({ status: 'active' }); assert.equal(r.status, 400, 'status only via block/unblock')
})

const content = () => ({
  hero: { title: 'FarmStay', buttonText: 'Explore', buttonLink: '/farmhouses-in-gurgaon', slides: [{ image: '/a.jpg', alt: 'A' }] },
  trustedBy: { title: 'Trusted', reels: [{ id: 1, title: 'R', subtitle: 'S', videoUrl: '/v.mp4' }] },
  reviews: { title: 'Reviews', items: [{ id: 1, source: 'Google', reviewer: 'X', reviewText: 'Nice', image: '', rating: 9, photos: [] }] },
  contact: { formTitle: 'Send', formSubtitle: '', buttonText: 'Send', successTitle: 'Done', successMessage: '', phones: [{ number: '+91 1', whatsapp: '911' }] },
  properties: [
    { id: '1', title: 'Gurgaon Farm', images: ['/1.jpg'], bookedDates: ['2030-01-02', 'bad', '2030-01-01', '2030-01-01'], bedrooms: 3, extraJunk: true },
    { id: '2', title: 'Hidden Farm', hidden: true },
  ],
  trash: [{ id: '3', title: 'Deleted Farm', deletedAt: new Date().toISOString() }],
})

test('legacy /api/content: save, public view hides hidden + trash, admin sees all', async () => {
  const a = await adminAgent()
  assert.equal((await request(app).put('/api/content').send(content())).status, 401)
  assert.equal((await a.put('/api/content').send({ hero: {} })).status, 400)
  let r = await a.put('/api/content').send(content()); assert.equal(r.status, 400, 'the version the admin loaded is required')
  const { version } = (await a.get('/api/content')).body
  const dup = content(); dup.properties.push({ id: '2', title: 'Duplicate id' })
  r = await a.put('/api/content').send({ ...dup, version }); assert.equal(r.status, 400, 'duplicate ids are refused, not silently dropped')
  r = await a.put('/api/content').send({ ...content(), version }); assert.equal(r.status, 200, JSON.stringify(r.body))
  r = await request(app).get('/api/content')
  assert.deepEqual(r.body.properties.map(p => p.id), ['1'])
  assert.equal(r.body.trash.length, 0)
  assert.deepEqual(r.body.properties[0].bookedDates, ['2030-01-01', '2030-01-02'], 'dates cleaned & deduped')
  assert.equal(r.body.properties[0].extraJunk, undefined)
  assert.equal(r.body.reviews.items[0].rating, 5, 'bad rating fixed')
  assert.equal(r.body.properties[0]._id, undefined)
  r = await a.get('/api/content')
  assert.deepEqual(r.body.properties.map(p => [p.id, p.title]), [['1', 'Gurgaon Farm'], ['2', 'Hidden Farm']])
  assert.equal(r.body.trash[0].id, '3')
  assert.equal((await a.get('/api/admin/login')).body.loggedIn, true)
})

test('REST properties: CRUD, hide, availability, recovery, reorder', async () => {
  const a = await adminAgent()
  let r = await a.post('/api/v1/admin/properties').send({ title: 'New Farm', price: 'Starting From ₹9,000', images: ['/x.jpg'], guests: '5-10 Guests' })
  assert.equal(r.status, 201); const id = r.body.data.id
  assert.equal(r.body.data.cardTitle, 'New Farm'); assert.equal(r.body.data.coverImage, '/x.jpg'); assert.equal(r.body.data.cardPrice, 'Starting From ₹9,000 / night')
  assert.equal((await a.post('/api/v1/admin/properties').send({ price: 'x' })).status, 400, 'title required')
  r = await a.patch(`/api/v1/admin/properties/${id}/availability`).send({ block: ['2030-05-01', '2030-05-02'] })
  assert.deepEqual(r.body.data.bookedDates, ['2030-05-01', '2030-05-02'])
  r = await a.patch(`/api/v1/admin/properties/${id}/availability`).send({ unblock: ['2030-05-01'] })
  assert.deepEqual(r.body.data.bookedDates, ['2030-05-02'])
  assert.equal((await a.patch(`/api/v1/admin/properties/${id}/availability`).send({ block: ['2030-02-30'] })).status, 400, 'impossible date')
  assert.equal((await request(app).get(`/api/v1/properties/${id}`)).status, 200)
  await a.patch(`/api/v1/admin/properties/${id}/hide`)
  assert.equal((await request(app).get(`/api/v1/properties/${id}`)).status, 404, 'hidden → not public')
  await a.patch(`/api/v1/admin/properties/${id}/unhide`)
  assert.equal((await a.delete(`/api/v1/admin/properties/${id}/permanent`)).status, 400, 'must be in Recovery first')
  await a.delete(`/api/v1/admin/properties/${id}`)
  assert.equal((await request(app).get(`/api/v1/properties/${id}`)).status, 404)
  r = await a.get('/api/v1/admin/properties?include=trash'); assert.ok(r.body.data.trash.some(p => p.id === id))
  assert.equal((await a.patch(`/api/v1/admin/properties/${id}`).send({ title: 'x' })).status, 404, 'cannot edit deleted')
  await a.post(`/api/v1/admin/properties/${id}/restore`)
  r = await a.get('/api/v1/admin/properties'); const ids = r.body.data.map(p => p.id); assert.ok(ids.includes(id))
  assert.equal((await a.put('/api/v1/admin/properties/order').send({ ids: ids.slice(1) })).status, 400, 'must list every property')
  r = await a.put('/api/v1/admin/properties/order').send({ ids: [...ids].reverse() }); assert.deepEqual(r.body.data.map(p => p.id), [...ids].reverse())
  await a.delete(`/api/v1/admin/properties/${id}`); assert.equal((await a.delete(`/api/v1/admin/properties/${id}/permanent`)).status, 204)
})

test('enquiries: public create (validation + honeypot), admin manage', async () => {
  let r = await request(app).post('/api/v1/enquiries').send({ name: 'Guest' })
  assert.equal(r.status, 400, 'needs phone or email')
  r = await request(app).post('/api/v1/enquiries').send({ name: 'Bot', phone: '9876543210', website: 'spam.com' })
  assert.equal(r.status, 201, 'honeypot: the bot gets a fake success, nothing is stored (checked below: only 1 enquiry)')
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  r = await request(app).post('/api/v1/enquiries').send({ name: 'Guest', phone: '9876543210', checkIn: day(32), checkOut: day(30) })
  assert.equal(r.status, 400, 'checkout before checkin')
  r = await request(app).post('/api/v1/enquiries').send({ name: 'Guest', phone: '9876543210', email: '', propertyId: '1', propertyTitle: 'Gurgaon Farm', checkIn: day(30), checkOut: day(32), guests: '6-10', message: 'Hi', source: 'property' })
  assert.equal(r.status, 201)
  const a = await adminAgent()
  r = await a.get('/api/v1/admin/enquiries?status=new'); assert.equal(r.body.meta.total, 1)
  const eid = r.body.data[0].id
  r = await a.patch(`/api/v1/admin/enquiries/${eid}`).send({ status: 'contacted', adminNote: 'Called' }); assert.equal(r.body.data.status, 'contacted')
  assert.equal((await a.patch(`/api/v1/admin/enquiries/${eid}`).send({ status: 'weird' })).status, 400)
  assert.equal((await request(app).get('/api/v1/admin/enquiries')).status, 401)
})

test('uploads: type check, auth, served back', async () => {
  const a = await adminAgent()
  let r = await a.post('/api/upload').attach('files', Buffer.from('hello'), { filename: 'x.txt', contentType: 'text/plain' })
  assert.equal(r.status, 400)
  r = await a.post('/api/upload').attach('files', Buffer.from([0xff, 0xd8, 0xff]), { filename: '../../evil.jpg', contentType: 'image/jpeg' })
  assert.equal(r.status, 200); assert.match(r.body.urls[0], /^\/uploads\/\d+-[0-9a-f]{12}\.jpg$/, 'random safe filename')
  assert.equal((await request(app).get(r.body.urls[0])).status, 200)
  assert.equal((await request(app).post('/api/upload').attach('files', Buffer.from('x'), { filename: 'a.jpg', contentType: 'image/jpeg' })).status, 401)
  assert.equal((await a.post('/api/upload')).status, 400, 'no files')
})

test('uploads: big photos are made web-sized (max 2560 px, WebP, location data removed); logos keep transparency', async () => {
  const sharp = (await import('sharp')).default
  const a = await adminAgent()
  // a 4000×3000 "phone photo" saved as PNG with GPS data in it
  const noise = Buffer.alloc(4000 * 3000 * 3); for (let i = 0; i < noise.length; i++) noise[i] = 90 + Math.floor(Math.random() * 60) // photo-like grain
  const photo = await sharp(noise, { raw: { width: 4000, height: 3000, channels: 3 } }).withMetadata({ exif: { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '28/1 27/1 0/1' } } }).png().toBuffer()
  let r = await a.post('/api/upload').attach('files', photo, { filename: 'pool.png', contentType: 'image/png' })
  assert.equal(r.status, 200); assert.match(r.body.urls[0], /^\/uploads\/\d+-[0-9a-f]{12}\.webp$/, 'photo stored as .webp')
  const stored = fs.readFileSync(path.join(uploadDir, path.basename(r.body.urls[0])))
  const m = await sharp(stored).metadata()
  assert.equal(m.format, 'webp'); assert.equal(Math.max(m.width, m.height), 2560, 'longest side 2560')
  assert.ok(stored.length < photo.length, 'smaller than the upload'); assert.equal(m.exif, undefined, 'location / camera data removed')
  // a transparent logo keeps its transparency
  const logo = await sharp({ create: { width: 300, height: 120, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: Buffer.from('<svg width="200" height="80"><rect width="200" height="80" fill="#1f3d2b"/></svg>'), left: 50, top: 20 }]).png().toBuffer()
  r = await a.post('/api/upload').attach('files', logo, { filename: 'logo.png', contentType: 'image/png' })
  assert.equal(r.status, 200); assert.match(r.body.urls[0], /\.webp$/)
  const lm = await sharp(fs.readFileSync(path.join(uploadDir, path.basename(r.body.urls[0])))).stats()
  assert.equal(lm.isOpaque, false, 'transparency kept')
  // a broken image is still stored as uploaded (never fails the upload)
  r = await a.post('/api/upload').attach('files', Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]), { filename: 'odd.jpg', contentType: 'image/jpeg' })
  assert.equal(r.status, 200)
})

test('photo compression edge cases: animation, panorama, sideways phone photo, colour profile, broken file', async () => {
  const sharp = (await import('sharp')).default
  const { compressBuffer } = await import('../src/utils/compressImage.js')
  const grain = (w, h, c = 3) => { const b = Buffer.alloc(w * h * c); for (let i = 0; i < b.length; i++) b[i] = 60 + Math.floor(Math.random() * 120); return sharp(b, { raw: { width: w, height: h, channels: c } }) }
  // animated WebP: kept as it is (re-encoding would keep only the first frame)
  const anim = await sharp(Buffer.from({ length: 1200 * 600 * 4 }, (_, i) => 50 + 70 * Math.floor(i / (1200 * 200 * 4))), { raw: { width: 1200, height: 600, channels: 4, pageHeight: 200 } }).webp({ loop: 0, delay: [200, 200, 200] }).toBuffer()
  assert.equal((await compressBuffer(anim, 'image/webp')).changed, false)
  // panorama: keeps its shape and stays wide enough (not squeezed to 2560 px on the long side only… or more than 4096)
  let r = await compressBuffer(await grain(12000, 2000).jpeg({ quality: 90 }).toBuffer(), 'image/jpeg')
  let m = await sharp(r.buffer).metadata(); assert.equal(m.width, 4096); assert.equal(m.height, 683)
  // phone photo stored sideways (EXIF orientation 6): turned upright, orientation tag gone
  r = await compressBuffer(await grain(3000, 2000).withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer(), 'image/jpeg')
  m = await sharp(r.buffer).metadata(); assert.ok(m.height > m.width, 'portrait'); assert.equal(m.orientation, undefined)
  // CMYK / wide-gamut photos come out as plain sRGB
  r = await compressBuffer(await grain(3000, 2000).toColourspace('cmyk').jpeg().toBuffer(), 'image/jpeg')
  assert.equal((await sharp(r.buffer).metadata()).space, 'srgb')
  // a cut-off file is not "repaired" with grey blocks: it throws, and the upload keeps the original
  await assert.rejects(compressBuffer((await grain(1000, 800).jpeg().toBuffer()).subarray(0, 20000), 'image/jpeg'))
  // GIFs and videos are never touched
  assert.equal((await compressBuffer(Buffer.from('GIF89a'), 'image/gif')).changed, false)
  assert.equal((await compressBuffer(Buffer.from('x'), 'video/mp4')).changed, false)
})

test('dashboard + misc errors', async () => {
  const a = await adminAgent()
  const r = await a.get('/api/v1/admin/dashboard')
  assert.equal(r.status, 200); assert.ok(r.body.data.users.total >= 2); assert.equal(typeof r.body.data.properties.occupancyNext30Days, 'number')
  assert.equal((await request(app).get('/api/v1/nope')).status, 404)
  const bad = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{bad json')
  assert.equal(bad.status, 400); assert.equal(bad.body.error, 'Invalid JSON body')
  assert.equal((await request(app).post('/api/v1/auth/login').send({ login: { $gt: '' }, password: 'x' })).status, 400, 'NoSQL injection object rejected')
})

test('login rate limit (5 wrong tries)', async () => {
  let last
  for (let i = 0; i < 6; i++) last = await request(app).post('/api/admin/login').set('X-Forwarded-For', '10.9.9.9').send({ username: 'admin', password: 'wrong' + i })
  assert.equal(last.status, 429)
  const ok2 = await request(app).post('/api/admin/login').set('X-Forwarded-For', '10.9.9.8').send({ username: 'admin', password: 'Admin12345' })
  assert.equal(ok2.status, 200, 'other IPs unaffected')
})

test('legacy save: conflict detection (two tabs), empty slides dropped, createdAt kept', async () => {
  const a = await adminAgent()
  const tab1 = (await a.get('/api/content')).body
  const tab2 = (await a.get('/api/content')).body
  assert.ok(tab1.version !== undefined)
  const created = (await a.get('/api/v1/admin/properties')).body.data.find(p => p.id === '1').createdAt

  tab1.hero.title = 'From tab 1'
  tab1.hero.slides.push({ image: '', alt: 'cleared' }) // admin cleared an image field
  let r = await a.put('/api/content').send(tab1)
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.version !== tab1.version)

  tab2.hero.title = 'From tab 2 (stale)'
  r = await a.put('/api/content').send(tab2)
  assert.equal(r.status, 409, 'stale tab must not overwrite newer save')
  const now = (await a.get('/api/content')).body
  assert.equal(now.hero.title, 'From tab 1')
  assert.ok(now.hero.slides.every(s => s.image), 'empty slide removed')
  assert.equal((await a.get('/api/v1/admin/properties')).body.data.find(p => p.id === '1').createdAt, created, 'createdAt preserved')

  // saving again with the returned version works
  now.hero.title = 'Second save'
  assert.equal((await a.put('/api/content').send({ ...now, version: r.body.version ?? now.version })).status, 200)
})

test('validation messages name the field; bcrypt 72-byte limit', async () => {
  const a = await adminAgent()
  const c = (await a.get('/api/content')).body
  c.properties[0].title = 'x'.repeat(300)
  const r = await a.put('/api/content').send(c)
  assert.equal(r.status, 400); assert.match(r.body.error, /^properties\.0\.title: /)
  const long = 'a1' + 'é'.repeat(40) // 82 bytes
  assert.equal((await request(app).post('/api/v1/auth/register').send({ name: 'Long', email: 'long@test.com', password: long })).status, 400)
})

test('failed multi-file upload leaves no orphan files', async () => {
  const a = await adminAgent()
  const before = fs.readdirSync(uploadDir).length
  const r = await a.post('/api/upload')
    .attach('files', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'ok.jpg', contentType: 'image/jpeg' })
    .attach('files', Buffer.from('x'), { filename: 'bad.txt', contentType: 'text/plain' })
  assert.equal(r.status, 400)
  await new Promise(res => setTimeout(res, 100))
  assert.equal(fs.readdirSync(uploadDir).length, before)
})

test('blocked admin cannot use the admin panel; public never sees trash', async () => {
  const a = await adminAgent()
  // second admin
  let r = await request(app).post('/api/v1/auth/register').send({ name: 'Second', email: 'second@test.com', password: 'second123' })
  const id = r.body.data.user.id
  await a.patch(`/api/v1/admin/users/${id}`).send({ role: 'admin' })
  const b = agent(); r = await b.post('/api/admin/login').set('X-Forwarded-For', '10.7.7.1').send({ username: 'second@test.com', password: 'second123' }); assert.equal(r.status, 200)
  await a.patch(`/api/v1/admin/users/${id}/block`).send({})
  assert.equal((await b.get('/api/admin/login')).body.loggedIn, false)
  assert.equal((await b.put('/api/content').send({})).status, 401)
  r = await request(app).post('/api/admin/login').set('X-Forwarded-For', '10.7.7.2').send({ username: 'second@test.com', password: 'second123' })
  assert.equal(r.status, 401); assert.match(r.body.error, /blocked/)
  const pub = (await request(app).get('/api/content')).body
  assert.deepEqual(pub.trash, []); assert.ok(pub.properties.every(p => !p.hidden))
})

test('admin creates users (user + admin), duplicates and RBAC', async () => {
  const a = await adminAgent()
  let r = await a.post('/api/v1/admin/users').send({ name: 'Staff One', email: 'staff@test.com', password: 'staff1234', role: 'admin', username: 'Staff1' })
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.data.role, 'admin'); assert.equal(r.body.data.username, 'staff1')
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'X', email: 'staff@test.com', password: 'staff1234' })).status, 400, 'name too short')
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'Dup', email: 'STAFF@test.com', password: 'staff1234' })).status, 409)
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'Dup ID', email: 'other@test.com', password: 'staff1234', username: 'staff1' })).status, 409)
  assert.equal((await a.post('/api/v1/admin/users').send({ name: 'Weak', email: 'weak@test.com', password: 'short' })).status, 400)
  r = await a.post('/api/v1/admin/users').send({ name: 'Normal Guest', email: 'guest@test.com', password: 'guest1234' })
  assert.equal(r.body.data.role, 'user')
  r = await request(app).post('/api/admin/login').set('X-Forwarded-For', '10.8.8.8').send({ username: 'staff1', password: 'staff1234' })
  assert.equal(r.status, 200, 'new admin can log into the admin panel with login ID')
  const u = agent(); await u.post('/api/v1/auth/login').set('X-Forwarded-For', '10.8.8.9').send({ login: 'guest@test.com', password: 'guest1234' })
  assert.equal((await u.post('/api/v1/admin/users').send({ name: 'Hack', email: 'h@test.com', password: 'hack12345', role: 'admin' })).status, 403)
})

test('admin resets a user password: old password stops working, new one works', async () => {
  const a = await adminAgent()
  const u = (await a.post('/api/v1/admin/users').send({ name: 'Forgetful', email: 'forget@test.com', password: 'oldpass123', username: 'forget' })).body.data
  const s = agent(); assert.equal((await s.post('/api/v1/auth/login').set('X-Forwarded-For', '10.6.6.1').send({ login: 'forget', password: 'oldpass123' })).status, 200)
  assert.equal((await a.patch(`/api/v1/admin/users/${u.id}/password`).send({ password: 'short' })).status, 400)
  assert.equal((await a.patch(`/api/v1/admin/users/${u.id}/password`).send({ password: 'newpass456' })).status, 200)
  assert.equal((await s.get('/api/v1/users/me')).status, 401, 'old session logged out')
  assert.equal((await request(app).post('/api/v1/auth/login').set('X-Forwarded-For', '10.6.6.2').send({ login: 'forget', password: 'oldpass123' })).status, 401)
  assert.equal((await request(app).post('/api/v1/auth/login').set('X-Forwarded-For', '10.6.6.3').send({ login: 'FORGET', password: 'newpass456' })).status, 200)
})

/** Real bookings for these nights: dates only blocked by hand do not count as booked */
const bookNights = async (a, propertyId, nights) => { for (const d of nights) { const out = new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10), r = await a.post('/api/v1/admin/platform-bookings').send({ propertyId, platform: 'Airbnb', guestName: 'Asha', checkIn: d, checkOut: out, amount: 1000, allowOverlap: true }); assert.equal(r.status, 201, JSON.stringify(r.body)) } }
test('dashboard: per-property stats, enquiries linked by id or title', async () => {
  const a = await adminAgent()
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Dash Farm', images: ['/1.jpg'] })).body.data
  const d = new Date(); const k = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const t0 = k(d); d.setDate(d.getDate() + 1); const t1 = k(d); d.setDate(d.getDate() + 2); const t3 = k(d)
  await bookNights(a, p.id, [t0, t1, t3])
  await request(app).post('/api/v1/enquiries').send({ name: 'By Id', phone: '9876543210', propertyId: p.id, source: 'property' })
  await request(app).post('/api/v1/enquiries').send({ name: 'By Title', phone: '9876543211', propertyTitle: 'dash farm', source: 'contact' })
  const r = await a.get('/api/v1/admin/dashboard'); assert.equal(r.status, 200)
  const s = r.body.data.propertyStats.find(x => x.id === p.id)
  assert.equal(s.enquiries.total, 2); assert.equal(s.enquiries.new, 2)
  assert.equal(s.occupancy.bookedNext7, 3); assert.equal(s.occupancy.bookedToday, true)
  assert.equal(s.nextFreeDate > t1, true)
  assert.deepEqual(s.upcomingStays.map(x => x.nights), [2, 1])
  assert.equal(s.next30Days.length, 30); assert.equal(s.enquiries.daily.length, 14)
  assert.ok(s.issues.includes('Only 1 photo')); assert.ok(s.issues.includes('Short description'))
  assert.equal(typeof r.body.data.enquiries.unassigned, 'number')
})

test('Overview reflects every kind of change made anywhere', async () => {
  const a = await adminAgent()
  const dash = async () => (await a.get('/api/v1/admin/dashboard')).body.data
  const key = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const before = await dash()

  // 1. new property from the admin panel's Save (full content save)
  const c = (await a.get('/api/content')).body
  c.properties.push({ id: '900', title: 'Overview Farm', images: ['/o.jpg'], bookedDates: [key(0), key(1)] })
  assert.equal((await a.put('/api/content').send(c)).status, 200)
  let d = await dash(); { const s = d.propertyStats.find(x => x.id === '900'); assert.equal(s.occupancy.bookedNext7, 0, 'blocked by hand is not booked'); assert.equal(s.occupancy.bookedToday, false); assert.deepEqual(s.upcomingStays, []); assert.equal(s.next30Days[0].blocked, true); assert.equal(s.nextFreeDate, key(2)) }
  await bookNights(a, '900', [key(0), key(1)]); d = await dash(); let p = d.propertyStats.find(x => x.id === '900')
  assert.ok(p, 'new property appears'); assert.equal(d.properties.live, before.properties.live + 1)
  assert.equal(p.occupancy.bookedToday, true); assert.equal(p.occupancy.bookedNext7, 2)
  assert.equal(d.properties.occupiedToday, before.properties.occupiedToday + 1)

  // 2. dates blocked via the availability API
  await a.patch('/api/v1/admin/properties/900/availability').send({ block: [key(2), key(3)], unblock: [key(0)] })
  d = await dash(); p = d.propertyStats.find(x => x.id === '900')
  assert.equal(p.occupancy.bookedToday, true); assert.equal(p.occupancy.bookedNext7, 2)
  assert.equal(p.nextFreeDate, key(4), 'blocked nights are not free')

  // 3. enquiries from the property page (id) and contact page (id + title) and a status change
  await request(app).post('/api/v1/enquiries').set('X-Forwarded-For', '10.90.0.1').send({ name: 'Prop Form', phone: '9876500001', propertyId: '900', propertyTitle: 'Overview Farm', source: 'property' })
  await request(app).post('/api/v1/enquiries').set('X-Forwarded-For', '10.90.0.2').send({ name: 'Contact Form', phone: '9876500002', propertyId: '900', propertyTitle: 'Overview Farm', source: 'contact' })
  await request(app).post('/api/v1/enquiries').set('X-Forwarded-For', '10.90.0.3').send({ name: 'General', phone: '9876500003', source: 'contact' })
  d = await dash(); p = d.propertyStats.find(x => x.id === '900')
  assert.equal(p.enquiries.total, 2); assert.equal(p.enquiries.new, 2); assert.equal(p.enquiries.last7Days, 2)
  assert.equal(d.enquiries.new, before.enquiries.new + 3); assert.equal(d.enquiries.unassigned, before.enquiries.unassigned + 1)
  assert.equal(p.enquiries.daily.at(-1).count, 2, "today's bar")
  const eid = (await a.get('/api/v1/admin/enquiries?search=Prop%20Form')).body.data[0].id
  await a.patch(`/api/v1/admin/enquiries/${eid}`).send({ status: 'contacted' })
  d = await dash(); p = d.propertyStats.find(x => x.id === '900')
  assert.equal(p.enquiries.new, 1); assert.equal(p.enquiries.contacted, 1)

  // 4. renamed property keeps its enquiries (linked by id)
  await a.patch('/api/v1/admin/properties/900').send({ title: 'Renamed Farm', cardTitle: 'Renamed Farm' })
  d = await dash(); p = d.propertyStats.find(x => x.id === '900')
  assert.equal(p.title, 'Renamed Farm'); assert.equal(p.enquiries.total, 2)

  // 5. hide → counts as hidden; delete → leaves the list, enquiries become "unassigned"; restore → back
  await a.patch('/api/v1/admin/properties/900/hide')
  d = await dash(); assert.equal(d.properties.hidden, before.properties.hidden + 1); assert.equal(d.propertyStats.find(x => x.id === '900').hidden, true)
  assert.equal(d.properties.occupiedToday, before.properties.occupiedToday, 'a hidden property does not count as booked'); assert.equal(d.properties.bookedNightsNext7Days, before.properties.bookedNightsNext7Days)
  await a.patch('/api/v1/admin/properties/900/unhide')
  await a.delete('/api/v1/admin/properties/900')
  d = await dash()
  assert.equal(d.propertyStats.some(x => x.id === '900'), false); assert.equal(d.properties.inRecovery, before.properties.inRecovery + 1)
  assert.equal(d.enquiries.unassigned, before.enquiries.unassigned + 3)
  await a.post('/api/v1/admin/properties/900/restore')
  d = await dash(); assert.equal(d.propertyStats.find(x => x.id === '900').enquiries.total, 2)

  // 6. users: new user and blocking show up
  const u = (await a.post('/api/v1/admin/users').send({ name: 'Overview User', email: 'ov@test.com', password: 'ovuser123' })).body.data
  await a.patch(`/api/v1/admin/users/${u.id}/block`).send({})
  d = await dash()
  assert.equal(d.users.total, before.users.total + 1); assert.equal(d.users.blocked, before.users.blocked + 1); assert.equal(d.users.newLast7Days, before.users.newLast7Days + 1)

  // 7. listing health updates when the problem is fixed
  assert.ok(d.propertyStats.find(x => x.id === '900').issues.includes('No map location'))
  await a.patch('/api/v1/admin/properties/900').send({ mapQuery: 'Sector 150, Noida' })
  d = await dash(); assert.ok(!d.propertyStats.find(x => x.id === '900').issues.includes('No map location'))
})

test('Overview: all bookings in the next 30 days per property', async () => {
  const a = await adminAgent()
  const key = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const p = (await a.post('/api/v1/admin/properties').send({ title: 'Stays Farm' })).body.data
  // 7 separate stays inside 30 days + one running past day 30 + one after
  const days = [1, 3, 4, 7, 10, 11, 12, 15, 20, 25, 28, 29, 30, 31, 40].map(key)
  await bookNights(a, p.id, days)
  const s = (await a.get('/api/v1/admin/dashboard')).body.data.propertyStats.find(x => x.id === p.id)
  assert.deepEqual(s.staysNext30.map(x => x.nights), [1, 2, 1, 3, 1, 1, 1, 2], 'no 5-item limit, stay cut at day 30, day 40 excluded')
  assert.equal(s.staysNext30.at(-1).to, key(29))
})

test('strict rules: first fill by property code, once, and admin only', async () => {
  const { query } = await import('../src/config/db.js')
  const { fillFirstStrictRules } = await import('../src/utils/strictRules.js')
  await query(`INSERT INTO properties ("publicId", title, code) VALUES ('9001', 'Pool table farm', 'FM901')`)
  await query(`UPDATE properties SET code = 'FM903' WHERE code = 'FM003'`)
  await query(`UPDATE properties SET code = 'FM003' WHERE "publicId" = '9001'`)
  await fillFirstStrictRules()
  const own = async () => (await query(`SELECT "strictRules" r FROM properties WHERE "publicId" = '9001'`)).rows[0].r
  assert.equal((await own()).length, 2)
  await query(`UPDATE properties SET "strictRules" = '[]' WHERE "publicId" = '9001'`)
  await fillFirstStrictRules()
  assert.deepEqual(await own(), [], 'rules the admin removed do not come back')
  const r = await request(app).get('/api/v1/properties/9001')
  assert.equal(r.status, 200); assert.ok(!('strictRules' in r.body.data))
})
