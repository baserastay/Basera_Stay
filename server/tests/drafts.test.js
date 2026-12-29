// Draft Properties: saved while the admin types, never overwritten unseen, and their photos are never cleaned up.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { freshTestDb } from './testDb.js'
import { fakeS3 } from './fakeS3.js'

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-drafts-')), OLD = new Date(Date.now() - 3 * 86_400_000), U = '/api/v1/admin/property-drafts'
let s3, request, app, db, admin
before(async () => {
  s3 = await fakeS3(); s3.buckets.add('drafts-media')
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'd'.repeat(48), UPLOAD_DIR: uploadDir,
    S3_BUCKET_MODE: 'shared', S3_BUCKET: 'drafts-media', AWS_REGION: 'ap-south-1', AWS_ENDPOINT_URL: s3.url, AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test' })
  delete process.env.AWS_PROFILE
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); admin = request.agent(app)
  assert.equal((await admin.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
})
after(async () => { await db.disconnectDB(); await s3.close(); fs.rmSync(uploadDir, { recursive: true, force: true }) })

const data = (title, extra) => ({ d: { title, ...extra }, step: 2, cat: 0, seen: [0, 2], custom: '' })
const put = (id, body) => admin.put(`${U}/${id}`).send(body)
const list = async () => (await admin.get(U)).body.data

test('only admins; wrong requests are refused', async () => {
  for (const r of [request(app).get(U), request(app).post(`${U}/id`), request(app).put(`${U}/5`).send({ rev: 0, data: data('x') }), request(app).delete(`${U}/5`)]) assert.equal((await r).status, 401)
  assert.equal((await put('abc', { rev: 0, data: data('x') })).status, 400)
  assert.equal((await put('5', { rev: 0, data: 'text' })).status, 400)
  assert.deepEqual(await list(), [])
})

test('ids: nobody gets the same one twice', async () => {
  const ids = (await Promise.all([1, 2, 3, 4, 5].map(() => admin.post(`${U}/id`).send({})))).map(r => r.body.data.id)
  assert.equal(new Set(ids).size, 5)
  assert.ok(Number((await admin.get('/api/content')).body.nextPropertyId) > Math.max(...ids.map(Number)))
})

test('save, save again, conflict, replace, delete', async () => {
  let r = await put('50', { rev: 0, data: data('One') }); assert.equal(r.status, 200); assert.equal(r.body.data.rev, 1); assert.equal(r.body.data.createdBy, 'Admin')
  r = await put('50', { rev: 1, data: data('Two') }); assert.equal(r.body.data.rev, 2)
  r = await put('50', { rev: 1, data: data('Two') }); assert.equal(r.status, 200, 'the same sent twice'); assert.equal(r.body.data.rev, 2)
  assert.equal((await put('50', { rev: 1, data: data('Old window') })).status, 409)
  assert.equal((await put('50', { rev: 0, data: data('Other') })).status, 409)
  assert.equal((await list())[0].data.d.title, 'Two')
  r = await put('50', { rev: 1, data: data('Mine'), force: true }); assert.equal(r.body.data.rev, 3)
  assert.equal((await list())[0].data.step, 2)
  assert.equal((await admin.delete(`${U}/50`)).status, 204); assert.equal((await put('50', { rev: 3, data: data('x') })).status, 404); assert.deepEqual(await list(), [])
})

test('any text and a very long form can be saved', async () => {
  const text = 'सेक्टर \\u0000 \u0000 \ud83c "quote" 🎱'
  let r = await put('51', { rev: 0, data: data(text) }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.data.data.d.title, 'सेक्टर \\u0000  \ufffd "quote" 🎱')
  r = await put('51', { rev: 1, data: data('Long', { description: 'x'.repeat(600_000) }) }); assert.equal(r.status, 200)
  await admin.delete(`${U}/51`)
})

test('photos of a draft stay for as long as the draft does', async () => {
  const { runMediaCleanup } = await import('../src/utils/mediaCleanup.js')
  const body = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#246' } }).jpeg().toBuffer()
  const url = (await admin.post('/api/upload').field('property', '60').field('propertyName', 'Draft Farm').attach('files', body, { filename: 'a.jpg', contentType: 'image/jpeg' })).body.urls[0]
  assert.match(url, /^\/media\/60\//)
  await put('60', { rev: 0, data: data('Draft Farm', { images: [url] }) })
  await db.query('UPDATE property_folders SET "createdAt" = $1', [OLD]); await db.query('UPDATE property_photos SET "uploadedAt" = $1', [OLD])
  await runMediaCleanup(); assert.equal((await request(app).get(url)).status, 200, 'three days old, still in a draft')
  await admin.delete(`${U}/60`)
  await runMediaCleanup(); assert.equal((await request(app).get(url)).status, 404, 'the draft is deleted: its photos go')
})
