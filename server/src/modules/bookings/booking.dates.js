// Dates taken by confirmed bookings. They are never copied into a property's own "bookedDates" (the dates the admin
// blocks by hand): they are added when the calendar is read, so cancelling / deleting / moving a booking frees them at once
// and dates blocked by hand stay blocked.
import { z, says } from '../../utils/zod.js'
import { query } from '../../config/db.js'
import { indiaToday } from '../../utils/dates.js'
import { ApiError } from '../../utils/ApiError.js'
import { propertyRepository } from '../properties/property.repository.js'
import { REF } from './booking.ref.js'
import { codeLetters } from '../../utils/propertyCode.js'
import { maxGuestsOf } from '../../utils/people.js'

/** Nights of a stay (the check-out day stays free, like everywhere on the site); a day visit takes its one day */
export function nightsOf(checkIn, checkOut) {
  const out = [checkIn], d = new Date(`${checkIn}T00:00:00Z`)
  for (;;) {
    d.setUTCDate(d.getUTCDate() + 1)
    const k = d.toISOString().slice(0, 10)
    if (k >= checkOut || out.length > 400) return out
    out.push(k)
  }
}

/** SQL: all the guest has to pay for a row of "bookings" (final amount + extra amenities taken) */
export const TOTAL = '("finalAmount" + "extrasAmount")'
/** SQL: all the money received for a row of "bookings" (token + later payments) */
export const RECEIVED = `"tokenAmount" + (SELECT coalesce(sum((x->>'amount')::int), 0)::int FROM jsonb_array_elements(payments) x)`
/** SQL, for a row of "platform_bookings": extra amenities in its full booking, and how much of them the guest has paid */
export const SITE_EXTRAS = `coalesce((SELECT c."extrasAmount" FROM bookings c WHERE c."platformId" = platform_bookings.id), 0)`
export const SITE_EXTRAS_PAID = `coalesce((SELECT least(c."extrasAmount", greatest(0, ${RECEIVED} - c."finalAmount")) FROM bookings c WHERE c."platformId" = platform_bookings.id), 0)`
export const SITE_BALANCE = `coalesce((SELECT ${TOTAL} - (${RECEIVED}) FROM bookings c WHERE c."platformId" = platform_bookings.id), 0)`
/** Money guests still have to pay, per property: [{ propertyId, amount, bookings }] (of another site: only what the guest pays at the property; cancelled and no-show owe nothing) */
export const moneyToCollect = async () => (await query(
  `SELECT "propertyId", sum(due)::float8 AS amount, count(*)::int AS bookings FROM (SELECT "propertyId", ${TOTAL} - (${RECEIVED}) AS due FROM bookings WHERE status = 'confirmed' AND "noShowKept" IS NULL) b WHERE due > 0 GROUP BY 1`)).rows
/** Confirmed bookings, own ("direct") and from other sites ("platform"), that are not long over, earliest first (admin calendar) */
const RECENT = `"checkOut" >= to_char(now() - interval '60 days', 'YYYY-MM-DD')`
export const activeBookings = async () => (await query(
  `SELECT 'direct' AS kind, id, ${REF} AS ref, "propertyId", "guestName", "checkIn", "checkOut", "openDates", "createdBy", "createdAt", ${TOTAL} AS total, ${RECEIVED} AS received, coalesce(details->>'room', '') AS room, coalesce((details->>'rooms')::int, 1) AS rooms, NULL AS "extProvider", NULL AS "extId", NULL::jsonb AS platform
     FROM bookings WHERE "platformId" IS NULL AND status = 'confirmed' AND "noShowKept" IS NULL AND ${RECENT}
   UNION ALL
   SELECT 'platform', id, platform, "propertyId", "guestName", "checkIn", "checkOut", "openDates", "createdBy", "createdAt", amount, amount - commission, room, rooms, "extProvider", "extId",
          jsonb_build_object('platform', platform, 'reference', reference, 'phone', phone, 'email', email, 'guests', guests, 'amount', amount, 'commission', commission, 'notes', notes, 'room', room, 'rooms', rooms, 'paymentStatus', "paymentStatus", 'bookedAt', "bookedAt", 'updatedAt', "updatedAt", 'synced', "extProvider")
     FROM platform_bookings WHERE status = 'confirmed' AND "noShowKept" IS NULL AND ${RECENT}
   ORDER BY "checkIn", "createdAt"`)).rows

/** One booking takes the whole place, except in a hotel (it has several rooms: blocked by hand per room category) */
export const wholePlace = p => codeLetters(p) !== 'HL'
/** Nights a booking takes (without those the admin opened again) */
export const takenNights = b => nightsOf(b.checkIn, b.checkOut).filter(d => !b.openDates?.includes(d))
/** Rooms of one category that are booked, per night: { '2026-12-31': 2 } */
export function roomsBooked(bookings, propertyId, room) {
  const n = {}
  for (const b of bookings) if (b.propertyId === propertyId && b.room === room) for (const d of takenNights(b)) n[d] = (n[d] ?? 0) + b.rooms
  return n
}
/** The same properties with the dates of their confirmed bookings added to bookedDates. Hotel: a room category is closed on
 *  the nights all its rooms are booked (only bookings that say which category) */
export async function withBookingDates(props) {
  const taken = new Map(), bookings = await activeBookings()
  for (const b of bookings) taken.set(b.propertyId, [...(taken.get(b.propertyId) ?? []), ...takenNights(b)])
  return props.map(p => {
    const id = p.publicId ?? p.id, extra = wholePlace(p) ? taken.get(id) : null
    if (!wholePlace(p) && taken.has(id) && Array.isArray(p.roomTypes)) return { ...p, roomTypes: p.roomTypes.map(r => {
      const n = roomsBooked(bookings, id, r.name), full = r.count > 0 ? Object.keys(n).filter(d => n[d] >= r.count) : []
      return full.length ? { ...r, bookedDates: [...new Set([...(r.bookedDates ?? []), ...full])].sort() } : r
    }) }
    return extra ? { ...p, bookedDates: [...new Set([...(p.bookedDates ?? []), ...extra])].sort() } : p
  })
}

/** kept: rupees the owner keeps, or null = the guest came after all */
export const noShowBody = z.object({ kept: z.number().int('Enter a whole number').min(0, 'The amount cannot be negative').max(100_000_000).nullable(), allowOverlap: z.boolean().default(false) }).strict()
/** Guest did not come / undo, for a row of "bookings" or "platform_bookings" */
export async function setNoShow(table, b, total, { kept, allowOverlap }) {
  if (b.status === 'cancelled') throw ApiError.badRequest('This booking is cancelled')
  if (kept !== null) {
    if (b.noShowKept != null) throw ApiError.badRequest('This booking is already marked as a no-show. To change the amount, undo the no-show first and mark it again.')
    if (b.checkIn > indiaToday()) throw ApiError.badRequest('A no-show can be marked from the check-in day on. To free the dates earlier, cancel or remove the booking.')
    if (kept > total) throw ApiError.badRequest('The amount you keep cannot be more than the booking amount')
  } else if (b.noShowKept == null) throw ApiError.badRequest('This booking is not marked as a no-show any more. Open it again to see how it is now.')
  else if (!allowOverlap) {
    const p = await propertyRepository.findByPublicId(b.propertyId), m = p && await takenMessage(p, b, b.id)
    if (m) throw ApiError.conflict(m)
  }
  await query(`UPDATE ${table} SET "noShowKept" = $2, "updatedAt" = now() WHERE id = $1`, [b.id, kept])
}

/** Diesel of a stay (0 = none), for a row of "bookings" or "platform_bookings" */
export const dieselBody = z.object({ amount: z.number({ error: says(undefined, 'Enter the diesel amount') }).int('Enter a whole number').min(0, 'The amount cannot be negative').max(10_000_000, 'The amount is too large'), mode: z.enum(['Cash', 'Online'], { error: 'Choose cash or online' }) }).strict()
export async function setDiesel(table, id, { amount, mode }) {
  const r = await query(`UPDATE ${table} SET diesel = $2, "dieselMode" = $3 WHERE id = $1`, [id, amount, amount ? mode : ''])
  if (!r.rowCount) throw ApiError.notFound('Booking not found')
  return { diesel: amount, dieselMode: amount ? mode : '' }
}

/** More rooms or guests than the property has → message, or ''. A number the property does not say is not checked. Same in lib/bookingLimits.ts */
export function limitProblem(p, { room = '', rooms = 1, people = 0 }) {
  const n = (x, one) => `${x} ${one}${x === 1 ? '' : 's'}`
  if (wholePlace(p)) {
    const most = maxGuestsOf(p.guests)
    return most && people > most ? `${p.code || p.title} takes at most ${n(most, 'guest')}. Correct the number, or change “Guests” in the property.` : ''
  }
  const types = (p.roomTypes ?? []).filter(r => !room || r.name === room), known = k => types.length > 0 && types.every(r => r[k] > 0)
  const count = known('count') ? types.reduce((t, r) => t + r.count, 0) : 0, each = known('guests') ? Math.max(...types.map(r => r.guests)) : 0
  if (count && rooms > count) return `${room || p.code || p.title} has only ${n(count, 'room')}.`
  return each && people > each * rooms ? `${n(rooms, 'room')}${room ? ` of ${room}` : ''} ${rooms === 1 ? 'takes' : 'take'} at most ${n(each * rooms, 'guest')} (${each} in each room). Add rooms or correct the number of guests.` : ''
}
/** A new booking (or one moved to another property / room) needs a property that is not in Recovery and a room category it has */
export function bookable(p, data, old) {
  const moved = !old || old.propertyId !== data.propertyId
  if (p?.deletedAt && moved) throw ApiError.badRequest('This property is in Recovery. Restore it first, or choose another property.')
  if (p?.roomTypes?.length && data.room && (moved || old.room !== data.room) && !p.roomTypes.some(r => r.name === data.room)) throw ApiError.badRequest(`This hotel has no room category “${data.room}” any more. Reload the page and choose again.`)
  // a saved booking stays as it is until its own numbers are changed
  const now = stayNumbers(data), was = old && stayNumbers(old)
  if (p && data.status !== 'cancelled' && (moved || Object.keys(now).some(k => now[k] !== was[k]))) { const m = limitProblem(p, now); if (m) throw ApiError.badRequest(m) }
}
const stayNumbers = b => ({ room: b.room || '', rooms: b.rooms || 1, people: Math.max(b.visitors ?? 0, b.staying ?? 0, b.guests ?? 0) })

/** What already takes one of these nights: another confirmed booking, or dates blocked by hand → message, or '' */
export async function takenMessage(p, { checkIn, checkOut, room = '', rooms = 1 }, ownId, { ignoreHand = false } = {}) {
  const mine = new Set(nightsOf(checkIn, checkOut)), day = k => k.split('-').reverse().join('/')
  if (!wholePlace(p)) {
    const r = room && p.roomTypes?.find(x => x.name === room)
    if (!r?.count) return '' // the category or its number of rooms is not known
    const n = roomsBooked((await activeBookings()).filter(b => b.id !== ownId), p.publicId, room), full = [...mine].find(d => (n[d] ?? 0) + rooms > r.count)
    return full ? `Not enough ${room} rooms on ${day(full)}: ${n[full] ?? 0} of ${r.count} are already booked.` : ''
  }
  const other = (await activeBookings()).find(b => b.id !== ownId && b.propertyId === p.publicId && nightsOf(b.checkIn, b.checkOut).some(d => mine.has(d)))
  if (other) return `These dates are already booked: ${other.ref}, ${other.guestName}, ${day(other.checkIn)} to ${day(other.checkOut)}.`
  const hand = (ignoreHand ? [] : p.bookedDates ?? []).filter(d => mine.has(d))
  return hand.length ? `These dates are already blocked in the property's calendar: ${hand.slice(0, 5).map(day).join(', ')}${hand.length > 5 ? '…' : ''}.` : ''
}
