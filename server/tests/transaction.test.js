// Full-site saves run inside one PostgreSQL transaction: a failing save changes nothing.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshTestDb } from './testDb.js'

let request, app, disconnectDB
before(async () => {
  const dbUrl = await freshTestDb()
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: dbUrl, JWT_SECRET: 'y'.repeat(48), UPLOAD_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'fs-rs-')) })
  ;({ default: request } = await import('supertest'))
  const db = await import('../src/config/db.js')
  const { connectDB } = db
  disconnectDB = db.disconnectDB
  const { createApp } = await import('../src/app.js')
  const { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'a@rs.com', username: 'admin', password: 'Admin12345', name: 'A' })
  app = createApp()
})
after(async () => { await disconnectDB() })

const base = () => ({
  hero: { title: 'T', slides: [] }, trustedBy: { title: '', reels: [] }, reviews: { title: 'R', items: [] },
  properties: [{ id: '1', title: 'One' }, { id: '2', title: 'Two' }],
})

test('save runs in a transaction; a failing save changes nothing', async () => {
  const a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
  let r = await a.put('/api/content').send({ ...base(), version: (await a.get('/api/content')).body.version }); assert.equal(r.status, 200, JSON.stringify(r.body))
  const v1 = r.body.version
  const backups = async () => (await a.get('/api/v1/admin/backups')).body.data
  assert.equal((await backups()).length, 1, 'B1d: the backup is written inside the transaction (transaction path)')

  // Force the property write to fail AFTER settings were written inside the transaction
  const { propertyRepository } = await import('../src/modules/properties/property.repository.js')
  const orig = propertyRepository.replaceAll
  propertyRepository.replaceAll = async () => { throw new Error('simulated failure') }
  r = await a.put('/api/content').send({ ...base(), version: v1, hero: { title: 'SHOULD NOT STICK', slides: [] }, properties: [{ id: '1', title: 'One' }] })
  propertyRepository.replaceAll = orig
  assert.equal(r.status, 500)

  const now = (await a.get('/api/content')).body
  assert.equal(now.hero.title, 'T', 'settings rolled back')
  assert.equal(now.properties.length, 2, 'properties untouched')
  assert.equal(now.version, v1, 'version not bumped')
  assert.equal((await backups()).length, 1, 'B1d: no backup left behind by the failed save')
  r = await a.put('/api/content').send({ ...now, hero: { ...now.hero, title: 'OK' } }); assert.equal(r.status, 200)
  // B1a + B1d: a save without property '2' moves it to Recovery; restoring the backup brings it back live
  r = await a.put('/api/content').send({ ...now, version: r.body.version, properties: [{ id: '1', title: 'One' }] }); assert.equal(r.status, 200)
  let c = (await a.get('/api/content')).body
  assert.deepEqual([c.properties.map(p => p.id), c.trash.map(p => p.id)], [['1'], ['2']])
  r = await a.post(`/api/v1/admin/backups/${(await backups())[0].id}/restore`); assert.equal(r.status, 200, JSON.stringify(r.body))
  c = (await a.get('/api/content')).body
  assert.deepEqual([c.properties.map(p => p.id), c.trash.map(p => p.id)], [['1', '2'], []])
})
