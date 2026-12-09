// Data access for properties (PostgreSQL table "properties")
import { query, tx, q, setClause } from '../../config/db.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { toProperty, cleanProperty, PROPERTY_DEFAULTS, PROPERTY_COLUMNS, JSON_COLUMNS } from './property.model.js'

export const MAX_PROPERTIES = 1000 // same limit as the admin panel's full save
export const MAX_BOOKED_DATES = 3000
const numeric = id => (/^\d{1,15}$/.test(id) ? Number(id) : 0)

const LIVE = `"deletedAt" IS NULL`
const BY_ORDER = `ORDER BY "order" ASC, "createdAt" ASC, "publicId" ASC`
const many = async (sql, params) => (await query(sql, params)).rows.map(toProperty)
const one = async (sql, params) => toProperty((await query(sql, params)).rows[0])

// UPDATE … SET from a patch of known columns
function updateSql(id, patch, extraWhere = '') {
  const v = cleanProperty(patch)
  const params = []
  const sets = [...setClause(v, params, JSON_COLUMNS), `"updatedAt" = now()`]
  params.push(id)
  return [`UPDATE properties SET ${sets.join(', ')} WHERE "publicId" = $${params.length} ${extraWhere} RETURNING *`, params]
}

export const propertyRepository = {
  listPublic: () => many(`SELECT * FROM properties WHERE ${LIVE} AND hidden = false ${BY_ORDER}`),
  listLive: () => many(`SELECT * FROM properties WHERE ${LIVE} ${BY_ORDER}`),
  listTrash: () => many(`SELECT * FROM properties WHERE "deletedAt" IS NOT NULL ORDER BY "deletedAt" DESC`),
  findByPublicId: id => one('SELECT * FROM properties WHERE "publicId" = $1', [id]),
  findPublicByPublicId: id => one(`SELECT * FROM properties WHERE "publicId" = $1 AND ${LIVE} AND hidden = false`, [id]),

  async create(data) {
    const v = { ...PROPERTY_DEFAULTS, ...cleanProperty(data) }
    const cols = ['publicId', ...PROPERTY_COLUMNS]
    const params = [data.publicId, ...PROPERTY_COLUMNS.map(k => (JSON_COLUMNS.has(k) && v[k] !== null ? JSON.stringify(v[k]) : v[k]))]
    return one(`INSERT INTO properties (${cols.map(q).join(', ')}) VALUES (${params.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, params)
  },
  update: (id, patch) => one(...updateSql(id, patch)),
  purge: async id => ({ deletedCount: (await query(`DELETE FROM properties WHERE "publicId" = $1 AND "deletedAt" IS NOT NULL`, [id])).rowCount }),
  // filter: { deletedAt: null } (live) or { deletedAt: { $ne: null } } (in Recovery) or {} (all)
  async count(filter = {}) {
    const w = !('deletedAt' in filter) ? '' : filter.deletedAt === null ? `WHERE ${LIVE}` : 'WHERE "deletedAt" IS NOT NULL'
    return Number((await query(`SELECT count(*) FROM properties ${w}`)).rows[0].count)
  },
  all: () => many('SELECT * FROM properties'),

  // Live property only (not in Recovery)
  updateLive: (id, patch) => one(...updateSql(id, patch, `AND ${LIVE}`)),
  // Availability: the row is locked while it changes, so parallel requests never overwrite each other.
  // Returns null when the property is not live or the result would have more than MAX_BOOKED_DATES dates.
  async changeBookedDates(id, { block, unblock }) {
    return tx(async () => {
      const cur = (await query(`SELECT "bookedDates" FROM properties WHERE "publicId" = $1 AND ${LIVE} FOR UPDATE`, [id])).rows[0]
      if (!cur) return null
      const set = new Set(cur.bookedDates ?? [])
      if (block.length) {
        for (const d of block) set.add(d)
        if (set.size > MAX_BOOKED_DATES) return null
      }
      for (const d of unblock) set.delete(d)
      return this.updateLive(id, { bookedDates: [...set].sort() })
    })
  },

  // Highest numeric id in use (0 if none)
  async maxNumericId() {
    const { rows } = await query(`SELECT coalesce(max("publicId"::bigint), 0) AS m FROM properties WHERE "publicId" ~ '^[0-9]{1,15}$'`)
    return Number(rows[0].m)
  },
  numericId: numeric,
  // New ids come from a counter that only goes up, so the id of a permanently deleted property is never given out again
  async nextPublicId() { return String(await settingsRepository.nextPropertySeq(await this.maxNumericId())) },
  async maxOrder() {
    const { rows } = await query(`SELECT max("order") AS m FROM properties WHERE ${LIVE}`)
    return rows[0].m ?? 0
  },
  async setOrder(publicIds) {
    // one statement: each id gets its position in the list (1, 2, 3…)
    await query(`UPDATE properties p SET "order" = o.n FROM unnest($1::text[]) WITH ORDINALITY AS o(id, n) WHERE p."publicId" = o.id`, [publicIds])
  },
  // Replace all properties in one go (the admin panel's "Save"). Call inside a transaction.
  async replaceAll(docs, _session, { keepOtherTrash = false } = {}) {
    const now = new Date()
    const cols = ['publicId', ...PROPERTY_COLUMNS]
    // Bulk upsert: many rows per statement instead of one query per property (keeps under Postgres' 65535-parameter limit)
    const perChunk = Math.floor(60_000 / cols.length)
    const head = `INSERT INTO properties (${cols.map(q).join(', ')}, "createdAt", "updatedAt") VALUES `
    // keeps the original creation date of existing properties
    const tail = ` ON CONFLICT ("publicId") DO UPDATE SET ${PROPERTY_COLUMNS.map(k => `${q(k)} = EXCLUDED.${q(k)}`).join(', ')}, "updatedAt" = EXCLUDED."updatedAt"`
    for (let i = 0; i < docs.length; i += perChunk) {
      const params = [now], rows = []
      for (const d of docs.slice(i, i + perChunk)) {
        const v = { ...PROPERTY_DEFAULTS, ...cleanProperty(d) }
        const vals = [d.publicId, ...PROPERTY_COLUMNS.map(k => (JSON_COLUMNS.has(k) && v[k] !== null ? JSON.stringify(v[k]) : v[k]))]
        rows.push(`(${vals.map(x => { params.push(x); return `$${params.length}` }).join(', ')}, $1, $1)`)
      }
      await query(head + rows.join(', ') + tail, params)
    }
    const keep = docs.map(d => d.publicId)
    // Not in the save at all:
    //  - in Recovery → deleted for good (this is the admin panel's "Delete permanently")
    //  - still live  → moved to Recovery, never destroyed (a stale/buggy/malicious save can't wipe the site)
    if (!keepOtherTrash) await query(`DELETE FROM properties WHERE NOT ("publicId" = ANY($1)) AND "deletedAt" IS NOT NULL`, [keep])
    await query(`UPDATE properties SET "deletedAt" = $2, "order" = 0, "updatedAt" = $2 WHERE NOT ("publicId" = ANY($1)) AND ${LIVE}`, [keep, now])
  },
}
