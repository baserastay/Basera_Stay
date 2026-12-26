// Enquiry record (PostgreSQL table "enquiries")
export const ENQUIRY_STATUSES = ['new', 'contacted', 'closed']
export const ENQUIRY_COLUMNS = ['name', 'phone', 'email', 'propertyId', 'propertyTitle', 'checkIn', 'checkOut', 'guests', 'message', 'source', 'status', 'adminNote', 'readAt', 'user', 'dedupeKey']

export function normalizeEnquiry(v) {
  const out = { ...v }
  for (const k of ['name', 'phone', 'email']) if (typeof out[k] === 'string') out[k] = out[k].trim()
  if (typeof out.email === 'string') out.email = out.email.toLowerCase()
  if (out.user !== undefined && out.user !== null) out.user = String(out.user)
  return out
}

export function toEnquiry(row) {
  if (!row) return null
  const e = { ...row, _id: row.id }
  Object.defineProperty(e, 'toJSON', {
    enumerable: false,
    value() {
      const out = {}
      for (const [k, v] of Object.entries(this)) if (k !== '_id' && k !== 'dedupeKey' && v !== null && v !== undefined) out[k] = v
      return out
    },
  })
  return e
}
