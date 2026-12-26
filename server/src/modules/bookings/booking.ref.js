// Booking IDs: property code + month of check-in + number, e.g. FM001-JAN-001. Same rules as app/admin/BookingIdInput.tsx.
// The number goes on in the next year too, so an ID is never given twice. Bookings from before (shown as BS-0001) get one at start.
import { query, tx } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
export const REF_RE = new RegExp(`^(FM|HL|AB)\\d{3,4}-(${MONTHS.join('|')})-\\d{1,4}$`)
/** the booking ID as text in SQL */
export const REF = `coalesce(ref, 'BS-' || lpad(seq::text, greatest(4, length(seq::text)), '0'))`
/** "fm001-jan-7" → "FM001-JAN-007" */
export const cleanRef = s => s.trim().toUpperCase().replace(/-0*(\d+)$/, (_, n) => `-${n.padStart(3, '0')}`)
const prefixOf = b => (/^(FM|HL|AB)\d{3,4}$/.test(b.propertyCode ?? '') ? `${b.propertyCode}-${MONTHS[Number(b.checkIn.slice(5, 7)) - 1]}-` : null)

async function nextRef(prefix) {
  const used = new Set((await query('SELECT ref FROM bookings WHERE ref LIKE $1', [`${prefix}%`])).rows.map(r => Number(r.ref.slice(prefix.length))))
  let n = Math.max(0, ...used) + 1
  if (n > 9999) for (n = 1; used.has(n);) n++ // the last number was typed by hand: use a free one
  return prefix + String(n).padStart(3, '0')
}
/** Call inside a transaction: two admins saving at the same moment wait for each other and never get the same ID */
export async function takeRef(b, wanted, ownId = null) {
  await query('SELECT pg_advisory_xact_lock(424243)')
  const prefix = prefixOf(b)
  if (!wanted) return prefix && nextRef(prefix)
  if (!prefix || !wanted.startsWith(prefix)) throw ApiError.badRequest(prefix ? `The booking ID must start with ${prefix.slice(0, -1)} (property and month of check-in)` : 'This property has no property code, so the booking ID cannot be chosen')
  const other = (await query('SELECT "guestName" FROM bookings WHERE ref = $1 AND id IS DISTINCT FROM $2', [wanted, ownId])).rows[0]
  if (other) throw ApiError.badRequest(`Booking ID ${wanted} is already used by ${other.guestName}. Next free: ${await nextRef(prefix)}`)
  return wanted
}
export const usedRefs = async () => (await query('SELECT id, ref, "guestName" FROM bookings WHERE ref IS NOT NULL')).rows

/** At start: bookings from before these IDs get one, oldest first; nothing else in them changes. Without a property code they stay BS-0001 */
export const giveOldRefs = () => tx(async () => {
  let n = 0
  for (const b of (await query('SELECT id, "propertyCode", "checkIn" FROM bookings WHERE ref IS NULL ORDER BY seq')).rows) {
    const ref = await takeRef(b)
    if (ref) { await query('UPDATE bookings SET ref = $2 WHERE id = $1', [b.id, ref]); n++ }
  }
  return n
})
