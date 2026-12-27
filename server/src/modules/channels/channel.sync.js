// Keeps the booking sites and the bookings here the same. The bookings and the dates blocked by hand in this database are the only truth:
// how many rooms are free is always worked out from them again, never added up or down, so nothing can drift apart or open a taken date.
//   out: change saved → sync_logs row (channel.log.js) → plan() → push() for each connected property on its own → retried until taken
//   in:  pullChannex() / pullCalendar() → saved as online booking → the same way out to all other sites
import { isId, lockDates, newId, q, query, tx } from '../../config/db.js'
import { dropCache } from '../../utils/redis.js'
import { indiaToday, isValidDate } from '../../utils/dates.js'
import { enqueue, queueOn } from '../../utils/jobs.js'
import { open } from '../../utils/secretBox.js'
import { sendOwnerText } from '../../utils/whatsapp.js'
import { propertyRepository } from '../properties/property.repository.js'
import { activeBookings, nightsOf, roomsBooked, takenNights, wholePlace } from '../bookings/booking.dates.js'
import { cameFrom, channelByCode, channelOf, extIdOf, platformName, siteLabel } from './channel.catalog.js'
import * as channex from './channel.channex.js'
import * as mytravaly from './channel.mytravaly.js'
import { airbnbCode, fetchCalendar, isReservation, nextDay, runsOf, writeCalendar } from './channel.ical.js'
import { ChannelError, markLogs, noteBooking, noteIncoming, tellSites, waitingLogs } from './channel.log.js'

const DAYS = 500 // how far ahead free rooms are sent (Channex keeps 500 days)

const err = e => String(e?.message ?? e)

export async function account(provider) {
  const a = (await query('SELECT * FROM channel_accounts WHERE provider = $1', [provider])).rows[0]
  if (!a) return null
  try { return { ...a, ...a.config, ...JSON.parse(open(a.secret).toString('utf8')) } }
  catch { throw new ChannelError('The saved key can no longer be read (ID_ENCRYPTION_KEY was changed). Connect the account again.', { final: true }) }
}
export const linkById = async id => (isId(id) ? (await query('SELECT * FROM channel_links WHERE id = $1', [id])).rows[0] : null) ?? null

/** Tells the owner once per problem, not on every try */
async function alertOwner(linkIds, text) {
  const r = await query(`UPDATE channel_links SET "alertedAt" = now() WHERE id = ANY($1) AND "alertedAt" IS NULL`, [linkIds])
  if (r.rowCount) warnOwner(text)
}
const warnOwner = text => sendOwnerText(`*Basera Stays, Channel Manager*\n${text}`).catch(e => console.warn('WhatsApp alert failed:', err(e)))

// ---- how many rooms are free ----
/** { '2026-12-31': 0, … } for one property or room category. Throws when it cannot be known */
export function freeRooms(link, p, bookings, from, days) {
  if (!p) throw new ChannelError('This property was deleted here', { final: true })
  const hand = new Set(p.bookedDates ?? []), out = {}
  if (wholePlace(p)) {
    const taken = new Set(bookings.filter(b => b.propertyId === p.publicId).flatMap(takenNights))
    for (let i = 0, d = from; i < days; i++, d = nextDay(d)) out[d] = hand.has(d) || taken.has(d) ? 0 : 1
    return out
  }
  const r = (p.roomTypes ?? []).find(x => x.name === link.room)
  if (!r) throw new ChannelError(`The room category “${link.room || '?'}” no longer exists here. Connect it again.`, { final: true })
  if (!(r.count > 0)) throw new ChannelError(`Enter the number of rooms of “${r.name}” in the property first`, { final: true })
  const booked = roomsBooked(bookings, p.publicId, r.name), blocked = new Set(r.bookedDates ?? [])
  for (let i = 0, d = from; i < days; i++, d = nextDay(d)) out[d] = hand.has(d) || blocked.has(d) ? 0 : Math.max(0, r.count - (booked[d] ?? 0))
  return out
}
/** Only what is different from what the service has, as date ranges */
function changes(link, now) {
  const out = []
  for (const [d, free] of Object.entries(now)) {
    if (link.pushed[d] === free) continue
    const last = out.at(-1)
    if (last?.free === free && nextDay(last.to) === d) last.to = d; else out.push({ room: link.remoteRoom, from: d, to: d, free })
  }
  return out
}

// ---- out ----
const RETRY = { retries: 5, backoffMs: 30_000 } // 30 s, 1, 2, 4, 8 min; after that check() asks again every 15 minutes
export const PUSH_RETRY = RETRY
const pushOne = (g, delayMs = 0) => enqueue('channel-push', { provider: g.provider, remoteProperty: g.remoteProperty }, { unique: `channel-push:${g.provider}:${g.remoteProperty}`, delayMs })
const groups = async () => (await query(`SELECT DISTINCT l.provider, l."remoteProperty" FROM channel_links l JOIN channel_accounts a ON a.provider = l.provider`)).rows
/** One job per connected property: a problem with one never holds up the others */
export async function plan() { for (const g of await groups()) await pushOne(g) }

export async function push({ provider, remoteProperty }, { last = true } = {}) {
  const links = (await query('SELECT * FROM channel_links WHERE provider = $1 AND "remoteProperty" = $2', [provider, remoteProperty])).rows
  if (!links.length) return { nothing: true }
  await query('UPDATE channel_links SET "triedAt" = now() WHERE id = ANY($1)', [links.map(l => l.id)])
  const logs = await waitingLogs(links.map(l => l.id)) // before reading the bookings
  const today = indiaToday(), good = [], bad = [], idsOf = l => logs.filter(x => x.linkId === l.id).map(x => x.id)
  if (provider === 'mytravaly') {
    try { await soldThere(links, today) } catch (e) { await failed(links, logs.map(x => x.id), e, last || !!e.final); throw e }
  }
  const bookings = await activeBookings()
  for (const l of links) {
    try {
      const now = freeRooms(l, await propertyRepository.findByPublicId(l.propertyId), bookings, today, provider === 'mytravaly' ? MT_DAYS : DAYS)
      good.push({ l, now, values: changes(l, now) })
    } catch (e) { bad.push(l); await failed([l], idsOf(l), e, true) }
  }
  const values = good.flatMap(g => g.values)
  if (values.length) {
    try {
      const acc = await account(provider)
      if (!acc) throw new ChannelError('Not connected: the account was removed', { final: true })
      if (provider === 'channex') await channex.sendAvailability(acc, remoteProperty, values)
      else for (let i = 0; i < values.length; i += 100) await mytravaly.sendInventory(acc, { hotelCode: remoteProperty, accessToken: open(links[0].secret).toString('utf8') }, values.slice(i, i + 100))
    } catch (e) {
      await failed(good.map(g => g.l), good.flatMap(g => idsOf(g.l)), e, last || !!e.final)
      throw e
    }
  }
  for (const { l, now, values: v } of good) {
    // nothing was waiting but something was different: e.g. another number of rooms, or a new day at the far end (not worth a line)
    if (v.length && !idsOf(l).length && !(l.sentAt && v.every(x => !(x.from in l.pushed) && x.from > nextDay(today, 300)))) await selfNote(l, 'Free rooms sent')
    // a booking that arrived while this was being sent emptied some nights: then everything is sent again
    await query(`UPDATE channel_links SET pushed = CASE WHEN pushed = $3::jsonb THEN $2::jsonb ELSE '{}' END, "sentAt" = now(), "fullAt" = CASE WHEN pushed = '{}' THEN now() ELSE "fullAt" END, error = '', "errorAt" = NULL, "alertedAt" = CASE WHEN "readError" = '' THEN NULL ELSE "alertedAt" END WHERE id = $1`, [l.id, JSON.stringify(now), JSON.stringify(l.pushed)])
  }
  await markLogs(good.flatMap(g => idsOf(g.l)), 'synced')
  return { sent: values.length, problems: bad.length }
}
// MyTravaly's API sends no bookings, but it tells how many rooms are left. Fewer than we sent = sold (or closed) there: the nights
// are stored as a booking without guest details, so all other sites are closed too and we never open these nights again by mistake.
const MT_DAYS = 365
async function soldThere(links, today) {
  const known = links.filter(l => Object.keys(l.pushed).length)
  if (!known.length) return
  const acc = await account('mytravaly')
  if (!acc) throw new ChannelError('Not connected: the account was removed', { final: true })
  const hotel = { hotelCode: links[0].remoteProperty, accessToken: open(links[0].secret).toString('utf8') }
  const left = await mytravaly.roomsLeft(acc, hotel, known.map(l => l.remoteRoom), today, nextDay(today, MT_DAYS - 1))
  for (const l of known) {
    const runs = []
    for (const [d, n] of Object.entries(left[l.remoteRoom] ?? {}).sort()) {
      const gone = (l.pushed[d] ?? 0) - n, x = runs.at(-1)
      if (d < today || gone <= 0) continue
      if (x?.to === d && x.rooms === gone) x.to = nextDay(d); else runs.push({ from: d, to: nextDay(d), rooms: gone })
    }
    if (!runs.length) continue
    const p = await propertyRepository.findByPublicId(l.propertyId), rows = []
    if (!p) continue
    await tx(async () => {
      await lockDates(l.propertyId)
      for (const x of runs) {
        const typed = (await query(`SELECT 1 FROM platform_bookings WHERE platform = 'MyTravaly' AND status = 'confirmed' AND "noShowKept" IS NULL AND "propertyId" = $1 AND room = $2 AND "checkIn" <= $3 AND "checkOut" >= $4`, [l.propertyId, l.room, x.from, x.to])).rowCount
        if (typed) continue // the admin was faster
        const v = { id: newId(), propertyId: l.propertyId, propertyCode: p.code, propertyTitle: p.title, room: l.room, rooms: x.rooms, platform: 'MyTravaly', reference: '', guestName: 'MyTravaly (dates sold there)', checkIn: x.from, checkOut: x.to, amount: 0, status: 'confirmed',
          notes: 'MyTravaly has fewer free rooms than we sent, so these nights were sold or closed there. Its API gives no details: fill in the guest and amount from MyTravaly. If it is cancelled there, remove it here.',
          createdBy: 'MyTravaly', bookedAt: new Date(), extProvider: 'mytravaly', extAt: new Date() }
        v.extId = v.id
        await insertRow(v); await noteBooking('New booking', null, stay(v)); rows.push(v)
      }
      l.pushed = { ...l.pushed, ...Object.fromEntries(Object.entries(left[l.remoteRoom]).filter(([d, n]) => n < (l.pushed[d] ?? 0))) }
      await query('UPDATE channel_links SET pushed = $2 WHERE id = $1', [l.id, JSON.stringify(l.pushed)])
    })
    for (const v of rows) {
      const clash = await warnOfClash([v.id])
      await noteIncoming(`in:${v.id}`, { linkId: l.id, property: { id: l.propertyId, code: p.code, title: p.title }, bookingId: v.id, source: 'MyTravaly', target: 'Bookings, website dates', action: 'Dates sold there', status: 'synced', error: clash })
      if (!clash) warnOwner(`MyTravaly sold ${p.title} from ${v.checkIn} to ${v.checkOut}. Please fill in the guest under Bookings.`)
    }
    if (rows.length) { await dropCache(); tellSites() }
  }
}
async function selfNote(l, action) {
  const p = await propertyRepository.findByPublicId(l.propertyId)
  await query(`INSERT INTO sync_logs (id, "linkId", direction, "propertyId", "propertyCode", "propertyTitle", source, target, action, status, attempts) VALUES ($1, $2, 'out', $3, $4, $5, 'Basera Stays', $6, $7, 'synced', 1)`,
    [newId(), l.id, l.propertyId, p?.code ?? '', p?.title ?? '', l.provider === 'channex' ? 'Channex' : channelOf(l.channel)?.name ?? l.channel, l.room ? `${action}, ${l.room}` : action])
}
async function failed(links, logIds, e, final) {
  const ids = links.map(l => l.id), text = err(e)
  await query('UPDATE channel_links SET error = $2, "errorAt" = now() WHERE id = ANY($1)', [ids, text.slice(0, 500)])
  await markLogs(logIds, final ? 'failed' : 'retrying', text)
  if (final) await alertOwner(ids, `An availability update did not go through: ${text}\nIt is tried again every 15 minutes. Until then, please close the dates on the booking site by hand.`)
}

// ---- in: shared ----
/** Overlapping bookings of which at least one came in from a site → [{ propertyId, code, title, day, a, b }] */
export async function conflicts() {
  const today = indiaToday(), all = (await activeBookings()).filter(b => b.checkOut > today || b.checkIn >= today), out = []
  const label = b => ({ id: b.id, kind: b.kind, ref: (b.kind === 'platform' ? b.platform.reference : b.ref) || '', source: b.platform?.platform ?? 'Offline', guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut })
  for (const p of await propertyRepository.listLive()) {
    const mine = all.filter(b => b.propertyId === p.publicId)
    if (!mine.some(b => b.extProvider)) continue
    const add = (a, b, day) => out.push({ propertyId: p.publicId, code: p.code, title: p.title, day, a: label(a), b: label(b) })
    if (wholePlace(p)) {
      mine.forEach((a, i) => mine.slice(i + 1).forEach(b => {
        const n = new Set(takenNights(a)), day = (a.extProvider || b.extProvider) && takenNights(b).find(d => n.has(d) && d >= today)
        if (day) add(a, b, day)
      }))
    } else for (const r of p.roomTypes ?? []) {
      const n = roomsBooked(mine, p.publicId, r.name), day = r.count > 0 && Object.keys(n).sort().find(d => n[d] > r.count && d >= today)
      const [a, b] = day ? mine.filter(x => x.room === r.name && takenNights(x).includes(day)).slice(-2) : []
      if (a) add(a, b ?? a, day)
    }
  }
  return out
}
/** Bookings of a hotel that do not say which room category: they cannot close anything */
export async function withoutRoom() {
  const today = indiaToday(), linked = new Set((await query('SELECT "propertyId" FROM channel_links')).rows.map(r => r.propertyId)), byId = new Map((await propertyRepository.listLive()).map(p => [p.publicId, p]))
  return (await activeBookings()).filter(b => b.checkOut > today && linked.has(b.propertyId)).flatMap(b => {
    const p = byId.get(b.propertyId)
    return p && !wholePlace(p) && !(p.roomTypes ?? []).some(r => r.name === b.room) ? [{ id: b.id, kind: b.kind, ref: (b.kind === 'platform' ? b.platform.reference : b.ref) || '', source: b.platform?.platform ?? 'Offline', code: p.code, title: p.title, propertyId: b.propertyId, guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut }] : []
  })
}
async function warnOfClash(ids) {
  const c = (await conflicts()).find(x => ids.includes(x.a.id) || ids.includes(x.b.id)), d = k => k.split('-').reverse().join('/')
  if (c) warnOwner(`DOUBLE BOOKING at ${c.title} (${c.code}) on ${d(c.day)}: ${c.a.source} ${c.a.ref} and ${c.b.source} ${c.b.ref}. Please call one of the guests.`)
  return c ? `Double booking on ${d(c.day)} with ${ids.includes(c.a.id) ? `${c.b.source} ${c.b.ref}` : `${c.a.source} ${c.a.ref}`}` : ''
}

const stay = b => ({ ...b, ref: b.reference, source: b.platform })
async function insertRow(v) {
  const cols = Object.keys(v)
  await query(`INSERT INTO platform_bookings (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(v))
}
async function updateRow(id, v) {
  const cols = Object.keys(v)
  return (await query(`UPDATE platform_bookings SET ${cols.map((k, i) => `${q(k)} = $${i + 2}`).join(', ')}, "updatedAt" = now() WHERE id = $1 RETURNING *`, [id, ...Object.values(v)])).rows[0]
}
/** other dates / property: nights opened by hand are closed again, and a no-show no longer applies */
const moved = (old, v) => (['propertyId', 'checkIn', 'checkOut', 'status'].some(k => k in v && v[k] !== old[k]) ? { openDates: '[]', noShowKept: null } : {})

// ---- in: Channex ----
const cut = (v, n) => String(v ?? '').trim().slice(0, n)
const money = v => Math.min(Math.max(0, Math.round(Number(v) || 0)), 100_000_000)

/** One booking message → what is stored: one row per property / room category / dates */
async function readRevision(a) {
  const links = (await query(`SELECT * FROM channel_links WHERE provider = 'channex' AND "remoteProperty" = $1`, [a.property_id])).rows
  const rooms = (a.rooms ?? []).filter(r => r.is_cancelled !== true), groups = new Map()
  const only = new Set(links.map(l => l.propertyId)).size === 1 ? links[0].propertyId : null
  for (const r of rooms.length ? rooms : [{}]) {
    const l = links.find(x => x.remoteRoom === r.room_type_id), propertyId = l?.propertyId ?? only
    if (!propertyId) throw new ChannelError(links.length ? 'The room of this booking is not connected to a property here. Connect it under “Properties and rooms”.' : 'This Channex property is not connected to a property here. Connect it under “Properties and rooms”.')
    const checkIn = r.checkin_date ?? a.arrival_date, checkOut = r.checkout_date ?? a.departure_date
    if (!isValidDate(checkIn ?? '') || !isValidDate(checkOut ?? '') || checkOut < checkIn) throw new ChannelError('The dates of this booking cannot be read')
    const room = l?.room ?? '', k = [propertyId, room, checkIn, checkOut].join('\n'), g = groups.get(k) ?? { propertyId, room, checkIn, checkOut, rooms: 0, guests: 0, sum: 0 }
    const o = r.occupancy ?? (rooms.length <= 1 ? a.occupancy : null) ?? {}
    g.rooms++; g.guests += (Number(o.adults) || 0) + (Number(o.children) || 0) + (Number(o.infants) || 0); g.sum += Number(r.amount) || 0
    groups.set(k, g)
  }
  const list = [...groups.values()], inr = !a.currency || a.currency === 'INR'
  list.forEach((g, i) => {
    g.amount = inr ? money(list.length === 1 ? a.amount ?? g.sum : g.sum) : 0
    g.commission = inr && i === 0 ? Math.min(money(a.ota_commission), g.amount) : 0
  })
  const c = a.customer ?? {}, platform = platformName(a.ota_name, a.secondary_ota)
  return {
    links, list, platform, reference: cut(a.ota_reservation_code || a.unique_id, 60), cancelled: a.status === 'cancelled',
    guestName: cut([c.name, c.surname].filter(Boolean).join(' '), 100) || `${platform} guest`, phone: cut(c.phone, 30),
    paymentStatus: a.payment_collect === 'ota' ? 'Paid to the platform' : a.payment_collect === 'property' ? 'Pay at the property' : '',
    notes: cut([!inr && `Amount: ${a.currency} ${a.amount}. Enter it in rupees.`, a.notes].filter(Boolean).join('\n'), 1000),
  }
}

/** Stores one booking message. Same message again, or an older one: nothing happens */
export async function saveRevision(id, a) {
  const at = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(a.inserted_at ?? '') ? a.inserted_at : `${a.inserted_at ?? new Date().toISOString().slice(0, -1)}Z`)
  const m = await readRevision(a), extId = String(a.booking_id)
  const touched = await tx(async () => {
    const where = `"extProvider" = 'channex' AND "extId" = $1`
    const before = (await query(`SELECT "propertyId" FROM platform_bookings WHERE ${where}`, [extId])).rows
    for (const p of [...new Set([...m.list, ...before].map(x => x.propertyId))].sort()) await lockDates(p) // always in the same order
    const rows = (await query(`SELECT * FROM platform_bookings WHERE ${where} ORDER BY "extPart" FOR UPDATE`, [extId])).rows
    if (rows.some(r => r.extRevision === id || r.extAt > at)) return { rows, same: true }
    // typed in by hand, or read from the calendar link, before this message came: the same booking, so it is completed and not stored twice
    let adopted = false
    if (!rows.length) {
      const g = m.list[0]
      const old = (await query(`SELECT * FROM platform_bookings WHERE platform = $1 AND "propertyId" = $2 AND "extProvider" IS DISTINCT FROM 'channex' AND ((reference <> '' AND lower(reference) = lower($3)) OR ("extProvider" = 'ical' AND "checkIn" = $4 AND "checkOut" = $5)) ORDER BY ("extProvider" IS NULL) DESC LIMIT 1 FOR UPDATE`, [m.platform, g.propertyId, m.reference, g.checkIn, g.checkOut])).rows[0]
      if (old) { rows.push({ ...old, hand: !old.extProvider }); adopted = true }
    }
    const left = [...rows], pairs = m.list.map(g => { const i = left.findIndex(r => r.propertyId === g.propertyId && r.room === g.room); return [g, i < 0 ? null : left.splice(i, 1)[0]] })
    for (const p of pairs) p[1] ??= left.shift() ?? null
    let part = Math.max(-1, ...rows.map(r => r.extPart)), out = []
    const word = m.cancelled ? 'Booking cancelled' : rows.length && !adopted ? 'Booking changed' : 'New booking'
    const ext = { extProvider: 'channex', extId, extRevision: id, extAt: at }
    for (const [g, old] of pairs) {
      const v = { propertyId: g.propertyId, room: g.room, rooms: g.rooms, checkIn: g.checkIn, checkOut: g.checkOut, status: m.cancelled ? 'cancelled' : 'confirmed', paymentStatus: m.paymentStatus, reference: m.reference, ...ext }
      const p = await propertyRepository.findByPublicId(g.propertyId)
      if (!old) {
        const row = { id: newId(), ...v, propertyCode: p?.code ?? '', propertyTitle: p?.title ?? '', platform: m.platform, guestName: m.guestName, phone: m.phone, guests: Math.min(g.guests, 200), amount: g.amount, commission: g.commission, notes: m.notes, bookedAt: at, createdBy: m.platform, extPart: ++part }
        await insertRow(row); await noteBooking(word, null, stay(row)); out.push(row); continue
      }
      if (old.propertyId !== g.propertyId) Object.assign(v, { propertyCode: p?.code ?? '', propertyTitle: p?.title ?? '' })
      // what the admin typed in stays; a message of the site changes only what the site knows. After a cancellation the money is kept for the record
      if (!old.hand && !m.cancelled) Object.assign(v, { platform: m.platform, guestName: m.guestName, ...(m.phone && { phone: m.phone }), ...(g.guests && { guests: Math.min(g.guests, 200) }), ...(g.amount && { amount: g.amount, commission: Math.max(g.commission, Math.min(old.commission, g.amount)) }) })
      if (!old.room && v.room === '') delete v.room; else if (!v.room && old.room) v.room = old.room // chosen by the admin
      if (old.hand && !m.paymentStatus) delete v.paymentStatus
      const now = await updateRow(old.id, { ...v, ...moved(old, v), extFreed: false, bookedAt: old.bookedAt ?? at })
      await noteBooking(word, stay(old), stay(now)); out.push(now)
    }
    // rooms taken out of the booking
    for (const old of left) { const now = await updateRow(old.id, { status: 'cancelled', ...ext }); await noteBooking('Room cancelled', stay(old), stay(now)); out.push(now) }
    // Channex lowers its own numbers when a booking arrives: these nights are sent again, whatever was sent before
    const nights = [...new Set([...rows, ...out].flatMap(r => nightsOf(r.checkIn, r.checkOut)))]
    await query(`UPDATE channel_links SET pushed = pushed - $2::text[] WHERE id = ANY($1)`, [m.links.map(l => l.id), nights])
    return { rows: out, word }
  })
  const r = touched.rows[0]
  if (!touched.same) {
    const clash = m.cancelled ? '' : await warnOfClash(touched.rows.map(x => x.id)), hotel = !m.cancelled && (await withoutRoom()).some(x => touched.rows.some(y => y.id === x.id))
    await noteIncoming(`in:${id}`, { property: { id: r.propertyId, code: r.propertyCode, title: r.propertyTitle }, bookingId: r.id, ref: m.reference, source: m.platform, target: 'Bookings, website dates', action: `${touched.word} received`, status: 'synced', error: clash || (hotel ? 'Saved, but it does not say which room category. Open the booking and choose it.' : '') })
  } else if (r) await query(`UPDATE sync_logs SET status = 'synced', error = '', "updatedAt" = now() WHERE key = $1 AND status = 'retrying'`, [`in:${id}`])
  return touched
}

/** Reads all waiting booking messages. Each one is confirmed to Channex only after it is stored here */
export async function pullChannex() {
  const acc = await account('channex')
  if (!acc) return { off: true }
  let saved = 0, problems = 0
  try {
    for (let page = 1, n = 0; n < 30; n++) {
      const data = await channex.bookingFeed(acc, page)
      let stuck = 0
      for (const { id, attributes: a } of data) {
        try {
          await saveRevision(id, a); saved++
        } catch (e) {
          stuck++; problems++
          console.error('Booking message could not be stored:', err(e))
          const seen = (await query('SELECT 1 FROM sync_logs WHERE key = $1', [`in:${id}`])).rowCount
          await noteIncoming(`in:${id}`, { ref: cut(a?.ota_reservation_code, 60), source: platformName(a?.ota_name, a?.secondary_ota), action: 'Booking could not be saved', status: 'failed', error: e instanceof ChannelError ? e.message : 'The booking could not be saved. It is tried again.' })
          if (!seen) warnOwner(`A booking from ${platformName(a?.ota_name, a?.secondary_ota)} (${cut(a?.ota_reservation_code, 60)}) could not be saved. Please open Channel Manager in the admin panel.`)
          continue
        }
        await channex.confirmRevision(acc, id) // outside the try above: not confirmed = it simply comes again
      }
      if (data.length < 100) break
      if (stuck) page++
    }
    await query(`UPDATE channel_accounts SET "pulledAt" = now(), "checkedAt" = now(), error = '' WHERE provider = 'channex'`)
  } catch (e) {
    await query(`UPDATE channel_accounts SET error = $1, "checkedAt" = now() WHERE provider = 'channex'`, [err(e).slice(0, 500)])
    throw e
  } finally { if (saved) { await dropCache(); tellSites() } }
  return { saved, problems }
}
/** Which booking sites are switched on inside Channex */
export async function refreshChannex() {
  const acc = await account('channex')
  if (!acc) return null
  try {
    const list = (await channex.remoteChannels(acc)).map(c => ({ ...c, key: channelByCode(c.code)?.key ?? '', name: channelByCode(c.code)?.name ?? (c.title || c.code) }))
    await query(`UPDATE channel_accounts SET state = state || $1::jsonb, "checkedAt" = now(), error = '' WHERE provider = 'channex'`, [JSON.stringify({ channels: list })])
    return list
  } catch (e) { await query(`UPDATE channel_accounts SET error = $1, "checkedAt" = now() WHERE provider = 'channex'`, [err(e).slice(0, 500)]); throw e }
}

// ---- in and out: calendar links ----
const HOUR = 3_600_000, ECHO_MS = 6 * HOUR
/** Closed nights this account has to know about. Its own bookings are left out: it has them already. Those of another account of the same site are in */
export async function closedNights(l) {
  const p = await propertyRepository.findByPublicId(l.propertyId)
  const free = freeRooms(l, p, (await activeBookings()).filter(b => !cameFrom(l, b)), indiaToday(), 730)
  return Object.keys(free).filter(d => !free[d])
}
/** The site (or someone with the secret link) reads our calendar. counts = false: a person looking at it in a browser */
export async function serveCalendar(token, counts) {
  const l = (await query(`SELECT * FROM channel_links WHERE token = $1 AND provider = 'ical'`, [token])).rows[0]
  if (!l) return null
  const logs = await waitingLogs([l.id]), nights = await closedNights(l)
  if (counts) {
    // the last calendars it read: dates that come back from there are ours, not new bookings
    const served = JSON.stringify(l.served[0]?.nights) === JSON.stringify(nights) ? l.served : [{ at: Date.now(), nights }, ...l.served.filter((s, i) => i === 0 || Date.now() - s.at < 24 * HOUR)].slice(0, 40)
    await query('UPDATE channel_links SET "sentAt" = now(), served = $2, error = \'\', "errorAt" = NULL WHERE id = $1', [l.id, JSON.stringify(served)])
    await markLogs(logs.map(x => x.id), 'synced')
  }
  return writeCalendar(nights, l.id)
}
/** Nights that the site may show as closed only because it read them in our calendar */
function echoes(l) {
  const out = new Set(), now = Date.now()
  // calendar i was in force until calendar i-1 was read; sites need a while to take over a new one
  l.served.forEach((s, i) => { if (i === 0 || now - l.served[i - 1].at < ECHO_MS) s.nights.forEach(d => out.add(d)) })
  return out
}

const calendarRow = (l, p, site, e, guestName, notes) => ({ id: newId(), propertyId: l.propertyId, propertyCode: p.code, propertyTitle: p.title, room: l.room, platform: site, reference: '', guestName, checkIn: e.from, checkOut: e.to, amount: 0, status: 'confirmed', notes, createdBy: site, bookedAt: new Date(), extProvider: 'ical', extId: extIdOf(l, e.uid), extAt: new Date() })
const readOk = (id, more = '', v = []) => query(`UPDATE channel_links SET "readAt" = now(), "readError" = '', "alertedAt" = CASE WHEN error = '' THEN NULL ELSE "alertedAt" END${more} WHERE id = $1`, [id, ...v])
/** Longer closed stretches are not one stay: the site's calendar is simply not open there */
export const LONGEST = 30
const SOON = 180 // days
/**
 * Long closed stretches of a site that are still open here: somebody has to decide, so they are shown as something to look at.
 * Only those that start within half a year: further away the site has just not opened its calendar yet. Closed here as well (by hand or booked) = settled.
 */
export async function longClosed() {
  const today = indiaToday(), last = nextDay(today, SOON), out = []
  const links = (await query(`SELECT id, channel, account, "accountName", "propertyId", room, ignored FROM channel_links WHERE provider = 'ical' AND ignored <> '[]'`)).rows
  if (!links.length) return out
  const [props, bookings] = await Promise.all([propertyRepository.listLive(), activeBookings()])
  for (const l of links) {
    const p = props.find(x => x.publicId === l.propertyId), site = channelOf(l.channel)
    if (!p || p.hidden || !site) continue
    for (const r of runsOf(l.ignored.filter(d => d >= today))) {
      const n = nightsOf(r.from, r.to)
      if (n.length <= LONGEST || r.from > last) continue
      let free
      try { free = freeRooms(l, p, bookings, r.from, n.length) } catch { continue } // e.g. the room category is gone: the connection itself shows that
      if (n.some(d => free[d] > 0)) out.push({ linkId: l.id, propertyId: l.propertyId, room: l.room, site: siteLabel(l), from: r.from, to: r.to })
    }
  }
  return out
}
const HAND = 'x:' // in extId: closed by hand on Airbnb
/**
 * Airbnb's calendar also closes nights because of the listing's settings, which must not close the other sites: advance notice (from today on),
 * preparation time (up to 2 nights beside a reservation) and gaps shorter than the minimum stay.
 */
function airbnbSetting(n, reserved, taken, today) {
  const before = nextDay(n[0], -1), after = nextDay(n.at(-1)), beside = reserved.has(before) || reserved.has(after)
  return (n[0] === today && n.length <= 8) || (beside && n.length <= 2) || (beside && n.length <= 6 && taken(before) && taken(after)) || (beside && n.length <= 6 && reserved.has(before) && reserved.has(after))
}
/**
 * MakeMyTrip, Booking.com, Agoda and sites added by the admin only say which nights are closed (MakeMyTrip even night by night), so nights are compared, not events.
 * A closed night is new when no booking of the site has it, our own calendar did not close it there, and it is not on the list of nights to leave alone ("ignored").
 */
async function closedThere(l, p, site, events, rows, echo, today, { quick, reserved } = {}) {
  // Airbnb (reserved = the nights of its reservations): these rows are kept apart from its reservations
  const tag = reserved ? HAND : ''
  const real = events.filter(e => e.to > today && nightsOf(e.from, e.to).length <= 800), closed = new Set(real.flatMap(e => nightsOf(e.from, e.to)).filter(d => d >= today))
  const mine = rows.filter(r => r.extProvider === 'ical' && r.extId.startsWith(extIdOf(l, tag))), out = [], left = r => nightsOf(r.checkIn, r.checkOut).filter(d => d >= today)
  const known = new Set(rows.filter(r => !mine.includes(r) && r.status === 'confirmed').flatMap(left)) // typed in by hand, here through Channex, or a reservation
  for (const r of mine) {
    const all = left(r), still = all.filter(d => closed.has(d))
    if (r.extFreed) { // removed here by the admin: not stored again while it stays closed there
      if (still.length) still.forEach(d => known.add(d)); else if (!quick) await updateRow(r.id, { extFreed: false })
      continue
    }
    if (r.status !== 'confirmed') continue
    if (still.length === all.length || r.checkIn <= today) { all.forEach(d => known.add(d)); if (r.extMissing) await updateRow(r.id, { extMissing: 0 }); continue }
    // open there again, all or in part: believed when it says so twice in a row
    if (quick || !r.extMissing) { all.forEach(d => known.add(d)); if (!quick) await updateRow(r.id, { extMissing: 1 }); continue }
    const part = runsOf(still)[0], v = part ? { checkIn: part.from, checkOut: part.to, extMissing: 0 } : { status: 'cancelled' }
    if (part) nightsOf(part.from, part.to).forEach(d => known.add(d))
    const now = await updateRow(r.id, { ...v, noShowKept: null, openDates: '[]' }), word = part ? 'Booking changed' : 'Booking cancelled'
    await noteBooking(word, stay(r), stay(now)); out.push({ ...now, word })
  }
  const before = new Set(l.ignored), ignored = new Set([...closed].filter(d => before.has(d))), end = [...ignored].sort().at(-1)
  const fresh = d => closed.has(d) && !known.has(d) && !echo.has(d) && !ignored.has(d)
  // nights one by one belong together; a site that sends whole stretches means one stay with each
  const single = real.every(e => nextDay(e.from) === e.to), pieces = (single ? [[...closed]] : real.map(e => nightsOf(e.from, e.to))).flatMap(n => runsOf(n.filter(fresh)))
  let taken = new Set()
  if (!l.readAt) { // just connected: nights that are taken here were closed there by hand for that very booking
    const here = freeRooms(l, p, (await activeBookings()).filter(b => !mine.some(r => r.id === b.id)), today, 800); taken = new Set(Object.keys(here).filter(d => !here[d]))
  }
  const stored = new Set()
  for (const x of pieces) {
    const n = nightsOf(x.from, x.to), after = end && x.from === nextDay(end) && ![...closed].some(d => d >= x.to) // the far end moves on with time
    if (reserved && airbnbSetting(n, reserved, d => closed.has(d) || known.has(d) || echo.has(d), today)) continue
    if (n.length > LONGEST || after) { n.forEach(d => ignored.add(d)); continue }
    n.filter(d => taken.has(d)).forEach(d => ignored.add(d))
    for (const y of runsOf(n.filter(d => !taken.has(d) && !stored.has(d)))) {
      nightsOf(y.from, y.to).forEach(d => stored.add(d))
      let uid = tag + y.from; if (rows.some(r => r.extId === extIdOf(l, uid))) uid += `#${newId().slice(0, 8)}` // the same nights sold again after a cancellation
      const v = calendarRow(l, p, site, { ...y, uid }, `${site}${l.accountName ? `, ${l.accountName}` : ''} (dates closed there)`, reserved ? `Closed by hand on ${site}, not a reservation. If this is wrong, open the dates on ${site} or remove this entry.` : `From the ${siteLabel(l)} calendar, which does not say whether this is a booking or only closed dates. Fill in the guest and amount from ${site}.`)
      await insertRow(v); await noteBooking('New booking', null, stay({ ...v, rooms: 1 })); out.push({ ...v, word: 'New booking' })
    }
  }
  await readOk(l.id, ', ignored = $2', [JSON.stringify([...ignored].sort())])
  return out
}

export async function pullCalendar({ linkId, quick = false }, { last = true } = {}) {
  const l0 = await linkById(linkId)
  if (l0?.provider !== 'ical' || !l0.secret) return { nothing: true }
  const site = channelOf(l0.channel).name, label = siteLabel(l0)
  await query('UPDATE channel_links SET "triedAt" = now() WHERE id = $1', [linkId])
  let events
  try { events = await fetchCalendar(l0.channel, open(l0.secret).toString('utf8')) }
  catch (e) {
    await query('UPDATE channel_links SET "readError" = $2, "errorAt" = now() WHERE id = $1', [linkId, err(e).slice(0, 500)])
    const p = await propertyRepository.findByPublicId(l0.propertyId)
    await noteIncoming(`ical:${linkId}:${indiaToday()}`, { linkId, property: { id: l0.propertyId, code: p?.code, title: p?.title }, source: label, action: 'Reading the calendar', status: last || e.final ? 'failed' : 'retrying', error: err(e) })
    if (last || e.final) await alertOwner([linkId], `The calendar of ${label} for ${p?.title ?? 'a property'} cannot be read: ${err(e)}\nBookings from there are not seen until this works.`)
    throw e
  }
  const today = indiaToday()
  const done = await tx(async () => {
    await lockDates(l0.propertyId)
    const l = await linkById(linkId)
    if (!l) return []
    const p = await propertyRepository.findByPublicId(l.propertyId)
    if (!p) throw new ChannelError('This property was deleted here', { final: true })
    const prefix = extIdOf(l, ''), echo = echoes(l), out = []
    // bookings of another account of this site are not known to this one: the same night sold in both is a double booking, not the same booking
    const here = r => r.extProvider !== 'ical' || cameFrom(l, r)
    const rows = (await query(`SELECT * FROM platform_bookings WHERE "propertyId" = $1 AND room = $2 AND platform = $3 FOR UPDATE`, [l.propertyId, l.room, site])).rows.filter(here)
    if (l.channel !== 'airbnb') return closedThere(l, p, site, events, rows, echo, today, { quick })
    const seen = new Set(), found = [], mine = r => r.extProvider === 'ical' && r.extId.startsWith(prefix) && !r.extId.startsWith(prefix + HAND)
    // by its name, else by its dates: some sites give an event a new name every time
    const stored = (uid, from, to) => rows.find(r => mine(r) && r.extId === prefix + uid && !seen.has(r.id)) ?? rows.find(r => mine(r) && !seen.has(r.id) && !found.some(f => f.row === r) && (r.status === 'confirmed' || r.extFreed) && r.checkIn === from && r.checkOut === to)
    for (const e of events) {
      if (e.to <= today || nightsOf(e.from, e.to).length > 400) continue
      if (!isReservation(e)) continue
      const code = airbnbCode(e), known = stored(e.uid, e.from, e.to) ?? (code && rows.find(r => r.extProvider === 'ical' && r.reference === code))
      const same = !known && rows.find(r => r.status === 'confirmed' && r.checkIn === e.from && r.checkOut === e.to && r.extProvider !== 'ical')
      found.push({ ...e, code, row: known || same })
    }
    for (const e of found) {
      const { row } = e
      if (row && seen.has(row.id)) continue
      if (!row) {
        const v = calendarRow(l, p, site, e, `${site} guest`, `From the ${siteLabel(l)} calendar, which gives only the dates. Fill in the guest and amount from ${site}.`)
        v.reference = e.code
        await insertRow(v); await noteBooking('New booking', null, stay({ ...v, rooms: 1 })); out.push({ ...v, word: 'New booking' }); seen.add(v.id); continue
      }
      seen.add(row.id)
      if (row.extProvider && row.extProvider !== 'ical') continue // the same booking, already here through Channex
      const v = {}, was = { ...row }
      if (!row.extProvider) Object.assign(v, { extProvider: 'ical', extId: prefix + e.uid, extAt: new Date(), ...(!row.reference && e.code && { reference: e.code }) })
      else {
        if (row.extMissing) v.extMissing = 0
        if (row.extId !== prefix + e.uid && !rows.some(r => r.extId === prefix + e.uid)) v.extId = prefix + e.uid
        if (row.checkIn !== e.from || row.checkOut !== e.to) Object.assign(v, { checkIn: e.from, checkOut: e.to, status: 'confirmed', extFreed: false })
        else if (row.status !== 'confirmed' && !row.extFreed) v.status = 'confirmed' // it is there again
      }
      if (!Object.keys(v).length) continue
      const now = await updateRow(row.id, { ...v, ...moved(row, v) })
      Object.assign(row, now)
      await noteBooking('Booking changed', stay(was), stay(now))
      if (v.checkIn || v.status) out.push({ ...now, word: 'Booking changed' })
    }
    // gone from the calendar twice in a row and not begun yet = cancelled there (once may be a hiccup of the site)
    for (const r of quick ? [] : rows) {
      if (!mine(r) || seen.has(r.id)) continue
      if (r.extFreed) { await updateRow(r.id, { extFreed: false }); continue } // gone there too: a new booking on these dates counts again
      if (r.status !== 'confirmed' || r.checkIn <= today) continue
      if (!r.extMissing) { await updateRow(r.id, { extMissing: 1 }); continue }
      const now = await updateRow(r.id, { status: 'cancelled', noShowKept: null, openDates: '[]' })
      await noteBooking('Booking cancelled', stay(r), stay(now)); out.push({ ...now, word: 'Booking cancelled' })
    }
    // "Not available": closed by hand on Airbnb
    const now = (await query(`SELECT * FROM platform_bookings WHERE "propertyId" = $1 AND room = $2 AND platform = $3`, [l.propertyId, l.room, site])).rows.filter(here)
    const reserved = new Set(events.filter(isReservation).flatMap(e => nightsOf(e.from, e.to)))
    out.push(...await closedThere(l, p, site, events.filter(e => !isReservation(e)), now, echo, today, { quick, reserved }))
    return out
  })
  await query(`UPDATE sync_logs SET status = 'synced', error = '', "updatedAt" = now() WHERE "linkId" = $1 AND key LIKE 'ical:%' AND status <> 'synced'`, [linkId])
  for (const r of done) {
    const clash = r.status === 'confirmed' ? await warnOfClash([r.id]) : ''
    await noteIncoming(`in:${r.extId}:${r.word}:${r.checkIn}:${r.checkOut}:${Date.now()}`, { linkId, property: { id: r.propertyId, code: r.propertyCode, title: r.propertyTitle }, bookingId: r.id, ref: r.reference, source: label, target: 'Bookings, website dates', action: `${r.word} received`, status: 'synced', error: clash })
  }
  if (done.length) { await dropCache(); tellSites() }
  return { events: events.length, changed: done.length }
}

// ---- asked for regularly ----
export const askPull = () => enqueue('channel-pull', {}, { unique: 'channel-pull' })
export const askCalendar = (linkId, quick = false) => enqueue('channel-ical', { linkId, ...(quick && { quick }) }, { unique: `channel-ical${quick ? '-quick' : ''}:${linkId}` })
export const READ_MINUTES = 5
/** Every 5 minutes: only what is newly closed there. Dates that opened there are believed by check(), after two looks 15 minutes apart */
export async function readCalendars() { for (const l of (await query(`SELECT id FROM channel_links WHERE provider = 'ical' AND secret IS NOT NULL AND ("triedAt" IS NULL OR "triedAt" < now() - interval '3 minutes')`)).rows) await askCalendar(l.id, true) }
/** Every 15 minutes: read the calendars, try again what failed, and once a day send everything */
export async function check() {
  const pending = `EXISTS (SELECT 1 FROM sync_logs s WHERE s."linkId" = l.id AND s.direction = 'out' AND s.status <> 'synced')`
  // once a day all nights are sent, whatever was sent before (somebody may have changed them at the service)
  await query(`UPDATE channel_links SET pushed = '{}' WHERE provider = 'channex' AND "fullAt" < now() - interval '24 hours' AND error = ''`)
  for (const g of (await query(`SELECT DISTINCT l.provider, l."remoteProperty" FROM channel_links l JOIN channel_accounts a ON a.provider = l.provider WHERE l.provider = 'mytravaly' OR l.pushed = '{}' OR l.error <> '' OR ${pending} OR l."sentAt" < now() - interval '6 hours'`)).rows) await pushOne(g)
  // a site that does not read our calendar any more
  const lost = (await query(`UPDATE sync_logs s SET status = 'failed', error = l.channel, "updatedAt" = now() FROM channel_links l WHERE l.id = s."linkId" AND l.provider = 'ical' AND s.direction = 'out' AND s.status = 'pending' AND s."createdAt" < now() - interval '24 hours' RETURNING s.id, l.id AS "linkId", l.channel, l."accountName", s."propertyTitle"`)).rows
  for (const s of lost) {
    const site = siteLabel(s), text = `${site} has not read our calendar for more than a day. Check that our link is still added there, and close the dates there by hand.`
    await query('UPDATE sync_logs SET error = $2 WHERE id = $1', [s.id, text])
    await query('UPDATE channel_links SET error = $2, "errorAt" = now() WHERE id = $1', [s.linkId, text])
    await alertOwner([s.linkId], `${s.propertyTitle}: ${text}`)
  }
  for (const l of (await query(`SELECT id FROM channel_links WHERE provider = 'ical' AND secret IS NOT NULL`)).rows) await askCalendar(l.id)
  if ((await query(`SELECT 1 FROM channel_accounts WHERE provider = 'channex'`)).rowCount) await refreshChannex().catch(e => console.warn('Channex:', err(e)))
}
/** Every 5 minutes, beside the messages Channex sends by itself */
export async function checkBookings() { if ((await query(`SELECT 1 FROM channel_accounts WHERE provider = 'channex'`)).rowCount) await askPull() }

/** "Sync now": everything again, at once */
export async function syncNow(linkIds) {
  await query(`UPDATE channel_links SET pushed = CASE WHEN provider = 'channex' THEN '{}' ELSE pushed END, "alertedAt" = NULL WHERE id = ANY($1)`, [linkIds])
  const links = (await query('SELECT * FROM channel_links WHERE id = ANY($1)', [linkIds])).rows
  const work = [
    ...new Map(links.filter(l => l.provider !== 'ical').map(l => [`${l.provider}:${l.remoteProperty}`, () => (queueOn() ? pushOne(l) : push(l))])).values(),
    ...links.filter(l => l.provider === 'ical' && l.secret).map(l => () => (queueOn() ? askCalendar(l.id) : pullCalendar({ linkId: l.id }))),
    ...(links.some(l => l.provider === 'channex') ? [() => (queueOn() ? askPull() : pullChannex())] : []),
  ]
  const r = await Promise.allSettled(work.map(f => f()))
  return { asked: work.length, failed: r.filter(x => x.status === 'rejected').length }
}
