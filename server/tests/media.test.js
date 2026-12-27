// "Choose from S3" and the duplicate check, against a stand-in S3 (fakeS3.js).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import sharp from 'sharp'
import { freshTestDb } from './testDb.js'
import { fakeS3 } from './fakeS3.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-media-'))
const B = 'test-media', OLD = new Date(Date.now() - 3 * 86_400_000)
let s3, request, app, db, admin, storage, env

/** a photo of its own for every number, big enough to be made smaller by the website */
const photo = (seed, o = {}) => sharp({ create: { width: 900, height: 600, channels: 3, background: { r: (seed * 37) % 256, g: (seed * 91) % 256, b: (seed * 53) % 256 } } })
  .composite([{ input: Buffer.from(`<svg width="900" height="600"><text x="40" y="300" font-size="180">${seed}</text></svg>`) }]).withExif({ IFD0: { Copyright: `n${seed}` } }).jpeg({ quality: 95, ...o }).toBuffer()

before(async () => {
  s3 = await fakeS3(); s3.buckets.add(B)
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'x'.repeat(48), UPLOAD_DIR: uploadDir,
    S3_BUCKET_MODE: 'shared', S3_BUCKET: B, S3_BUCKET_PREFIX: 'tst', AWS_REGION: 'ap-south-1', AWS_ENDPOINT_URL: s3.url, AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test',
  })
  delete process.env.AWS_PROFILE
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  ;({ env } = await import('../src/config/env.js'))
  storage = await import('../src/utils/propertyStorage.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp()
  admin = request.agent(app)
  assert.equal((await admin.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
})
after(async () => { await db.disconnectDB(); await s3.close(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const upload = (property, files, name = `Farm ${property}`) => {
  let r = admin.post('/api/upload')
  if (property) r = r.field('property', property).field('propertyName', name)
  for (const [n, body, type = 'image/jpeg'] of files) r = r.attach('files', body, { filename: n, contentType: type })
  return r
}
const use = (key, property, bucket = B) => admin.post('/api/media/use').send({ bucket, key, ...(property && { property, propertyName: `Farm ${property}` }) })
const list = async property => (await admin.get(`/api/media${property ? `?property=${property}` : ''}`)).body
const open = url => request(app).get(url).buffer(true).parse((res, cb) => { const p = []; res.on('data', d => p.push(d)).on('end', () => cb(null, Buffer.concat(p))) })

test('the same photo uploaded again is not stored again', async () => {
  const a = await photo(1)
  const one = (await upload('101', [['a.jpg', a]])).body
  assert.equal(one.urls.length, 1); assert.equal(one.files[0].url, one.urls[0])
  const count = s3.keys(B).length
  const r = await upload('101', [['other name.jpg', a]])
  assert.equal(r.status, 200); assert.deepEqual(r.body.urls, [])
  assert.equal(r.body.files[0].duplicate.url, one.urls[0]); assert.equal(r.body.files[0].duplicate.mine, true)
  assert.equal(s3.keys(B).length, count)
  // the website's own copy, downloaded and uploaded again
  const stored = (await open(one.urls[0])).body
  const back = (await upload('101', [['download.webp', stored, 'image/webp']])).body
  assert.equal(back.files[0].duplicate.url, one.urls[0])
  assert.equal(fs.readdirSync(uploadDir).length, 0, 'no temporary files left')
})

test('a photo uploaded before fingerprints were kept is recognised too', async () => {
  const a = await photo(2), url = (await upload('101', [['a.jpg', a]])).body.urls[0]
  await db.query('DELETE FROM photo_hashes')
  assert.equal((await upload('101', [['a.jpg', a]])).body.files[0].duplicate.url, url)
})

test('new, existing and repeated photos in one upload: each is answered in its place', async () => {
  const [a, b, c] = await Promise.all([photo(3), photo(4), photo(5)])
  const first = (await upload('101', [['a.jpg', a]])).body.urls[0]
  const r = (await upload('101', [['b.jpg', b], ['a.jpg', a], ['c.jpg', c], ['b again.jpg', b]])).body
  assert.equal(r.urls.length, 2)
  assert.deepEqual(r.files.map(f => f.url ?? f.duplicate.url), [r.urls[0], first, r.urls[1], r.urls[0]])
  assert.equal(r.files[3].repeated, true)
})

test('the same photo sent twice at the same moment is stored once', async () => {
  const a = await photo(6)
  const [x, y] = await Promise.all([upload('101', [['a.jpg', a]]), upload('101', [['a.jpg', a]])])
  assert.equal(x.body.urls.length + y.body.urls.length, 1)
})

test('put into S3 by hand: recognised on upload, listed, and usable', async () => {
  const a = await photo(7), key = 'Farm 101/My Photo #1 (é).JPG'
  s3.put(B, key, a)
  const up = (await upload('101', [['a.jpg', a]])).body
  assert.deepEqual(up.urls, [])
  assert.equal(up.files[0].duplicate.key, key); assert.equal(up.files[0].duplicate.byHand, true); assert.equal(up.files[0].duplicate.url, undefined)
  const item = (await list('101')).items.find(i => i.key === key)
  assert.equal(item.mine, true); assert.equal(item.place, 'Farm 101')
  const small = await admin.get(item.preview)
  assert.equal(small.status, 200); assert.equal(small.headers['content-type'], 'image/webp'); assert.match(small.headers['cache-control'], /private/)
  const r = await use(key, '101')
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.url, /^\/media\/101\/\d+-[0-9a-f]{12}\.webp$/)
  const shown = await open(r.body.url)
  assert.equal(shown.status, 200); assert.equal((await sharp(shown.body).metadata()).exif, undefined, 'camera data removed')
  assert.ok(s3.files.has(`${B}/${key}`), 'the original stays')
  const count = s3.keys(B).length
  assert.equal((await use(key, '101')).body.url, r.body.url, 'chosen again: the same photo')
  assert.equal((await upload('101', [['a.jpg', a]])).body.files[0].duplicate.url, r.body.url, 'uploaded again: the one already used comes first')
  assert.equal(s3.keys(B).length, count)
})

test('files S3 has no MD5 for (sent in parts) are compared by reading them', async () => {
  const a = await photo(8), other = Buffer.from(await photo(9))
  s3.put(B, 'big/a.jpg', a, { etag: 'd41d8cd98f00b204e9800998ecf8427e-3' })
  assert.equal((await upload('101', [['a.jpg', a]])).body.files[0].duplicate.key, 'big/a.jpg')
  s3.put(B, 'big/same size.jpg', Buffer.alloc(other.length, 1), { etag: 'x-2' })
  assert.equal((await upload('101', [['b.jpg', other]])).body.urls.length, 1, 'same size is not the same photo')
})

test('the same photo as another file (older version, other size, type or quality): asked about, never lost', async () => {
  // a real-looking picture: shapes and colours that differ from place to place
  const scene = (seed, w = 1500, h = 1000) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 150 100"><rect width="150" height="100" fill="#8ac"/>${
    Array.from({ length: 14 }, (_, i) => `<rect x="${(i * 37 * seed) % 130}" y="${(i * 23 * seed) % 80}" width="${15 + (i * 7 * seed) % 40}" height="${10 + (i * 11) % 30}" fill="rgb(${(i * 61 * seed) % 256},${(i * 97 + seed * 40) % 256},${(i * 29 * seed) % 256})"/>`).join('')}</svg>`))
  const png = await scene(3).png().toBuffer(), key = 'properties/303/1700000000000-aaaaaaaaaaaa.jpg'
  s3.put(B, key, await scene(3, 1200, 800).jpeg({ quality: 75 }).toBuffer()) // as an older version of the website stored it
  const ask = async (body, name, type) => (await upload('303', [[name, body, type]])).body
  for (const [name, body, type] of [['original.png', png, 'image/png'], ['whatsapp.jpg', await scene(3, 800, 533).jpeg({ quality: 45 }).toBuffer()], ['x.webp', await scene(3).webp({ quality: 60 }).toBuffer(), 'image/webp'],
    ['turned by the phone.jpg', await scene(3).rotate(270).withMetadata({ orientation: 6 }).jpeg().toBuffer()]]) {
    const count = s3.keys(B).length, r = await ask(body, name, type)
    assert.equal(r.files[0].alike, true, name); assert.equal(r.files[0].duplicate.key, key); assert.deepEqual(r.urls, []); assert.equal(s3.keys(B).length, count)
  }
  // other photos are other photos: another scene, a part of it, a mirror image
  for (const [n, x] of [['other', scene(5)], ['part', scene(3).extract({ left: 0, top: 0, width: 750, height: 500 })], ['mirrored', scene(3).flop()]]) assert.equal((await ask(await x.jpeg({ quality: 90 }).toBuffer(), `${n}.jpg`)).urls.length, 1, n)
  // “Upload as a new photo”, and from then on that one is surely the same
  const mine = (await admin.post('/api/upload').field('property', '303').field('anyway', '1').attach('files', png, { filename: 'o.png', contentType: 'image/png' })).body
  assert.equal(mine.urls.length, 1)
  const again = (await admin.post('/api/upload').field('property', '303').field('anyway', '1').attach('files', png, { filename: 'o.png', contentType: 'image/png' })).body
  assert.equal(again.files[0].duplicate.url, mine.urls[0]); assert.equal(again.files[0].alike, undefined, 'the same file is never stored twice')
  // a broken photo in S3 stops nothing; what is gone from S3 is not offered
  s3.put(B, 'broken.jpg', Buffer.from('not a photo')); assert.equal((await ask(await scene(7).jpeg().toBuffer(), 'n.jpg')).urls.length, 1)
  for (const k of s3.keys(B).filter(k => k.includes('303') || k.startsWith('Farm 303'))) s3.files.delete(`${B}/${k}`)
  assert.equal((await ask(png, 'o.png', 'image/png')).urls.length, 1)
  const { refreshLooks } = await import('../src/utils/mediaLibrary.js'); await refreshLooks()
  assert.equal((await db.query('SELECT count(*)::int n FROM photo_looks WHERE NOT (etag = ANY($1))', [s3.keys(B).map(k => s3.files.get(`${B}/${k}`).etag)])).rows[0].n, 0)
})

test("another property's photo: found, and the new property gets its own copy", async () => {
  const a = await photo(10), url = (await upload('101', [['a.jpg', a]])).body.urls[0]
  const d = (await upload('202', [['a.jpg', a]])).body.files[0].duplicate
  assert.equal(d.url, url); assert.equal(d.mine, false)
  const mine = (await use(d.key, '202')).body.url
  assert.match(mine, /^\/media\/202\//)
  assert.deepEqual((await open(mine)).body, (await open(url)).body, 'copied as it is, not compressed twice')
  assert.equal((await upload('202', [['a.jpg', a]])).body.files[0].duplicate.url, mine)
  assert.equal((await use(d.key, '202')).body.url, mine)
})

test('photos of the website itself (no property)', async () => {
  const a = await photo(11), url = (await upload('', [['slide.jpg', a]])).body.urls[0]
  assert.match(url, /^\/media\/site\//)
  const d = (await upload('', [['slide.jpg', a]])).body.files[0].duplicate
  assert.equal(d.url, url); assert.equal((await use(d.key)).body.url, url)
})

test('what cannot be used is refused with a reason', async () => {
  s3.put(B, 'x/iphone.heic', 'x'.repeat(50)); s3.put(B, 'x/fake.jpg', 'not a photo at all, really'); s3.put(B, '_backups/db.gz', 'secret'); s3.put(B, 'x/empty.jpg', '')
  s3.put(B, 'x/renamed.jpg', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic0000mif1')])); s3.put(B, '_originals/x.jpg', await photo(12))
  s3.put(B, 'x/png.jpg', await sharp(await photo(13)).png().toBuffer())
  const items = (await list('101')).items, keys = items.map(i => i.key)
  assert.match(items.find(i => i.key === 'x/iphone.heic').problem, /JPG/)
  for (const k of ['_backups/db.gz', 'x/empty.jpg', '_originals/x.jpg']) assert.ok(!keys.includes(k), k)
  for (const k of ['x/iphone.heic', 'x/fake.jpg', '_backups/db.gz', 'x/renamed.jpg', '_originals/x.jpg']) assert.equal((await use(k, '101')).status, 400, k)
  assert.equal((await use('x/gone.jpg', '101')).status, 404)
  assert.equal((await use('x/png.jpg', '101', 'someone-elses-bucket')).status, 400)
  assert.equal((await use('x/png.jpg', '../1')).status, 400)
  assert.equal((await use('x/png.jpg', '101')).status, 200, 'a PNG called .jpg is fine')
  for (const k of ['_backups/db.gz', 'x/fake.jpg', 'x/iphone.heic']) assert.equal((await admin.get('/api/media/preview').query({ bucket: B, key: k })).status, 404, k)
  assert.equal(fs.readdirSync(uploadDir).length, 0, 'no temporary files left')
})

test('only the admin panel may look or choose', async () => {
  assert.equal((await request(app).get('/api/media')).status, 401)
  assert.equal((await request(app).get('/api/media/preview').query({ bucket: B, key: 'big/a.jpg' })).status, 401)
  assert.equal((await request(app).post('/api/media/use').send({ bucket: B, key: 'big/a.jpg' })).status, 401)
})

test('cleanup: unused photos go, photos chosen again and files put there by hand stay', async () => {
  const [a, b] = await Promise.all([photo(20), photo(21)])
  const [ua, ub] = (await upload('101', [['a.jpg', a], ['b.jpg', b]])).body.urls
  await db.query(`UPDATE property_photos SET "uploadedAt" = $1`, [OLD])
  s3.put(B, 'site/logo by hand.png', 'x', { date: OLD }); s3.put(B, 'properties/5/IMG_1.jpg', 'x', { date: OLD })
  const item = (await list('101')).items.find(i => i.url === ua)
  assert.equal((await use(item.key, '101')).body.url, ua)
  const byHand = s3.keys(B).filter(k => !storage.isMediaFile(k.split('/').pop()))
  await storage.cleanupPropertyMedia('nothing is used')
  assert.equal((await open(ua)).status, 200, 'chosen again, not saved yet')
  assert.equal((await open(ub)).status, 404)
  assert.deepEqual(s3.keys(B).filter(k => !storage.isMediaFile(k.split('/').pop())), byHand)
  assert.equal((await upload('101', [['b.jpg', b]])).body.urls.length, 1, 'a deleted photo can be uploaded again')
  await db.query(`UPDATE media_holds SET until = $1`, [OLD])
  await storage.cleanupPropertyMedia('nothing is used')
  assert.equal((await open(ua)).status, 404, 'a day later it goes like any other')
})

test('a property never saved: its folder goes after a day, but not what was put there by hand', async () => {
  s3.put(B, 'Farm 303/DSC_1.jpg', await photo(30))
  const url = (await upload('303', [['a.jpg', await photo(31)]])).body.urls[0]
  await db.query(`UPDATE property_folders SET "createdAt" = $1 WHERE "propertyId" = '303'`, [OLD])
  await storage.syncPropertyFolders()
  assert.equal((await open(url)).status, 404)
  assert.ok(s3.files.has(`${B}/Farm 303/DSC_1.jpg`))
})

test('one bucket per property', async () => {
  const shared = env.s3
  env.s3 = { mode: 'per-property', bucketPrefix: 'tst', region: 'ap-south-1' }
  try {
    const a = await photo(40), b = await photo(41)
    assert.deepEqual((await list('7')).items, [], 'no bucket yet')
    const url = (await upload('7', [['a.jpg', a]])).body.urls[0]
    assert.equal((await upload('7', [['a.jpg', a]])).body.files[0].duplicate.url, url)
    s3.put('tst-property-7', 'IMG.jpg', b, { date: OLD })
    const d = (await upload('8', [['b.jpg', b]])).body.files[0].duplicate
    assert.equal(d.bucket, 'tst-property-7')
    assert.match((await use('IMG.jpg', '8', d.bucket)).body.url, /^\/media\/8\//)
    assert.match((await use('IMG.jpg', '', d.bucket)).body.url, /^\/uploads\//)
    await storage.cleanupPropertyMedia('')
    assert.ok(s3.files.has('tst-property-7/IMG.jpg'))
  } finally { env.s3 = shared }
})

test('without S3 everything works as before', async () => {
  const shared = env.s3
  env.s3 = null
  try {
    assert.deepEqual(await list('101'), { enabled: false, items: [] })
    const a = await photo(50)
    for (let k = 0; k < 2; k++) assert.match((await upload('101', [['a.jpg', a]])).body.urls[0], /^\/uploads\//)
    assert.equal((await use('x/png.jpg', '101')).status, 400)
  } finally { env.s3 = shared }
})
