// Guest IDs → Google Drive: the real Google script (google-drive/Code.gs) runs here on a pretend Drive.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import sharp from 'sharp'
import { freshTestDb } from './testDb.js'

const KEY = 'k'.repeat(40)
let request, app, db, a, pid, web, sync, service
let items, access, broken, onSave, n = 0
const live = parent => [...items.values()].filter(x => x.parent === parent && !x.gone)
const photos = id => live(id).filter(x => x.mime === 'image/jpeg'), pdfs = id => live(id).filter(x => x.mime === 'application/pdf')
const list = l => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] } }
const wrap = x => ({
  getId: () => x.id, getName: () => x.name, setName: v => { x.name = v }, getDescription: () => x.desc ?? null, setDescription: v => { x.desc = v }, isTrashed: () => !!x.gone, setTrashed: v => { x.gone = v },
  getParents: () => list(x.parent ? [wrap(items.get(x.parent))] : []), getSharingAccess: () => access,
  getFolders: () => list(live(x.id).filter(y => y.kind === 'folder').map(wrap)), getFiles: () => list(live(x.id).filter(y => y.kind === 'file').map(wrap)),
  createFolder: name => add({ name, kind: 'folder', parent: x.id }), createFile: b => add({ name: b.name, kind: 'file', parent: x.id, data: b.data, mime: b.mime }),
})
const add = x => { x.id ??= `d${++n}`; items.set(x.id, x); return wrap(x) }
const byId = id => { const x = items.get(id); if (!x) throw new Error('Not found'); return wrap(x) }
const script = vm.createContext({
  DriveApp: { Access: { PRIVATE: 'PRIVATE' }, getFolderById: byId, getFileById: byId }, Logger: { log() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) },
  Utilities: { base64Decode: s => Buffer.from(s, 'base64'), newBlob: (data, mime, name) => ({ data, mime, name }) },
})
vm.runInContext(fs.readFileSync(new URL('../google-drive/Code.gs', import.meta.url), 'utf8').replace('__FOLDER_ID__', 'root').replace('__KEY__', KEY), script)

const day = k => new Date(Date.now() + 5.5 * 3_600_000 + k * 86_400_000).toISOString().slice(0, 10)
const body = x => ({ allowOverlap: true, propertyId: pid, bookingDate: day(-1), guestName: 'Satyam', phone: '9876543210', email: 'x@example.test', checkIn: '2030-12-10', checkInTime: '13:00', checkOut: '2030-12-11', checkOutTime: '11:00', visitors: 2, staying: 2, aadhaar: '123456789012', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'w', wifiPassword: 'p', caretakerName: 'c', caretakerPhone: '9876543211', rules: ['No smoking'], notes: '', ...x })
const make = async x => { const r = await a.post('/api/v1/admin/bookings').send(body(x)); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
const see = async id => (await a.get(`/api/v1/admin/bookings/${id}`)).body.data
const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#a33' } }).jpeg().toBuffer()
const send = async (b, name = 'Asha', back = true) => { const r = request(app).post(`/api/v1/bookings/ids/${b.links.ids.split('/').pop()}`).field({ name, phone: '9876543210', idType: 'Aadhaar', consent: 'yes' }).attach('front', photo, 'a.jpg'); if (back) r.attach('back', photo, 'b.jpg'); assert.equal((await r).status, 201); await sync() }
const left = async () => Number((await db.query('SELECT count(*) FROM booking_guest_ids WHERE front IS NOT NULL AND "driveFront" IS NULL')).rows[0].count)

before(async () => {
  web = http.createServer()
  // like Google: the answer is behind a redirect
  web.on('request', (q, s) => { if (q.method === 'GET') return s.end(web.answer); let t = ''; q.on('data', d => { t += d }); q.on('end', async () => {
    if (broken) return s.end('<html>Sign in</html>')
    web.answer = script.doPost({ postData: { contents: t } })
    if (JSON.parse(t).action === 'save') await onSave?.()
    s.writeHead(302, { location: '/answer' }); s.end()
  }) })
  await new Promise(r => web.listen(0, '127.0.0.1', r))
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: await freshTestDb(), JWT_SECRET: 'b'.repeat(48), UPLOAD_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'fs-drive-')), CORS_ORIGINS: 'http://site.test', GOOGLE_DRIVE_SCRIPT_URL: `http://127.0.0.1:${web.address().port}/exec`, GOOGLE_DRIVE_SCRIPT_KEY: KEY })
  ;({ default: request } = await import('supertest'))
  db = await import('../src/config/db.js')
  const { createApp } = await import('../src/app.js'), { ensureAdmin } = await import('../src/scripts/ensureAdmin.js')
  await db.connectDB(process.env.DATABASE_URL)
  await ensureAdmin({ email: 'admin@test.com', username: 'admin', password: 'Admin12345', name: 'Admin' })
  app = createApp(); a = request.agent(app)
  assert.equal((await a.post('/api/admin/login').send({ username: 'admin', password: 'Admin12345' })).status, 200)
  const p = await a.post('/api/v1/admin/properties').send({ title: 'Hero Farm', location: 'Gurgaon', price: '₹1' })
  assert.equal(p.status, 201, JSON.stringify(p.body)); pid = p.body.data.id
  ;({ syncDrive: sync } = await import('../src/modules/bookings/drive.js')); ({ bookingService: service } = await import('../src/modules/bookings/booking.service.js'))
})
after(async () => { await sync?.(); web.close(); web.closeAllConnections(); await db?.disconnectDB() })
beforeEach(async () => { await db.query('DELETE FROM bookings'); await db.query('DELETE FROM drive_deletes'); items = new Map(); add({ id: 'root', name: "Client ID's", kind: 'folder' }); access = 'PRIVATE'; broken = false; onSave = null })

test('one folder per booking with the ID and name; photos stay in the panel too', async () => {
  const b = await make()
  await send(b); await send(b, 'Ravi / Kumar', false)
  const [f, more] = live('root'); assert.equal(more, undefined); assert.match(f.name, /^FM001-DEC-\d{3} _Satyam$/); assert.equal(f.name, `${b.ref} _Satyam`)
  assert.deepEqual(photos(f.id).map(x => x.name), ['Asha - Aadhaar - front.jpg', 'Asha - Aadhaar - back.jpg', 'Ravi Kumar - Aadhaar - front.jpg'])
  assert.equal((await sharp(photos(f.id)[0].data).metadata()).format, 'jpeg'); assert.equal(await left(), 0)
  const seen = (await see(b.id)).guestIds; assert.ok(seen.every(g => g.hasPhotos && g.front), 'in Drive and still shown in the admin panel'); assert.equal((await a.get(`/api/v1/admin/bookings/${b.id}/ids/${seen[0].id}/back`)).status, 200); const n = photos(f.id).length; await sync(); assert.equal(photos(f.id).length, n, 'sent once')
  const d = await see(b.id); assert.equal(d.drive.folder, `https://drive.google.com/drive/folders/${f.id}`); assert.equal(d.drive.problem, ''); assert.match(d.guestIds[0].back, /file\/d\/d\d+\/view$/); assert.equal(d.guestIds[1].back, ''); assert.ok(!('driveFolderId' in d))
  await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ guestName: 'Satyam Raj' })); await sync(); assert.equal(f.name, `${b.ref} _Satyam Raj`)
})

test('open folder, wrong answer or no answer: the ID waits, then goes once', async () => {
  access = 'ANYONE_WITH_LINK'; const b = await make(); await send(b)
  assert.equal(live('root').length, 0); assert.equal(await left(), 1); assert.match((await see(b.id)).drive.problem, /Restricted/)
  assert.equal((await a.get(`/api/v1/admin/bookings/${b.id}/ids/${(await see(b.id)).guestIds[0].id}/front`)).status, 200)
  access = 'PRIVATE'; broken = true; await sync(); assert.match((await see(b.id)).drive.problem, /did not answer/)
  // saved in Drive, but the answer was lost
  broken = false; onSave = () => { web.answer = '<html>'; onSave = null }; await sync(); assert.equal(await left(), 1)
  await sync(); assert.equal(await left(), 0); assert.equal(live('root').length, 1); assert.equal(photos(live('root')[0].id).length, 2); assert.equal((await see(b.id)).drive.problem, '')
})

test('folder is deleted 30 days after check-out, not earlier; delete ID and delete booking reach Drive', async () => {
  const at = async (k, name) => { const b = await make({ guestName: name }); await send(b); await db.query(`UPDATE bookings SET "checkIn" = $2, "checkOut" = $2, "updatedAt" = now() - interval '2 days' WHERE id = $1`, [b.id, day(-k)]); return b }
  const [old, recent] = [await at(30, 'Old'), await at(29, 'Recent')]
  // Drive down at that moment: deleted at the next try
  broken = true; assert.equal(await service.purgeOldPhotos(), 1); assert.equal(live('root').length, 2)
  broken = false; assert.equal(await service.purgeOldPhotos(), 0); assert.deepEqual(live('root').map(x => x.name), [`${recent.ref} _Recent`])
  const o = await see(old.id); assert.equal(o.guestName, 'Old'); assert.deepEqual([o.guestIds[0].name, o.guestIds[0].front, o.guestIds[0].hasPhotos, o.drive.folder], ['Asha', '', false, ''])
  const f = live('root')[0], g = (await see(recent.id)).guestIds[0]
  await a.delete(`/api/v1/admin/bookings/${recent.id}/ids/${g.id}`); await sync(); assert.equal(photos(f.id).length, 0)
  await a.delete(`/api/v1/admin/bookings/${recent.id}`); await sync(); assert.equal(live('root').length, 0)
})

test('the booking PDF is in the same folder, one copy, always the latest', async () => {
  const b = await make(); await sync(); const [f] = live('root'); assert.equal(live('root').length, 1); assert.equal(f.name, `${b.ref} _Satyam`)
  const one = () => { const l = pdfs(f.id); assert.equal(l.length, 1); assert.equal(l[0].data.subarray(0, 5).toString(), '%PDF-'); assert.equal(l[0].name, `Basera-Booking-${b.ref}.pdf`); return l[0].id }
  let last = one(); await sync(); assert.equal(one(), last, 'nothing changed: not sent again')
  const changed = async what => { await sync(); const id = one(); assert.notEqual(id, last, what); last = id }
  const paid = await a.post(`/api/v1/admin/bookings/${b.id}/payments`).send({ amount: 1000, date: day(0), mode: 'UPI' }); assert.ok(paid.status < 300, JSON.stringify(paid.body)); await changed('payment')
  assert.equal((await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ finalAmount: 25000 }))).status, 200); await changed('edit')
  await send(b); assert.equal(one(), last); assert.equal(photos(f.id).length, 2); assert.equal(live('root').length, 1)
  assert.equal((await a.put(`/api/v1/admin/bookings/${b.id}`).send(body({ status: 'cancelled' }))).status, 200); await changed('cancelled')
  // new farm design: once, the PDF is made again
  const { renewFarmPdfs } = await import('../src/modules/bookings/drive.js'); await renewFarmPdfs(); await changed('new design'); await renewFarmPdfs(); await sync(); assert.equal(one(), last)
  await a.delete(`/api/v1/admin/bookings/${b.id}`); await sync(); assert.equal(live('root').length, 0)
  // stays that ended long ago get no folder; a cancelled one without a folder neither
  broken = true; const old = await make(); await make({ status: 'cancelled' }); await sync(); await db.query(`UPDATE bookings SET "checkIn" = $2, "checkOut" = $2 WHERE id = $1`, [old.id, day(-30)])
  broken = false; await sync(); assert.equal(live('root').length, 0)
})

test('an older Google script: photos still go, the admin is told to update it', async () => {
  vm.runInContext('var keep = ACTIONS.put; delete ACTIONS.put', script)
  try { const b = await make(); await send(b); assert.equal(await left(), 0); assert.match((await see(b.id)).drive.problem, /older version/) } finally { vm.runInContext('ACTIONS.put = keep', script) }
})

test('booking deleted while its photo is being sent; wrong key; folders elsewhere are never touched', async () => {
  const b = await make(); await sync(); onSave = async () => { onSave = null; await db.query('DELETE FROM bookings WHERE id = $1', [b.id]) }
  await send(b); await sync(); assert.equal(live('root').length, 0)
  add({ id: 'mine', name: 'Family photos', kind: 'folder' })
  const call = d => JSON.parse(script.doPost({ postData: { contents: JSON.stringify(d) } }))
  assert.equal(call({ key: 'x', action: 'check' }).error, 'key'); assert.equal(call({ action: 'remove', kind: 'folder', id: 'mine' }).error, 'key')
  for (const id of ['mine', 'root']) assert.equal(call({ key: KEY, action: 'remove', kind: 'folder', id }).error, 'outside')
  assert.ok(!items.get('mine').gone && !items.get('root').gone)
})
