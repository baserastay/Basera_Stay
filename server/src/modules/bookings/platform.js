// Bookings that came from another site (Airbnb, MakeMyTrip…), entered by the admin: they block dates like own bookings
// and count in the monthly report. PDF, links, messages and payments are in its full booking, a row of "bookings" with "platformId" (booking.service.js openPlatform).
import { Router } from 'express'
import { z, says, typedNumber } from '../../utils/zod.js'
import { query, newId, isId, lockDates, q, tx } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { checkStay, isStayDate, isValidDate } from '../../utils/dates.js'
import { isName, NAME_WRONG, realNumber } from '../../utils/people.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { propertyRepository } from '../properties/property.repository.js'
import { bookable, takenMessage, setNoShow, noShowBody, dieselBody, setDiesel, RECEIVED, SITE_BALANCE, SITE_EXTRAS, SITE_EXTRAS_PAID, TOTAL } from './booking.dates.js'
import { PAYMENT_STATUS, statusBody } from './booking.validation.js'
import { REF } from './booking.ref.js'
import { noteBlocked, noteBooking, tellSites } from '../channels/channel.log.js'

const COLUMNS = ['propertyId', 'propertyCode', 'propertyTitle', 'room', 'rooms', 'paymentStatus', 'platform', 'reference', 'guestName', 'phone', 'email', 'guests', 'checkIn', 'checkOut', 'amount', 'commission', 'notes']

const text = max => z.string().trim().max(max).default('')
const date = label => z.string({ error: says(`Enter the ${label} date`) }).trim().min(1, `Enter the ${label} date`).refine(isStayDate, `The ${label} date is not valid`)
// an empty box must not count as 0
const number = (label, max, empty) => z.preprocess(v => typedNumber(v, empty),
  z.number({ error: says(`Enter the ${label}`, `The ${label} must be a number`) }).int(`The ${label} must be a whole number`).min(0, `The ${label} cannot be negative`).max(max, `The ${label} is too large`))
export const platformBody = z.object({
  propertyId: z.string().trim().min(1, 'Choose a property').max(20),
  room: text(200),
  platform: z.string().trim().min(2, 'Choose the platform').max(40),
  reference: text(60),
  guestName: z.string().trim().min(2, 'Enter the guest name').max(100).refine(isName, NAME_WRONG),
  phone: z.string().trim().regex(/^(\+?[0-9\s-]{10,20})?$/, 'Enter a valid mobile number or leave it empty').refine(v => !v || realNumber(v), 'Enter a valid mobile number or leave it empty').default(''),
  email: z.string().trim().max(200).default('').refine(v => !v || z.email().safeParse(v).success, 'Enter a valid email address or leave it empty'),
  guests: number('number of guests', 200, 0),
  checkIn: date('check-in'), checkOut: date('check-out'),
  amount: number('booking amount', 100_000_000),
  commission: number('platform commission', 100_000_000, 0),
  notes: text(1000),
  rooms: number('number of rooms', 1000).pipe(z.number().min(1, 'At least 1 room')).optional(), // left out = 1 (new) / not changed (edit)
  paymentStatus: z.enum(PAYMENT_STATUS).optional(),
  allowOverlap: z.boolean().default(false), // the admin saw the warning that the dates are taken
  replacesBlock: z.boolean().default(false), // the dates were blocked by hand for this very booking
  seenAt: z.iso.datetime({ offset: true }).optional(), // "updatedAt" of the booking when the form was opened
}).strict()
  .superRefine(checkStay)
  .refine(b => b.commission <= b.amount, { message: 'The commission cannot be more than the booking amount', path: ['commission'] })

const asStay = b => ({ ...b, ref: b.reference, source: b.platform })
const find = async id => (await query('SELECT * FROM platform_bookings WHERE id = $1', [id])).rows[0]
async function ready({ allowOverlap, replacesBlock, seenAt: _checked, ...data }, old) {
  const p = await propertyRepository.findByPublicId(data.propertyId)
  if (!p && old?.propertyId !== data.propertyId) throw ApiError.badRequest('This property is not saved on the website yet, or does not exist any more. Save changes, then try again.')
  data.rooms ??= old?.rooms ?? 1; data.paymentStatus ??= old?.paymentStatus ?? ''
  bookable(p, data, old)
  // correcting an amount must not ask about dates again
  // a booking that came in from the site by itself: what the site decides is changed there, else the two would say different things.
  // A calendar link gives no booking number: that one may be added here
  if (old?.extId && ['propertyId', 'platform', 'reference', 'checkIn', 'checkOut'].some(k => old[k] !== data[k] && !(k === 'reference' && !old.reference))) throw ApiError.badRequest(`This booking comes from ${old.platform} by itself. Its property, dates and number can only be changed on ${old.platform}.`)
  const moved = !old || ['propertyId', 'checkIn', 'checkOut', 'room', 'rooms'].some(k => old[k] !== data[k])
  if (p && moved && !allowOverlap) { const m = await takenMessage(p, data, old?.id, { ignoreHand: replacesBlock }); if (m) throw ApiError.conflict(m) }
  return { ...data, propertyCode: p?.code ?? old.propertyCode, propertyTitle: p?.title ?? old.propertyTitle }
}

export const platformService = {
  // one after the other for the same property (see lockDates)
  create: (data, by) => tx(async () => {
    await lockDates(data.propertyId)
    const v = { id: newId(), ...(await ready(data)), createdBy: by }, cols = Object.keys(v)
    await query(`INSERT INTO platform_bookings (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(v))
    await noteBooking('New booking', null, asStay(v))
    return find(v.id)
  }).then(tellSites),
  update: (id, data) => tx(async () => {
    await lockDates(data.propertyId)
    const old = (await query('SELECT * FROM platform_bookings WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!old) throw ApiError.notFound('Booking not found')
    // the form holds the whole booking: saving an old copy would undo what somebody else (or the site itself) has changed since
    if (data.seenAt && +new Date(data.seenAt) !== +old.updatedAt) throw ApiError.badRequest('This booking was changed by someone else after you opened it. Nothing was saved. Close this form, open the booking again and repeat your change.')
    const v = await ready(data, old)
    const same = old.propertyId === v.propertyId && old.checkIn === v.checkIn && old.checkOut === v.checkOut // other dates: nights opened by hand are closed again
    await query(`UPDATE platform_bookings SET ${COLUMNS.map((k, i) => `${q(k)} = $${i + 2}`).join(', ')}${same ? `, "noShowKept" = CASE WHEN "noShowKept" IS NOT NULL THEN least("noShowKept", $${COLUMNS.indexOf('amount') + 2}::int + ${SITE_EXTRAS}) END` : `, "openDates" = '[]', "noShowKept" = NULL`}, "updatedAt" = now() WHERE id = $1`, [id, ...COLUMNS.map(k => v[k])])
    const now = await find(id)
    await noteBooking('Booking changed', asStay(old), asStay(now))
    return now
  }).then(tellSites),
  noShow: (id, body) => tx(async () => {
    const first = await find(id)
    if (!first) throw ApiError.notFound('Booking not found')
    await lockDates(first.propertyId) // undoing takes the nights again: nobody may book them at this moment
    const b = await find(id)
    if (!b) throw ApiError.notFound('Booking not found')
    const extras = (await query(`SELECT ${SITE_EXTRAS} AS n FROM platform_bookings WHERE id = $1`, [id])).rows[0].n
    await setNoShow('platform_bookings', b, b.amount + extras, body)
    const now = await find(id)
    await noteBooking(body.kept === null ? 'No-show undone' : 'Guest did not come', asStay(b), asStay(now))
    return now
  }).then(tellSites),
  // cancelled: kept in the list, takes no dates, can be undone. Undoing takes the nights again
  setStatus: (id, { status, allowOverlap }) => tx(async () => {
    const first = await find(id)
    if (!first) throw ApiError.notFound('Booking not found')
    await lockDates(first.propertyId)
    const b = await find(id)
    if (!b) throw ApiError.notFound('Booking not found')
    if (b.status === status) return b
    if (status === 'confirmed') {
      // cancelled by the site, not here: it would only be cancelled again
      if (b.extId && !b.extFreed) throw ApiError.badRequest(`This booking was cancelled on ${b.platform} itself, so it cannot be undone here.`)
      const p = await propertyRepository.findByPublicId(b.propertyId), m = p && !allowOverlap && await takenMessage(p, b, id)
      if (m) throw ApiError.conflict(m)
    }
    await query('UPDATE platform_bookings SET status = $2, "extFreed" = $3, "updatedAt" = now() WHERE id = $1', [id, status, status === 'cancelled' && !!b.extId])
    const now = await find(id)
    await noteBooking(status === 'cancelled' ? 'Booking cancelled' : 'Booking confirmed again', asStay(b), asStay(now))
    return now
  }).then(tellSites),
  // one that came in by itself is only marked as cancelled: deleted, the next update of the site would bring it back
  remove: id => tx(async () => {
    const b = await find(id)
    if (!b) throw ApiError.notFound('Booking not found')
    await lockDates(b.propertyId)
    // the Drive folder of its full booking (the booking itself goes with the row)
    if (!b.extId) await query(`INSERT INTO drive_deletes (id, kind) SELECT "driveFolderId", 'folder' FROM bookings WHERE "platformId" = $1 AND "driveFolderId" IS NOT NULL ON CONFLICT DO NOTHING`, [id])
    await (b.extId ? query(`UPDATE platform_bookings SET status = 'cancelled', "extFreed" = true, "updatedAt" = now() WHERE id = $1`, [id]) : query('DELETE FROM platform_bookings WHERE id = $1', [id]))
    await noteBooking('Booking removed', asStay(b), null)
  }).then(tellSites),
}

const DAY = v => `to_char(${v} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`
// bookedOn: the day the booking was made; when the site did not say, the day it came in here
const bookingRows = async (where, params, day = '%') => (await query(
  `SELECT * FROM (SELECT 'direct' AS kind, id, ${REF} AS ref, 'Offline' AS source, "propertyId", "propertyCode", "propertyTitle", '' AS room, "guestName", "checkIn", "checkOut",
          ${TOTAL} AS amount, 0 AS commission, status, "noShowKept", ${RECEIVED} AS received, "tokenAmount" AS token, "extrasAmount" AS extras, diesel, "dieselMode", details->>'checkOutTime' AS "checkOutTime", "createdBy", "createdAt", coalesce(nullif(details->>'bookingDate', ''), ${DAY('"createdAt"')}) AS "bookedOn", NULL::jsonb AS details FROM bookings WHERE "platformId" IS NULL AND (${where})
   UNION ALL
   SELECT 'platform', id, reference, platform, "propertyId", "propertyCode", "propertyTitle", room, "guestName", "checkIn", "checkOut", amount + ${SITE_EXTRAS}, commission, status, "noShowKept", amount - commission + ${SITE_EXTRAS_PAID}, NULL, ${SITE_EXTRAS}, diesel, "dieselMode", NULL, "createdBy", "createdAt", ${DAY('coalesce("bookedAt", "createdAt")')},
          jsonb_build_object('phone', phone, 'email', email, 'guests', guests, 'notes', notes, 'rooms', rooms, 'paymentStatus', "paymentStatus", 'bookedAt', "bookedAt", 'updatedAt', "updatedAt", 'emailedAt', CASE WHEN "emailedFor" = "propertyId" || ' ' || "checkIn" THEN "emailedAt" END, 'synced', "extProvider", 'balance', ${SITE_BALANCE}) FROM platform_bookings WHERE ${where}) b
   WHERE "bookedOn" LIKE $${params.length + 1} ORDER BY "checkIn", "createdAt"`, [...params, day])).rows
/** Every booking with check-in in this year, own and from other sites (monthly report in the Overview) */
export const reportOfYear = year => bookingRows('"checkIn" LIKE $1', [`${year}-%`])
/** Bookings made in this month, whenever the stay is; cancelled ones and no-shows too. Latest booking first */
export const bookedInMonth = async month => (await bookingRows('true', [], `${month}-%`)).sort((a, b) => b.bookedOn.localeCompare(a.bookedOn) || b.createdAt - a.createdAt)
/** Bookings with at least one night in this month, without cancelled ones (booking calendar). A day visit counts too */
export const bookingsOfMonth = async month => (await bookingRows('"checkIn" <= $2 AND ("checkOut" > $1 OR "checkIn" >= $1)', [`${month}-01`, `${month}-31`])).filter(b => b.status !== 'cancelled')

// without cancelled ones and no-shows; a booking that ends today is in both lists: the admin page looks at the check-out time
const real = rows => rows.filter(b => b.status !== 'cancelled' && b.noShowKept == null)
export const upcomingBookings = async from => real(await bookingRows('"checkOut" >= $1', [from]))
export const completedBookings = async to => real(await bookingRows('"checkOut" <= $1', [to])).reverse() // latest first
/** Cancelled bookings and no-shows of all properties, latest check-in first */
export const offBookings = async () => (await bookingRows(`(status = 'cancelled' OR "noShowKept" IS NOT NULL)`, [])).reverse()
/** Bookings of other sites with check-in on this day or later, with everything about the guest */
export const platformArrivals = async from => (await query(`SELECT * FROM platform_bookings WHERE status = 'confirmed' AND "noShowKept" IS NULL AND "checkIn" >= $1 ORDER BY "checkIn", "createdAt"`, [from])).rows
export const platformBooking = id => find(id)
export const markPlatformEmailed = b => query('UPDATE platform_bookings SET "emailedAt" = now(), "emailedFor" = $2 WHERE id = $1', [b.id, `${b.propertyId} ${b.checkIn}`])
/** The guest's chat was opened with the check-in details. "updatedAt" stays: that is no change of the booking */
export async function markDetailsSent(table, id) {
  if (!(await query(`UPDATE ${table} SET "detailsSentAt" = now(), "detailsDoneAt" = NULL, "detailsFor" = "propertyId" || ' ' || "checkIn" WHERE id = $1`, [id])).rowCount) throw ApiError.notFound('Booking not found')
  return { noted: true }
}
export const sentBody = z.object({ what: z.enum(['details', 'reminder']), sent: z.boolean() })
/** "Mark as sent" (sent: false = undo): only for a message that was opened in WhatsApp for this stay */
export async function markSent(table, id, { what, sent }) {
  if (what === 'reminder' && table !== 'bookings') throw ApiError.badRequest('Bookings of other sites have no payment reminder')
  const [col, opened] = what === 'details' ? ['detailsDoneAt', `"detailsSentAt" IS NOT NULL AND "detailsFor" = "propertyId" || ' ' || "checkIn"`] : ['remindedDoneAt', `"remindedAt" IS NOT NULL AND "remindedVia" = 'whatsapp'`]
  const { rows: [b] } = await query(`UPDATE ${table} SET "${col}" = CASE WHEN $2::boolean THEN now() END WHERE id = $1 AND ${opened} RETURNING "${col}" AS at`, [id, sent])
  if (b) return { sentAt: b.at }
  if (!(await query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).rowCount) throw ApiError.notFound('Booking not found')
  throw ApiError.badRequest('Open the message in WhatsApp first, then mark it as sent')
}
/** every booking of one property */
export const bookingsOf = property => bookingRows('"propertyId" = $1', [property])

// ---- who blocked a date by hand (property.bookedDates / a room's own calendar) ----
const ARR = v => `CASE WHEN jsonb_typeof(${v}) = 'array' THEN ${v} ELSE '[]'::jsonb END`
const NOW_BLOCKED = `SELECT "publicId" AS pid, '' AS room, d AS day FROM properties, jsonb_array_elements_text(${ARR('"bookedDates"')}) d
  UNION SELECT "publicId", coalesce(r->>'name', ''), d FROM properties, jsonb_array_elements(${ARR('"roomTypes"')}) r, jsonb_array_elements_text(${ARR(`r->'bookedDates'`)}) d`
/** After a save: dates newly blocked get this name, dates opened again are forgotten. '' = not known (blocked before names were kept) */
export async function noteBlocks(by) {
  try {
    const opened = await query(`DELETE FROM blocked_by b WHERE NOT EXISTS (SELECT 1 FROM (${NOW_BLOCKED}) n WHERE n.pid = b."propertyId" AND n.room = b.room AND n.day = b.day) RETURNING "propertyId", room, day`)
    const blocked = await query(`INSERT INTO blocked_by ("propertyId", room, day, by) SELECT pid, room, day, $1 FROM (${NOW_BLOCKED}) n ON CONFLICT DO NOTHING RETURNING "propertyId", room, day`, [by])
    await noteBlocked(blocked.rows, opened.rows)
    tellSites() // also when only the number of rooms was changed
  } catch (e) { console.error('Noting who blocked dates failed:', e?.message ?? e) } // the save itself worked
}
export const blockedBy = async id => (await query('SELECT room, day, by, at FROM blocked_by WHERE "propertyId" = $1 ORDER BY day', [id])).rows

// Dates blocked by hand become available; bookings on them stay. Only the dates sent, read under a lock: nothing else in the property changes.
// → { id, fields, unblocked, room, version, from } for the open admin page
export async function freeDates({ propertyId, room, dates }, by) {
  const done = await tx(async () => {
    await lockDates(propertyId)
    const p = (await query('SELECT "bookedDates", "roomTypes" FROM properties WHERE "publicId" = $1 AND "deletedAt" IS NULL FOR UPDATE', [propertyId])).rows[0]
    if (!p) throw ApiError.notFound('Property not found')
    const had = (room ? (p.roomTypes ?? []).filter(r => r.name === room).flatMap(r => r.bookedDates ?? []) : p.bookedDates ?? []), unblocked = dates.filter(d => had.includes(d))
    if (!unblocked.length) throw ApiError.badRequest('These dates are not blocked any more. Reload the page to see the dates as they are now.')
    const rest = l => (l ?? []).filter(d => !unblocked.includes(d))
    await propertyRepository.update(propertyId, room ? { roomTypes: p.roomTypes.map(r => (r.name === room ? { ...r, bookedDates: rest(r.bookedDates) } : r)) } : { bookedDates: rest(p.bookedDates) })
    const version = await settingsRepository.bumpVersion()
    return { id: propertyId, fields: {}, unblocked, ...(room && { room }), version: String(version), from: String(version - 1) }
  })
  await noteBlocks(by)
  return done
}
const freeDatesBody = z.object({ propertyId: z.string().trim().min(1).max(20), room: z.string().max(200).default(''), dates: z.array(z.string().refine(isValidDate, 'Invalid date')).min(1).max(1000) }).strict()

const NO_STORE = (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() }
const idParam = z.object({ id: z.string().refine(isId, 'Invalid id') })
// /api/v1/admin/platform-bookings — admin only
export const platformRouter = Router()
platformRouter.use(authenticate, authorize('admin'), NO_STORE, idempotent)
platformRouter.post('/', validate({ body: platformBody }), h(async (req, res) => ok(res, await platformService.create(req.body, req.user.name), 201)))
platformRouter.post('/free-dates', validate({ body: freeDatesBody }), h(async (req, res) => ok(res, await freeDates(req.body, req.user.name))))
platformRouter.put('/:id', validate({ params: idParam, body: platformBody }), h(async (req, res) => ok(res, await platformService.update(req.params.id, req.body))))
platformRouter.patch('/:id/status', validate({ params: idParam, body: statusBody }), h(async (req, res) => ok(res, await platformService.setStatus(req.params.id, req.body))))
platformRouter.patch('/:id/no-show', validate({ params: idParam, body: noShowBody }), h(async (req, res) => ok(res, await platformService.noShow(req.params.id, req.body))))
platformRouter.patch('/:id/diesel', validate({ params: idParam, body: dieselBody }), h(async (req, res) => ok(res, await setDiesel('platform_bookings', req.params.id, req.body))))
platformRouter.post('/:id/details-sent', validate({ params: idParam }), h(async (req, res) => ok(res, await markDetailsSent('platform_bookings', req.params.id))))
platformRouter.patch('/:id/sent', validate({ params: idParam, body: sentBody }), h(async (req, res) => ok(res, await markSent('platform_bookings', req.params.id, req.body))))
platformRouter.delete('/:id', validate({ params: idParam }), h(async (req, res) => { await platformService.remove(req.params.id); res.status(204).end() }))
platformRouter.get('/report', validate({ query: z.object({ year: z.string().regex(/^20\d\d$/, 'Invalid year') }) }), h(async (req, res) => ok(res, await reportOfYear(req.query.year))))
platformRouter.get('/calendar', validate({ query: z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Invalid month') }) }), h(async (req, res) => ok(res, await bookingsOfMonth(req.query.month))))
platformRouter.get('/booked', validate({ query: z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Invalid month') }) }), h(async (req, res) => ok(res, await bookedInMonth(req.query.month))))
platformRouter.get('/upcoming', validate({ query: z.object({ from: z.string().refine(isValidDate, 'Invalid date') }) }), h(async (req, res) => ok(res, await upcomingBookings(req.query.from))))
platformRouter.get('/completed', validate({ query: z.object({ to: z.string().refine(isValidDate, 'Invalid date') }) }), h(async (req, res) => ok(res, await completedBookings(req.query.to))))
platformRouter.get('/off', h(async (_req, res) => ok(res, await offBookings())))
platformRouter.get('/of/:property', validate({ params: z.object({ property: z.string().min(1).max(20) }) }), h(async (req, res) => ok(res, await bookingsOf(req.params.property))))
platformRouter.get('/blocked-by/:property', validate({ params: z.object({ property: z.string().min(1).max(20) }) }), h(async (req, res) => ok(res, await blockedBy(req.params.property))))
