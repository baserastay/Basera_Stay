// User record (PostgreSQL table "users"). A loaded user is a plain object with:
//   _id / id (same value), the columns, toJSON() (what the API may show) and save() (writes changed fields back).
import { query, q, setClause } from '../../config/db.js'

export const ROLES = ['user', 'admin', 'viewer']
export const STATUSES = ['active', 'blocked']

// columns that may be written (id / createdAt are never changed after creation)
export const USER_COLUMNS = ['name', 'email', 'username', 'phone', 'password', 'role', 'status', 'blockedReason', 'blockedAt',
  'tokenVersion', 'lastLoginAt', 'failedLogins', 'lockUntil']
const SECRET = new Set(['password', 'tokenVersion', 'failedLogins', 'lockUntil'])

// same clean-up the old schema did on every write
export function normalizeUser(v) {
  const out = { ...v }
  for (const k of ['name', 'phone', 'email', 'username']) if (typeof out[k] === 'string') out[k] = out[k].trim()
  for (const k of ['email', 'username']) if (typeof out[k] === 'string') out[k] = out[k].toLowerCase()
  return out
}

export function toUser(row) {
  if (!row) return null
  const u = { ...row, _id: row.id }
  Object.defineProperties(u, {
    // Never send secrets to the client; absent fields stay absent (not null)
    toJSON: { enumerable: false, value() {
      const out = {}
      for (const [k, v] of Object.entries(this)) if (k !== '_id' && !SECRET.has(k) && v !== null && v !== undefined) out[k] = v
      return out
    } },
    // Writes every column of this object back (used after changing fields in code: u.password = …; await u.save())
    save: { enumerable: false, async value() {
      const values = normalizeUser(Object.fromEntries(USER_COLUMNS.map(k => [k, this[k] === undefined ? null : this[k]])))
      const params = []
      const sets = setClause(values, params)
      params.push(this.id)
      const { rows } = await query(`UPDATE users SET ${sets.join(', ')}, ${q('updatedAt')} = now() WHERE id = $${params.length} RETURNING *`, params)
      Object.assign(this, rows[0])
      return this
    } },
    // ensureAdmin compatibility: u.set({ … })
    set: { enumerable: false, value(patch) { Object.assign(this, patch); return this } },
  })
  return u
}
