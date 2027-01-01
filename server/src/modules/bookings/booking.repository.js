// Data access for bookings and the ID photos guests upload (PostgreSQL tables "bookings", "booking_guest_ids")
import crypto from 'node:crypto'
import { query, tx, newId, isId, q } from '../../config/db.js'
import { RECEIVED, TOTAL } from './booking.dates.js'
import { REF, takeRef } from './booking.ref.js'
import { extrasTotal } from '../../utils/extras.js'
import { seal, open } from '../../utils/secretBox.js'

const COLUMNS = ['status', 'propertyId', 'propertyCode', 'propertyTitle', 'guestName', 'phone', 'email', 'checkIn', 'checkOut', 'finalAmount', 'tokenAmount']
const DETAILS = ['bookingDate', 'checkInTime', 'checkOutTime', 'visitors', 'staying', 'idType', 'extras', 'wifiName', 'wifiPassword', 'caretakerName', 'caretakerPhone', 'upiId', 'upiName', 'moreEmails', 'morePhones', 'rules', 'propertyRules', 'notes', 'room', 'rooms']
const newToken = () => crypto.randomBytes(24).toString('base64url') // 32 characters, cannot be guessed
const escapeLike = s => s.replace(/[\\%_]/g, '\\$&')

function toBooking(row) {
  if (!row) return null
  const { details, aadhaar, seq, idCount, site, ...rest } = row, paid = rest.payments.reduce((n, p) => n + p.amount, rest.tokenAmount), total = rest.finalAmount + rest.extrasAmount
  return { ...rest, ...details, ...site, ref: rest.ref ?? `BS-${String(seq).padStart(4, '0')}`, aadhaar: aadhaar ? open(aadhaar).toString('utf8') : '', total, paid, balance: total - paid, ...(idCount !== undefined && { idCount: Number(idCount) }) }
}
/** of a booking from another site: what only its platform row knows */
const SITE = `(SELECT jsonb_build_object('platform', s.platform, 'reference', s.reference, 'commission', s.commission, 'paymentStatus', s."paymentStatus", 'siteNotes', s.notes, 'synced', s."extProvider", 'siteEmailedAt', CASE WHEN s."emailedFor" = s."propertyId" || ' ' || s."checkIn" THEN s."emailedAt" END) FROM platform_bookings s WHERE s.id = b."platformId") AS site`
const toRow = b => ({
  ...Object.fromEntries(COLUMNS.map(k => [k, b[k]])),
  extrasAmount: extrasTotal(b.extras),
  payments: JSON.stringify(b.payments ?? []),
  aadhaar: b.aadhaar ? seal(b.aadhaar) : null,
  details: JSON.stringify(Object.fromEntries(DETAILS.map(k => [k, b[k]]))),
})
const COUNT = '(SELECT count(*) FROM booking_guest_ids g WHERE g."bookingId" = b.id) AS "idCount"'
const one = async (where, params) => toBooking((await query(`SELECT b.*, ${COUNT}, ${SITE} FROM bookings b WHERE ${where}`, params)).rows[0])

export const bookingRepository = {
  /** without b.ref the booking gets the next free ID */
  create: (b, by = '') => tx(async () => {
    const v = { ref: await takeRef(b, b.ref), id: newId(), createdBy: by, pdfToken: newToken(), idToken: newToken(), ...toRow(b), ...(b.platformId && { platformId: b.platformId }) }
    const cols = Object.keys(v)
    await query(`INSERT INTO bookings (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(v))
    return bookingRepository.findById(v.id)
  }),
  /** the full booking of a booking from another site → its id, or undefined */
  ofPlatform: async platformId => (await query('SELECT id FROM bookings WHERE "platformId" = $1', [platformId])).rows[0]?.id,
  /** as its platform row is now: cancelled, no-show, nights opened by hand */
  takeState: id => query('UPDATE bookings b SET status = s.status, "noShowKept" = s."noShowKept", "openDates" = s."openDates" FROM platform_bookings s WHERE b.id = $1 AND s.id = b."platformId"', [id]),
  /** b.ref only when the admin chose another ID */
  update: (id, b) => tx(async () => {
    const v = { ...toRow(b), ...(b.ref && { ref: await takeRef(b, b.ref, id) }) }, cols = Object.keys(v)
    // other dates / property / status: nights opened by hand are closed again
    const same = ['propertyId', 'checkIn', 'checkOut', 'status'].map(k => `${q(k)} = $${cols.indexOf(k) + 2}`).join(' AND ')
    await query(`UPDATE bookings SET ${cols.map((k, i) => `${q(k)} = $${i + 2}`).join(', ')}, "openDates" = CASE WHEN ${same} THEN "openDates" ELSE '[]' END,
      "noShowKept" = CASE WHEN "noShowKept" IS NOT NULL AND ${same} THEN least("noShowKept", $${cols.indexOf('finalAmount') + 2}::int + $${cols.indexOf('extrasAmount') + 2}::int) END, "updatedAt" = now() WHERE id = $1`, [id, ...Object.values(v)])
    return bookingRepository.findById(id)
  }),
  setStatus: (id, status) => query(`UPDATE bookings SET "openDates" = CASE WHEN status = $2 THEN "openDates" ELSE '[]' END, "noShowKept" = NULL, status = $2, "updatedAt" = now() WHERE id = $1`, [id, status]),
  setOpenDates: (id, dates, kind) => query(`UPDATE ${kind === 'platform' ? 'platform_bookings' : 'bookings'} SET "openDates" = $2 WHERE id = $1`, [id, JSON.stringify(dates)]),
  /** false when it is more than what is left (checked and stored in one statement) */
  addPayment: async (id, p) => (await query(`UPDATE bookings SET payments = payments || $2::jsonb, "updatedAt" = now() WHERE id = $1 AND ${RECEIVED} + $3 <= ${TOTAL}`, [id, JSON.stringify([p]), p.amount])).rowCount > 0,
  removePayment: async (id, pid) => (await query(`UPDATE bookings SET payments = (SELECT coalesce(jsonb_agg(x), '[]') FROM jsonb_array_elements(payments) x WHERE x->>'id' <> $2), "updatedAt" = now() WHERE id = $1 AND payments @> jsonb_build_array(jsonb_build_object('id', $2::text))`, [id, pid])).rowCount > 0,
  /** Inside a transaction: nobody else can change this booking until it ends. Gives the time of its last change. */
  lock: async id => (await query('SELECT "updatedAt" FROM bookings WHERE id = $1 FOR UPDATE', [id])).rows[0]?.updatedAt,
  findById: id => (isId(id) ? one('b.id = $1', [id]) : Promise.resolve(null)),
  findByPdfToken: t => one('b."pdfToken" = $1', [t]),
  findByIdToken: t => one('b."idToken" = $1', [t]),
  markEmailed: id => query('UPDATE bookings SET "emailedAt" = now() WHERE id = $1', [id]),
  /** confirmed bookings with money left to pay, next check-in first */
  due: async () => (await query(`SELECT b.*, ${SITE} FROM bookings b WHERE status = 'confirmed' AND "noShowKept" IS NULL AND ${TOTAL} > ${RECEIVED} ORDER BY "checkIn", "createdAt"`)).rows.map(toBooking),
  /** own confirmed bookings with check-in on this day or later */
  arriving: async from => (await query(`SELECT b.* FROM bookings b WHERE "platformId" IS NULL AND status = 'confirmed' AND "noShowKept" IS NULL AND "checkIn" >= $1 ORDER BY "checkIn", "createdAt"`, [from])).rows.map(toBooking),
  // "updatedAt" stays: a reminder is no change of the booking, a form that is open can still be saved
  markReminded: (id, via) => query('UPDATE bookings SET "remindedAt" = now(), "remindedDoneAt" = NULL, "remindedVia" = $2 WHERE id = $1', [id, via]),
  // its ID photos go with it (ON DELETE CASCADE), and its Drive folder
  remove: async id => (await query(`WITH gone AS (DELETE FROM bookings WHERE id = $1 RETURNING id, "driveFolderId"),
    d AS (INSERT INTO drive_deletes (id, kind) SELECT "driveFolderId", 'folder' FROM gone WHERE "driveFolderId" IS NOT NULL ON CONFLICT DO NOTHING) SELECT id FROM gone`, [id])).rowCount > 0,
  async list({ search, page, limit }) {
    const params = []
    let w = ''
    if (search) {
      params.push(`%${escapeLike(search)}%`)
      w = `WHERE ("guestName" ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1 OR details->>'moreEmails' ILIKE $1 OR details->>'morePhones' ILIKE $1 OR "propertyTitle" ILIKE $1 OR EXISTS (SELECT 1 FROM platform_bookings s WHERE s.id = b."platformId" AND (s.reference ILIKE $1 OR s.platform ILIKE $1)) OR "propertyCode" ILIKE $1 OR ${REF} ILIKE $1 OR 'BS-' || lpad(seq::text, greatest(4, length(seq::text)), '0') = upper($${params.push(search.trim())}))`
    }
    const [items, total] = await Promise.all([
      query(`SELECT b.*, ${COUNT}, ${SITE} FROM bookings b ${w} ORDER BY "createdAt" DESC, seq DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, (page - 1) * limit]),
      query(`SELECT count(*) FROM bookings b ${w}`, params),
    ])
    return { items: items.rows.map(toBooking), total: Number(total.rows[0].count) }
  },

  /** At start, once ever: bookings made before Wi-Fi / caretaker were kept in the property fill the empty ones (latest booking) */
  fillPropertiesOnce: async () => (await query(
    `WITH once AS (INSERT INTO data_fixes (name) VALUES ('booking-wifi') ON CONFLICT DO NOTHING RETURNING name),
          last AS (SELECT DISTINCT ON ("propertyId") "propertyId", details FROM bookings WHERE status = 'confirmed' ORDER BY "propertyId", "updatedAt" DESC)
     UPDATE properties p SET ${['wifiName', 'wifiPassword', 'caretakerName', 'caretakerPhone'].map(k => `"${k}" = CASE WHEN p."${k}" = '' THEN coalesce(last.details->>'${k}', '') ELSE p."${k}" END`).join(', ')}
     FROM last WHERE last."propertyId" = p."publicId" AND EXISTS (SELECT 1 FROM once)`)).rowCount,

  // ---- guests' IDs ----
  listIds: async bookingId => (await query('SELECT id, name, phone, email, "idType", front IS NOT NULL AS "hasPhotos", back IS NOT NULL AS "hasBack", "driveFront", "driveBack", "createdAt" FROM booking_guest_ids WHERE "bookingId" = $1 ORDER BY "createdAt", id', [bookingId])).rows,
  /** false when the booking already has `max` IDs (checked and stored in one statement) */
  async addId(bookingId, { name, phone, email, idType, front, back }, max) {
    const r = await query(
      `INSERT INTO booking_guest_ids (id, "bookingId", name, "idType", front, back, phone, email)
       SELECT $1, $2, $3, $4, $5, $6, $8, $9 WHERE (SELECT count(*) FROM booking_guest_ids WHERE "bookingId" = $2) < $7`,
      [newId(), bookingId, name, idType, seal(front), back ? seal(back) : null, max, phone, email])
    return r.rowCount > 0
  },
  async photo(bookingId, guestId, side) {
    const r = (await query(`SELECT ${side === 'back' ? 'back' : 'front'} AS img FROM booking_guest_ids WHERE id = $1 AND "bookingId" = $2`, [guestId, bookingId])).rows[0]
    return r?.img ? open(r.img) : null
  },
  /** Empties the photos of stays that ended `days` days ago or more (India date) → how many IDs.
   *  A booking edited in the last 24 hours is left for later, so a mistyped check-out date can still be corrected. */
  purgePhotos: async days => (await query(
    `WITH old AS (SELECT id, "driveFolderId" FROM bookings WHERE "updatedAt" < now() - interval '24 hours'
       AND "checkOut" <= to_char((now() AT TIME ZONE 'Asia/Kolkata') - make_interval(days => $1), 'YYYY-MM-DD')),
     d AS (INSERT INTO drive_deletes (id, kind) SELECT "driveFolderId", 'folder' FROM old WHERE "driveFolderId" IS NOT NULL ON CONFLICT DO NOTHING),
     f AS (UPDATE bookings SET "driveFolderId" = NULL, "driveFolderName" = NULL, "drivePdfFor" = NULL WHERE "driveFolderId" IS NOT NULL AND id IN (SELECT id FROM old))
     UPDATE booking_guest_ids g SET front = NULL, back = NULL, "driveFront" = NULL, "driveBack" = NULL FROM old
     WHERE old.id = g."bookingId" AND (g.front IS NOT NULL OR g."driveFront" IS NOT NULL)`, [days])).rowCount,
  removeId: async (bookingId, guestId) => (await query(`WITH gone AS (DELETE FROM booking_guest_ids WHERE id = $1 AND "bookingId" = $2 RETURNING id, "driveFront", "driveBack"),
    d AS (INSERT INTO drive_deletes (id, kind) SELECT f, 'file' FROM gone, unnest(ARRAY["driveFront", "driveBack"]) f WHERE f IS NOT NULL ON CONFLICT DO NOTHING) SELECT id FROM gone`, [guestId, bookingId])).rowCount > 0,
}
