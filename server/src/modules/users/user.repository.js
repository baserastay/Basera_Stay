// Data access only: no business rules here. (PostgreSQL table "users")
import { query, newId, isId, q, setClause } from '../../config/db.js'
import { toUser, normalizeUser, USER_COLUMNS } from './user.model.js'

const escapeLike = s => s.replace(/[\\%_]/g, '\\$&')
const ALLOWED = new Set(USER_COLUMNS)
const SORTABLE = new Set(['createdAt', 'name', 'lastLoginAt', 'email'])

// { status: 'active', role: 'admin', createdAt: { $gte: date } } → WHERE …
function where(filter = {}, params) {
  const parts = []
  for (const [k, v] of Object.entries(filter)) {
    if (!['role', 'status', 'createdAt'].includes(k)) throw new Error(`Unsupported user filter: ${k}`)
    if (v && typeof v === 'object' && !(v instanceof Date) && '$gte' in v) { params.push(v.$gte); parts.push(`${q(k)} >= $${params.length}`) }
    else { params.push(v); parts.push(`${q(k)} = $${params.length}`) }
  }
  return parts.length ? `WHERE ${parts.join(' AND ')}` : ''
}

const one = async (sql, params) => toUser((await query(sql, params)).rows[0])

export const userRepository = {
  findById: id => (isId(id) ? one('SELECT * FROM users WHERE id = $1', [id]) : Promise.resolve(null)),
  findByIdWithPassword(id) { return this.findById(id) },
  findByLogin: login => {
    const v = login.trim().toLowerCase()
    return one(`SELECT * FROM users WHERE ${v.includes('@') ? 'email' : 'username'} = $1`, [v])
  },
  existsByEmail: async email => (await query('SELECT 1 FROM users WHERE email = $1', [email.trim().toLowerCase()])).rowCount > 0,
  existsByUsername: async username => (await query('SELECT 1 FROM users WHERE username = $1', [username.trim().toLowerCase()])).rowCount > 0,

  async create(data) {
    const v = normalizeUser(Object.fromEntries(Object.entries(data).filter(([k, x]) => ALLOWED.has(k) && x !== undefined)))
    const cols = ['id', ...Object.keys(v)]
    const params = [data.id ?? newId(), ...Object.values(v)]
    return one(`INSERT INTO users (${cols.map(q).join(', ')}) VALUES (${params.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, params)
  },

  // data: plain fields, and/or { $set: {…}, $unset: { field: 1 }, $inc: { field: n } } (same shapes the services always used)
  async updateById(id, data) {
    if (!isId(String(id))) return null
    const set = {}, inc = {}, unset = []
    for (const [k, v] of Object.entries(data)) {
      if (k === '$set') Object.assign(set, v)
      else if (k === '$unset') unset.push(...Object.keys(v))
      else if (k === '$inc') Object.assign(inc, v)
      else if (v !== undefined) set[k] = v
    }
    for (const k of [...Object.keys(set), ...Object.keys(inc), ...unset]) if (!ALLOWED.has(k)) throw new Error(`Unknown user field: ${k}`)
    const params = []
    const sets = [
      ...setClause(normalizeUser(set), params),
      ...unset.map(k => `${q(k)} = NULL`),
      ...Object.entries(inc).map(([k, n]) => { params.push(n); return `${q(k)} = ${q(k)} + $${params.length}` }),
      `${q('updatedAt')} = now()`,
    ]
    params.push(String(id))
    return one(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params)
  },
  deleteById: async id => (isId(String(id)) ? toUser((await query('DELETE FROM users WHERE id = $1 RETURNING *', [String(id)])).rows[0]) : null),
  /** any account whose password is still stored in the old way (see utils/password.js) */
  bcryptInUse: async () => (await query(`SELECT 1 FROM users WHERE password LIKE '$2%' LIMIT 1`)).rowCount > 0,
  countActiveAdmins: async () => Number((await query(`SELECT count(*) FROM users WHERE role = 'admin' AND status = 'active'`)).rows[0].count),
  // Overview numbers in one query instead of five
  async stats(since) {
    const { rows } = await query(`SELECT count(*) AS total, count(*) FILTER (WHERE status = 'active') AS active, count(*) FILTER (WHERE status = 'blocked') AS blocked,
      count(*) FILTER (WHERE role = 'admin') AS admins, count(*) FILTER (WHERE "createdAt" >= $1) AS "newSince" FROM users`, [since])
    return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, Number(v)]))
  },
  async count(filter = {}) {
    const params = []
    return Number((await query(`SELECT count(*) FROM users ${where(filter, params)}`, params)).rows[0].count)
  },

  async list({ search, role, status, page, limit, sort }) {
    const params = []
    const parts = []
    if (role === 'team') parts.push("role IN ('admin', 'viewer')")
    else if (role) { params.push(role); parts.push(`role = $${params.length}`) }
    if (status) { params.push(status); parts.push(`status = $${params.length}`) }
    if (search) {
      params.push(`%${escapeLike(search)}%`)
      const n = params.length
      parts.push(`(name ILIKE $${n} OR email ILIKE $${n} OR phone ILIKE $${n} OR username ILIKE $${n})`)
    }
    const w = parts.length ? `WHERE ${parts.join(' AND ')}` : ''
    // sort: { createdAt: -1 } style; unknown → oldest first (the order users were added)
    const order = Object.entries(sort ?? {}).filter(([k]) => SORTABLE.has(k)).map(([k, d]) => `${q(k)} ${d < 0 ? 'DESC' : 'ASC'} NULLS LAST`)
    const [items, total] = await Promise.all([
      query(`SELECT * FROM users ${w} ORDER BY ${[...order, `${q('createdAt')} ASC`, 'id ASC'].join(', ')} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, (page - 1) * limit]),
      query(`SELECT count(*) FROM users ${w}`, params),
    ])
    return { items: items.rows.map(toUser), total: Number(total.rows[0].count) }
  },
}
