// Admin → Leads: sections and categories, follow-ups, files, website enquiries, visitors, reports.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { freshTestDb } from './testDb.js'

let request, app, db, a, S, today
const L = '/api/v1/admin/leads'
const day = n => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
let n = 0
const phone = () => `98${String(10_000_000 + ++n * 137).slice(0, 8)}`
const add = async (x = {}, status = 201) => { const r = await a.post(L).send({ source: 'whatsapp', category: 'new', name: `Lead ${n + 1}`, phone: phone(), ...x }); assert.equal(r.status, status, JSON.stringify(r.body)); return r.body.data ?? r.body.error }
const list = async q => { const r = await a.get(`${L}?limit=100&${q}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data }
const names = async q => (await list(q)).map(l => l.name).sort()
const get = async u => { const r = await a.get(L + u); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data }
const wipe = () => db.query('DELETE FROM leads')

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: crypto.randomBytes(24).toString('hex'), CORS_ORIGINS: 'http://site.test', SMTP_HOST: '', API_LIMIT: '100000' })
  ;({ default: request } = await import('supertest')); db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  ;({ SECTIONS: S } = await import('../src/modules/leads/lead.catalog.js')); today = (await import('../src/utils/dates.js')).indiaToday()
  await db.connectDB(process.env.DATABASE_URL); await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin One' })
  app = createApp(); a = request.agent(app); assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
})
after(() => db.disconnectDB())

test('only admins get in', async () => {
  for (const u of ['', '/options', '/report', '/visits']) assert.equal((await request(app).get(L + u)).status, 401)
  assert.equal((await request(app).post(L).send({})).status, 401)
})

test('every category of every section can be used, filtered and is counted', async () => {
  assert.deepEqual(Object.values(S).map(x => x.steps.length), [15, 18, 9, 11])
  for (const [source, x] of Object.entries(S)) {
    for (const s of x.steps) await add({ source, category: s.key, lostReason: s.stage === 'lost' && !s.reason ? 'Too far' : '' })
    for (const t of x.tags) await add({ source, tags: [t.key] })
    const { counts } = await get(`/summary?source=${source}`)
    for (const c of [...x.steps, ...x.tags, ...x.mixes]) assert.equal((await list(`source=${source}&category=${c.key}`)).length, counts[c.key], `${source} ${c.key}`)
    for (const c of x.steps.filter(s => s.key !== 'new')) assert.equal(counts[c.key], 1, `${source} ${c.key}`)
    assert.equal(counts.all, x.steps.length + x.tags.length)
  }
  assert.equal((await a.get(`${L}?source=whatsapp&category=call_missed`)).status, 400, 'a category of another section')
  assert.match(await add({ category: 'clicked_silent' }, 400), /WhatsApp Ads/); assert.match(await add({ tags: ['buyer'] }, 400), /does not belong/)
  assert.match(await add({ source: 'google', tags: ['call_missed', 'call_connected'] }, 400), /only one/)
  await wipe()
})

test('call leads: interested, follow-up pending and converted callers', async () => {
  await add({ source: 'google', name: 'C1', tags: ['call_connected'], category: 'interested' }); await add({ source: 'google', name: 'C2', tags: ['call_missed'], category: 'follow_up' }); await add({ source: 'google', name: 'C3', tags: ['call_connected'], category: 'converted' }); await add({ source: 'google', name: 'F1', tags: ['form_enquiry'], category: 'interested' })
  for (const [c, want] of [['call_all', ['C1', 'C2', 'C3']], ['call_interested', ['C1']], ['call_follow_up', ['C2']], ['call_converted', ['C3']], ['interested', ['C1', 'F1']]]) assert.deepEqual(await names(`source=google&category=${c}`), want, c)
  await wipe()
})

test('what is typed: cleaned, refused with a clear text, and nobody twice by accident', async () => {
  const l = await add({ name: '  Riya Sen ', phone: '+91 98765-43210', email: 'Riya@Site.Test', assignedTo: 'admin one', campaign: 'Diwali Pool' })
  assert.equal(l.name, 'Riya Sen'); assert.equal(l.phone, '9876543210'); assert.equal(l.email, 'riya@site.test'); assert.equal(l.assignedTo, 'Admin One', 'spelled like the account'); assert.equal(l.leadDate, today); assert.equal(l.nextFollowUp, today, 'a new lead is due today')
  for (const [x, text] of [[{ name: ' ' }, /name/], [{ phone: '12345' }, /contact number/], [{ phone: '0000000000' }, /contact number/], [{ phone: '' }, /contact number, WhatsApp/], [{ email: 'x' }, /email/], [{ priority: 'boiling' }, /./], [{ nextFollowUp: '2026-02-31' }, /follow-up date/], [{ category: 'lost' }, /reason/], [{ hacker: 1 }, /./], [{ category: '' }, /status/]]) assert.match(await add(x, 400), text, JSON.stringify(x))
  assert.match(await add({ source: 'instagram', phone: '09876543210' }, 409), /Riya Sen is already in WhatsApp Ads/); assert.match(await add({ whatsapp: '9876543210' }, 409), /already/); assert.match(await add({ email: 'riya@site.test' }, 409), /already/)
  assert.equal((await add({ phone: '9876543210', campaign: 'diwali pool', allowTwice: true })).campaign, 'Diwali Pool')
  await add({ source: 'instagram', phone: '', name: 'insta.only' }) // only an Instagram name is known
  for (const [q, k] of [['98765 43210', 2], ['%2B919876543210', 2], ['riya', 1], ['diwali', 2], ['100%25', 0]]) assert.equal((await list(`search=${q}`)).length, k, q)
  const o = await get('/options'); assert.deepEqual(o.campaigns, ['Diwali Pool']); assert.deepEqual(o.executives, ['Admin One'])
  await wipe()
})

test('changing a lead: stage, closing, reopening, reason, history', async () => {
  const l = await add(), patch = async (x, status = 200) => { const r = await a.patch(`${L}/${l.id}`).send(x); assert.equal(r.status, status, JSON.stringify(r.body)); return r.body.data ?? r.body.error }
  let r = await patch({ budget: '₹20,000 a night' }); assert.equal(r.category, 'new'); assert.equal(r.phone, l.phone, 'what is not sent stays'); assert.equal(r.nextFollowUp, today)
  r = await patch({ category: 'highly_interested' }); assert.equal(r.stage, 'interested'); assert.equal(r.priority, 'hot')
  r = await patch({ category: 'site_visit', visitDate: day(3) }); assert.ok(r.visitAt)
  assert.match(await patch({ category: 'lost' }, 400), /reason/)
  r = await patch({ category: 'lost', lostReason: 'Went elsewhere' }); assert.equal(r.nextFollowUp, ''); assert.equal(r.lostReason, 'Went elsewhere')
  r = await patch({ category: 'booking' }); assert.equal(r.stage, 'converted'); assert.ok(r.convertedAt); assert.equal(r.lostReason, ''); const at = r.convertedAt
  r = await patch({ category: 'converted' }); assert.equal(r.convertedAt, at, 'converted once')
  r = await patch({ category: 'follow_up', nextFollowUp: day(1), assignedTo: 'Neha' }); assert.equal(r.convertedAt, null); assert.ok(r.visitAt, 'the visit did happen')
  const e = (await get(`/${l.id}`)).events; assert.deepEqual(e.map(x => x.kind), ['assigned', 'change', 'change', 'change', 'change', 'change', 'change', 'created']); assert.equal(e[1].from, 'converted'); assert.equal(e[1].by, 'Admin One')
  // the reason of one category is not taken over by another
  const i = await add({ source: 'instagram', category: 'budget' }); assert.equal(i.lostReason, 'Budget Not Suitable'); assert.equal((await a.patch(`${L}/${i.id}`).send({ category: 'mismatch' })).body.data.lostReason, 'Requirement Not Matching'); assert.equal((await a.patch(`${L}/${i.id}`).send({ category: 'lost' })).status, 400)
  assert.equal((await a.delete(`${L}/${l.id}`)).status, 204); assert.equal((await a.get(`${L}/${l.id}`)).status, 404); assert.equal((await a.patch(`${L}/${l.id}`).send({ name: 'x' })).status, 404)
  await wipe()
})

test('follow-ups: an open lead always gets a next date; every list shows the right leads', async () => {
  const l = await add({ name: 'Fo' }), f = async (x, status = 201) => { const r = await a.post(`${L}/${l.id}/follow-ups`).send({ channel: 'call', note: 'Spoke', ...x }); assert.equal(r.status, status, JSON.stringify(r.body)); return r.body.data ?? r.body.error }
  assert.match(await f({}, 400), /next follow-up date/); assert.match(await f({ nextFollowUp: day(-1) }, 400), /past/); assert.match(await f({ note: '', nextFollowUp: day(1) }, 400), /what was said/)
  let r = await f({ nextFollowUp: day(2), category: 'interested', waitingFor: 'decision' }); assert.equal(r.lastFollowUp, today); assert.equal(r.nextFollowUp, day(2)); assert.deepEqual(await names('view=decision'), ['Fo'])
  r = await f({ category: 'lost', lostReason: 'No budget', note: 'Said no' }); assert.equal(r.nextFollowUp, ''); assert.equal(r.waitingFor, '')
  assert.equal((await get(`/${l.id}`)).events.filter(e => e.kind === 'follow_up').length, 2)
  await wipe()
  await add({ name: 'today' }); await add({ name: 'late hot', nextFollowUp: day(-2), priority: 'hot' }); await add({ name: 'later hot', nextFollowUp: day(5), priority: 'hot' }); await add({ name: 'silent', category: 'no_response', nextFollowUp: day(1) }); await add({ name: 'waits', waitingFor: 'customer', nextFollowUp: day(1) })
  await add({ name: 'visit', category: 'site_visit', nextFollowUp: day(1) }); await add({ name: 'deal', category: 'negotiation', nextFollowUp: day(1), waitingFor: 'decision' }); await add({ name: 'won', category: 'converted', priority: 'hot', nextFollowUp: day(-3) })
  const none = await add({ name: 'none hot', priority: 'hot' }); await a.patch(`${L}/${none.id}`).send({ nextFollowUp: '' })
  const want = { today: ['today'], overdue: ['late hot'], upcoming: ['deal', 'later hot', 'silent', 'visit', 'waits'], none: ['none hot'], hot: ['late hot', 'none hot'], waiting: ['silent', 'waits'], visit: ['visit'], negotiation: ['deal'], decision: ['deal'] }
  const q = await get('/queues')
  for (const [v, x] of Object.entries(want)) { assert.deepEqual(await names(`view=${v}`), x, v); assert.equal(q[v], x.length, v) }
  assert.equal(q.today + q.overdue + q.upcoming + q.none, 8, 'every open lead is in exactly one of the four date lists')
  await wipe()
})

test('files: added, already there, not readable', async () => {
  await add({ phone: '9811111111' })
  const send = async x => { const r = await a.post(`${L}/import`).send({ source: 'scraping', category: 'new', tags: ['unverified', 'owner'], campaign: 'List A', ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data }
  let r = await send({ rows: [{ name: 'Owner A', phone: 'p:+919822222222', budget: '2 Cr', leadDate: '2026-01-05' }, { name: 'Same', phone: '98222 22222' }, { name: 'Known', phone: '+91 98111 11111' }, { name: 'Broken', phone: '12' }, { phone: '9833333333', email: 'bad', campaign: 'list b' }, {}] })
  assert.equal(r.added, 3); assert.equal(r.duplicates, 2); assert.deepEqual(r.problems, [{ row: 5, error: 'No phone number or email' }])
  const [oa] = await list('search=Owner A'); assert.equal(oa.phone, '9822222222'); assert.deepEqual(oa.tags, ['unverified', 'owner']); assert.equal(oa.leadDate, '2026-01-05'); assert.equal(oa.nextFollowUp, ''); assert.equal(oa.campaign, 'List A')
  const [b] = await list('search=Broken'); assert.equal(b.category, 'invalid'); assert.match(b.requirements, /12/)
  const [no] = await list('search=9833333333'); assert.equal(no.name, '9833333333'); assert.match(no.requirements, /bad/); assert.equal(no.campaign, 'list b')
  r = await send({ source: 'whatsapp', tags: [], rows: [{ name: 'X', phone: '12' }] }); assert.equal(r.added, 0); assert.match(r.problems[0].error, /12/)
  assert.equal((await a.post(`${L}/import`).send({ source: 'scraping', category: 'nope', rows: [{}] })).status, 400)
  await wipe()
})

const form = async x => { const r = await request(app).post('/api/v1/enquiries').send({ name: 'Guest', source: 'contact', ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)) }
const visit = (x, status = 204) => request(app).post('/api/v1/visits').send(x).then(r => assert.equal(r.status, status, JSON.stringify(r.body)))
const id = () => crypto.randomBytes(12).toString('hex')

test('a website enquiry is a lead at once; the same person is not added again', async () => {
  await form({ name: 'Web', phone: '+91 9844444444', source: 'property', propertyId: '1', propertyTitle: 'Pool Farm', message: 'Please call me back' })
  let [l] = await list('source=google'); assert.deepEqual(l.tags, ['form_enquiry', 'form_property', 'form_specific', 'form_callback']); assert.equal(l.nextFollowUp, today); assert.equal(l.property, 'Pool Farm'); assert.equal(l.lastNote, null, 'the card shows what the guest wrote'); assert.match(l.requirements, /call me back/)
  await a.post(`${L}/${l.id}/follow-ups`).send({ channel: 'call', note: 'ok', nextFollowUp: day(9) })
  await form({ name: 'Web again', phone: '9844444444', message: 'Any news?' }); assert.equal((await list('')).length, 1)
  l = await get(`/${l.id}`); assert.equal(l.nextFollowUp, today, 'due again'); assert.equal(l.events[0].kind, 'enquiry'); assert.equal(l.events[0].note, 'Any news?')
  // a closed lead: a new enquiry is a new chance
  await a.patch(`${L}/${l.id}`).send({ category: 'converted' }); await form({ name: 'Web third', phone: '9844444444', message: 'Once more' }); assert.equal((await list('')).length, 2)
  await a.delete(`${L}/${l.id}`); assert.equal((await get('/options')).oldEnquiries, 0, 'a deleted lead is not offered again')
  await wipe(); await db.query('DELETE FROM enquiries')
})

test('enquiries from before: brought in once, closed ones not', async () => {
  for (const [name, status] of [['Old new', 'new'], ['Old contacted', 'contacted'], ['Old closed', 'closed']]) await db.query('INSERT INTO enquiries (id, name, phone, status, "createdAt") VALUES ($1, $2, $3, $4, $5)', [id(), name, phone(), status, '2026-03-01T06:00:00Z'])
  assert.equal((await get('/options')).oldEnquiries, 2); assert.equal((await a.post(`${L}/from-enquiries`).send({})).body.data.added, 2)
  assert.deepEqual(await names('source=google&category=contacted'), ['Old contacted']); assert.equal((await list(''))[0].leadDate, '2026-03-01'); assert.equal((await get('/queues')).none, 2)
  assert.equal((await a.post(`${L}/from-enquiries`).send({})).body.data.added, 0); await wipe()
})

test('visitors: counted without personal data; the ad they came from follows them into the lead', async () => {
  const [v1, v2, v3, v4] = [id(), id(), id(), id()]
  await visit({ visit: v1 }); await visit({ visit: v2, page: '/farmhouse/a' }); await visit({ visit: v2, page: '/farmhouse/a' }); await visit({ visit: v3, page: '/farmhouse/a' }); await visit({ visit: v3, page: '/hotel/b' }); await visit({ visit: v3, clicked: 'whatsapp' }); await visit({ visit: v3, clicked: 'contact' })
  await visit({ visit: v4, from: 'instagram', campaign: 'Reel 1' }); await visit({ visit: v4, page: '/farmhouse/a' })
  assert.deepEqual((await get('/summary?source=google')).visitors, { visited: 4, one_property: 3, many_properties: 1, clicked: 1, retarget: 1 })
  for (const c of (await get('/options')).visitors) assert.ok((await get(`/visits?category=${c.key}`)).length, c.key)
  const [x] = await get('/visits?category=clicked'); assert.equal(x.clicked, 'whatsapp', 'the stronger click is kept'); assert.deepEqual(x.pages, ['/farmhouse/a', '/hotel/b'])
  await form({ name: 'From Insta', phone: '9855555555', visit: v4 }); const [l] = await list('source=instagram'); assert.equal(l.campaign, 'Reel 1'); assert.equal((await get('/summary?source=google')).visitors.visited, 3)
  await form({ name: 'Junk visit', phone: '9866666666', visit: { a: 1 } }); assert.equal((await list('source=google')).length, 1, 'a broken visit never stops the form')
  for (const bad of [{}, { visit: 'x' }, { visit: v1, page: 'https://x.test' }, { visit: v1, page: '/admin' }, { visit: v1, name: 'x' }]) await visit(bad, 400)
  assert.equal((await a.post('/api/v1/visits').send({ visit: id() })).status, 204); assert.equal((await db.query('SELECT 1 FROM lead_visits')).rowCount, 4, 'the team is not counted')
  await wipe()
})

test('report: sources, people, campaigns, dates', async () => {
  const w = await add({ campaign: 'C1', assignedTo: 'Neha', leadDate: '2026-01-10', category: 'converted', priority: 'hot' }); await add({ campaign: 'C1', assignedTo: 'Neha', leadDate: '2026-01-11', category: 'site_visit' }); await add({ source: 'google', leadDate: '2026-02-01', category: 'not_interested', priority: 'cold' }); await add({ source: 'instagram', category: 'budget', assignedTo: 'Ravi' })
  const f = await add({ source: 'scraping', assignedTo: 'Ravi' }); await a.post(`${L}/${f.id}/follow-ups`).send({ channel: 'whatsapp', note: 'Sent photos', nextFollowUp: today })
  let r = await get('/report'); assert.deepEqual([r.total.total, r.total.new, r.total.interested, r.total.notInterested, r.total.hot, r.total.warm, r.total.cold, r.total.visits, r.total.converted, r.total.lost, r.total.followUps, r.total.pending], [5, 1, 2, 1, 1, 3, 1, 1, 1, 1, 1, 2])
  assert.deepEqual(r.sources.map(s => [s.source, s.total, s.converted]), [['whatsapp', 2, 1], ['instagram', 1, 0], ['google', 1, 0], ['scraping', 1, 0]]); assert.deepEqual(r.people.map(p => [p.name, p.total, p.converted, p.followUps]), [['Neha', 2, 1, 0], ['Ravi', 2, 0, 1], ['', 1, 0, 0]]); assert.deepEqual(r.campaigns.map(c => [c.campaign, c.total, c.converted]), [['C1', 2, 1]])
  r = await get('/report?from=2026-01-01&to=2026-01-31'); assert.equal(r.total.total, 2); assert.equal(r.total.followUps, 0); assert.equal((await a.get(`${L}/report?from=2026-02-01&to=2026-01-01`)).status, 400)
  assert.ok(w.id)
})
