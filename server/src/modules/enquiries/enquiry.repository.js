// Data access for enquiries (PostgreSQL table "enquiries")
import { query, newId, isId, q, setClause, dropNulls } from '../../config/db.js'
import { toEnquiry, normalizeEnquiry, ENQUIRY_COLUMNS } from './enquiry.model.js'

const escapeLike = s => s.replace(/[\\%_]/g, '\\$&')
const ALLOWED = new Set(ENQUIRY_COLUMNS)
const one = async (sql, params) => toEnquiry((await query(sql, params)).rows[0])
const pick = d => normalizeEnquiry(Object.fromEntries(Object.entries(d).filter(([k, v]) => ALLOWED.has(k) && v !== undefined)))

// The live property an enquiry is about: by id, or by name for forms that only send the name (same rule as the Overview); '' = none
const PROP = `COALESCE(
  (SELECT p."publicId" FROM properties p WHERE p."deletedAt" IS NULL AND p."publicId" = e."propertyId"),
  (SELECT p."publicId" FROM properties p WHERE p."deletedAt" IS NULL AND lower(trim(e."propertyTitle")) IN (lower(trim(p.title)), lower(trim(p."cardTitle"))) ORDER BY p."order" DESC LIMIT 1), '')`

export const enquiryRepository = {
  async create(d) {
    const v = pick(d)
    const cols = ['id', ...Object.keys(v)]
    const params = [newId(), ...Object.values(v)]
    return one(`INSERT INTO enquiries (${cols.map(q).join(', ')}) VALUES (${params.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, params)
  },
  findByDedupeKey: key => one('SELECT * FROM enquiries WHERE "dedupeKey" = $1', [key]),
  // after the window the same form may be stored again
  releaseDedupeKeys: (key, before) => query('UPDATE enquiries SET "dedupeKey" = NULL WHERE "dedupeKey" = $1 AND "createdAt" < $2', [key, before]),
  findById: id => (isId(id) ? one('SELECT * FROM enquiries WHERE id = $1', [id]) : Promise.resolve(null)),
  async update(id, patch) {
    if (!isId(id)) return null
    const params = []
    const sets = [...setClause(pick(patch), params), '"updatedAt" = now()']
    params.push(id)
    return one(`UPDATE enquiries SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params)
  },
  delete: id => (isId(id) ? one('DELETE FROM enquiries WHERE id = $1 RETURNING *', [id]) : Promise.resolve(null)),
  async count(f = {}) {
    const params = [], parts = []
    for (const [k, v] of Object.entries(f)) { if (!ALLOWED.has(k)) throw new Error(`Unsupported enquiry filter: ${k}`); params.push(v); parts.push(`${q(k)} = $${params.length}`) }
    return Number((await query(`SELECT count(*) FROM enquiries ${parts.length ? `WHERE ${parts.join(' AND ')}` : ''}`, params)).rows[0].count)
  },
  async list({ status, read, property, search, page, limit }) {
    const params = [], parts = []
    if (status) { params.push(status); parts.push(`status = $${params.length}`) }
    if (read) parts.push(`"readAt" IS ${read === 'yes' ? 'NOT ' : ''}NULL`)
    if (property) { params.push(property === 'other' ? '' : property); parts.push(`${PROP} = $${params.length}`) }
    if (search) {
      params.push(`%${escapeLike(search)}%`)
      const n = params.length
      parts.push(`(name ILIKE $${n} OR phone ILIKE $${n} OR email ILIKE $${n} OR "propertyTitle" ILIKE $${n} OR message ILIKE $${n})`)
    }
    const w = parts.length ? `WHERE ${parts.join(' AND ')}` : ''
    const [items, total] = await Promise.all([
      query(`SELECT * FROM enquiries e ${w} ORDER BY ("readAt" IS NULL) DESC, "createdAt" DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, (page - 1) * limit]),
      query(`SELECT count(*) FROM enquiries e ${w}`, params),
    ])
    return { items: items.rows.map(toEnquiry), total: Number(total.rows[0].count) }
  },
  // total and unread per property ('' = no live property)
  counts: async () => (await query(`SELECT ${PROP} AS "propertyId", count(*)::int AS total, (count(*) FILTER (WHERE "readAt" IS NULL))::int AS unread FROM enquiries e GROUP BY 1`)).rows,
  // Overview tab: the few fields it needs, newest first
  listForDashboard: async () => (await query(`SELECT id, "propertyId", "propertyTitle", status, "createdAt", name, "checkIn", "checkOut", guests, source FROM enquiries ORDER BY "createdAt" DESC, id DESC`)).rows.map(dropNulls), // empty fields left out, not null
}
