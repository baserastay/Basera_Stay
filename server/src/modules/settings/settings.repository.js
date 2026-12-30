// Data access for the site settings row (PostgreSQL table "settings", key 'site')
import { query, tx, q } from '../../config/db.js'
import { toSettings, SECTIONS } from './settings.model.js'

const KEY = 'site'
const ensureRow = () => query('INSERT INTO settings (key) VALUES ($1) ON CONFLICT (key) DO NOTHING', [KEY])

const isPlainObject = v => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
// { title: 'x', nested: { a: 1 } } laid over the stored object; arrays are leaves: when sent they replace the stored array
function deepMerge(base, patch) {
  const out = { ...(isPlainObject(base) ? base : {}) }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    out[k] = isPlainObject(v) ? deepMerge(out[k], v) : v
  }
  return out
}

export const settingsRepository = {
  // Always returns the settings (the row is created the very first time)
  async get() {
    let row = (await query('SELECT * FROM settings WHERE key = $1', [KEY])).rows[0]
    if (!row) { await ensureRow(); row = (await query('SELECT * FROM settings WHERE key = $1', [KEY])).rows[0] }
    return toSettings(row)
  },
  // Inside a transaction: the same, and nobody else can save the content until it ends
  async lock() {
    await ensureRow()
    return toSettings((await query('SELECT * FROM settings WHERE key = $1 FOR UPDATE', [KEY])).rows[0])
  },
  // Partial update: only the fields that were sent change. Counts as a content change (version bump).
  async update(patch) {
    const sections = Object.keys(patch).filter(k => SECTIONS.includes(k) && patch[k] !== undefined)
    if (!sections.length) return this.get()
    return tx(async () => {
      await ensureRow()
      const cur = (await query('SELECT * FROM settings WHERE key = $1 FOR UPDATE', [KEY])).rows[0]
      const params = [KEY]
      const sets = sections.map(k => { params.push(JSON.stringify(deepMerge(cur[k], patch[k]))); return `${q(k)} = $${params.length}` })
      const { rows } = await query(`UPDATE settings SET ${sets.join(', ')}, "contentVersion" = "contentVersion" + 1, "updatedAt" = now() WHERE key = $1 RETURNING *`, params)
      return toSettings(rows[0])
    })
  },
  // Full save of the admin panel: the sections that were sent are replaced as a whole, version +1,
  // property counter raised to at least maxId. Returns the new version.
  async saveSections(sections, maxId) {
    await ensureRow()
    const params = [KEY, maxId]
    const sets = Object.entries(sections).filter(([k]) => SECTIONS.includes(k)).map(([k, v]) => { params.push(JSON.stringify(v)); return `${q(k)} = $${params.length}` })
    const { rows } = await query(
      `UPDATE settings SET ${[...sets, '"contentVersion" = "contentVersion" + 1', '"propertySeq" = GREATEST("propertySeq", $2)', '"updatedAt" = now()'].join(', ')} WHERE key = $1 RETURNING "contentVersion"`,
      params,
    )
    return rows[0].contentVersion
  },
  // Every content write outside the full save calls this, so a stale admin-panel save gets 409 instead of reverting it
  // (one upsert each: creates the row if missing, otherwise updates it)
  async bumpVersion() {
    const r = await query('INSERT INTO settings (key, "contentVersion") VALUES ($1, 1) ON CONFLICT (key) DO UPDATE SET "contentVersion" = settings."contentVersion" + 1 RETURNING "contentVersion"', [KEY])
    return r.rows[0].contentVersion // the new version
  },
  // Next free numeric property id, never one that was used before (atomic: two creates get different ids)
  async raisePropertySeq(n) {
    await query('INSERT INTO settings (key, "propertySeq") VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET "propertySeq" = GREATEST(settings."propertySeq", EXCLUDED."propertySeq")', [KEY, n])
  },
  async nextPropertySeq(maxExisting) {
    await this.raisePropertySeq(maxExisting)
    return (await query('UPDATE settings SET "propertySeq" = "propertySeq" + 1 WHERE key = $1 RETURNING "propertySeq"', [KEY])).rows[0].propertySeq
  },
}
