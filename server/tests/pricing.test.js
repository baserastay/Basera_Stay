// Admin → Pricing: the numbers are stored with the property, checked, and reach the website.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { freshTestDb } from './testDb.js'

let a, request, app, disconnectDB
const PR = '/api/v1/admin/properties', P = { mode: 'night', price: 10000, weekendPrice: 15000, included: 10, extraPerson: 500, minGuests: 0, weekendDays: [5, 6] }
before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'b'.repeat(48), CORS_ORIGINS: 'http://site.test' })
  ;({ default: request } = await import('supertest'))
  const db = await import('../src/config/db.js'); disconnectDB = db.disconnectDB
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
})
after(() => disconnectDB())
const make = async x => { const r = await a.post(PR).send({ location: 'Gurgaon', price: '₹1', ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data }
const open = async id => (await request(app).get('/api/content')).body.properties.find(p => p.id === id)

test('stored, shown to visitors, kept by another change and by a full save, and can be removed', async () => {
  const p = await make({ title: 'Price Farm' })
  assert.ok(!('pricing' in p), 'not set: not sent')
  assert.equal((await a.patch(`${PR}/${p.id}`).send({ pricing: P })).status, 200)
  assert.deepEqual((await open(p.id)).pricing, P)
  await a.patch(`${PR}/${p.id}`).send({ location: 'Noida' }); assert.deepEqual((await open(p.id)).pricing, P)
  const c = (await a.get('/api/content')).body, mine = c.properties.find(x => x.id === p.id)
  assert.deepEqual(mine.pricing, P); mine.pricing = { ...P, mode: 'person', price: 1500, minGuests: 8 }
  const s = await a.put('/api/content').send(c); assert.equal(s.status, 200, JSON.stringify(s.body))
  assert.deepEqual((await open(p.id)).pricing, mine.pricing)
  await a.patch(`${PR}/${p.id}`).send({ pricing: null }); assert.ok(!('pricing' in await open(p.id)))
})

test('price per number of guests and prices of single dates', async () => {
  const p = await make({ title: 'Guests Farm' }), G = { ...P, mode: 'guests', tiers: [{ guests: 9, price: 23999, weekendPrice: 0 }, { guests: 1, price: 4999, weekendPrice: 5999 }], dates: { '2035-01-01': { 0: 100, 9: 30000 } } }
  assert.equal((await a.patch(`${PR}/${p.id}`).send({ pricing: G })).status, 200)
  const got = (await open(p.id)).pricing; assert.deepEqual(got.tiers.map(t => t.guests), [1, 9]); assert.deepEqual(got.dates, G.dates)
  for (const x of [{ tiers: [G.tiers[0], G.tiers[0]] }, { tiers: [{ guests: 0, price: 1 }] }, { dates: { '2035-02-30': { 0: 1 } } }, { dates: { '2035-01-01': { 0: 1.5 } } }, { dates: { '2035-01-01': { x: 5 } } }]) assert.equal((await a.patch(`${PR}/${p.id}`).send({ pricing: { ...G, ...x } })).status, 400, JSON.stringify(x))
  const room = { name: 'Deluxe', price: 3000, count: 2, guests: 3, dates: { '2035-01-01': 5000 }, oneDates: { '2035-01-01': 4500 }, extraDates: { '2035-01-02': 900 } }, h = await make({ title: 'Date Hotel', propertyType: 'tag:hotel', roomTypes: [room] })
  const saved = (await open(h.id)).roomTypes[0]; assert.deepEqual([saved.dates, saved.oneDates, saved.extraDates], [room.dates, room.oneDates, room.extraDates])
  assert.equal((await a.patch(`${PR}/${h.id}`).send({ roomTypes: [{ ...room, extraDates: { '2035-01-02': -5 } }] })).status, 400)
})

test('hotel rooms: weekend price, guests included and extra guest', async () => {
  const room = { name: 'Deluxe', price: 3000, count: 2, guests: 3 }
  const h = await make({ title: 'Price Hotel', propertyType: 'tag:hotel', roomTypes: [{ ...room, weekendPrice: 4000, included: 2, extraPerson: 700 }, { ...room, name: 'Plain' }] })
  const [d, plain] = (await open(h.id)).roomTypes
  assert.deepEqual([d.weekendPrice, d.included, d.extraPerson], [4000, 2, 700]); assert.ok(!('weekendPrice' in plain))
  // a price for 1 guest
  const o = await make({ title: 'Occupancy Hotel', propertyType: 'tag:hotel', roomTypes: [{ ...room, onePrice: 2600, oneWeekend: 3500 }, { ...room, name: 'Plain' }] })
  const [q, none] = (await open(o.id)).roomTypes
  assert.deepEqual([q.onePrice, q.oneWeekend, 'onePrice' in none], [2600, 3500, false])
})

test('wrong numbers and visitors are refused', async () => {
  const p = await make({ title: 'Wrong Farm' })
  for (const x of [{ price: -1 }, { price: 10.5 }, { price: 'abc' }, { mode: 'week' }, { weekendDays: [7] }, { other: 1 }]) assert.equal((await a.patch(`${PR}/${p.id}`).send({ pricing: { ...P, ...x } })).status, 400, JSON.stringify(x))
  assert.equal((await request(app).patch(`${PR}/${p.id}`).send({ pricing: P })).status, 401)
})
