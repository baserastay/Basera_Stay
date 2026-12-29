// Admin → Draft Properties: what was filled in under "Add New Property" and not created yet. Saved by itself while the admin types.
// A draft has the id its property will get: its photos are already stored under that id, and the cleanup leaves them alone (utils/mediaCleanup.js).
import { Router } from 'express'
import { z } from '../../utils/zod.js'
import { query, tx } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { propertyRepository } from '../properties/property.repository.js'

const params = z.object({ id: z.string().regex(/^\d{1,9}$/, 'Invalid id') })
// The form may be half filled in or wrong, so its fields are not checked here: that happens when the property is created
const body = z.object({
  rev: z.number().int().min(0), // the version this was typed on; 0 = first save
  force: z.boolean().default(false), // the admin chose to replace a newer version
  data: z.object({ d: z.record(z.string(), z.unknown()) }).passthrough(),
}).strict()

// PostgreSQL's jsonb takes no NUL and no half emoji (cut off by a length limit)
const clean = data => JSON.stringify(data, (_, v) => (typeof v === 'string' ? v.replaceAll('\u0000', '').toWellFormed() : v))
const CHANGED = 'This draft was changed in another window or by another admin.'

async function save(id, { rev, force, data }, by) {
  const json = clean(data)
  return tx(async () => {
    const old = (await query('SELECT *, data = $2::jsonb AS same FROM property_drafts WHERE id = $1 FOR UPDATE', [id, json])).rows[0]
    if (!old) {
      if (rev) throw ApiError.notFound('This draft was deleted.')
      const made = (await query('INSERT INTO property_drafts (id, data, "createdBy", "updatedBy") VALUES ($1, $2, $3, $3) ON CONFLICT (id) DO NOTHING RETURNING *', [id, json, by])).rows[0]
      if (!made) throw ApiError.conflict(CHANGED)
      return made
    }
    const { same, ...row } = old
    if (same) return row // sent twice (the first answer never arrived)
    if (old.rev !== rev && !force) throw ApiError.conflict(CHANGED)
    return (await query('UPDATE property_drafts SET data = $2, rev = rev + 1, "updatedBy" = $3, "updatedAt" = now() WHERE id = $1 RETURNING *', [id, json, by])).rows[0]
  })
}

/** All drafts as text: the photos named in it are in use */
export const draftsText = async () => (await query('SELECT data::text AS t FROM property_drafts')).rows.map(r => r.t).join('\n')

// /api/v1/admin/property-drafts — admin only
export const draftRouter = Router()
draftRouter.use(authenticate, authorize('admin'), (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() })
draftRouter.get('/', h(async (_req, res) => ok(res, (await query('SELECT * FROM property_drafts ORDER BY "updatedAt" DESC')).rows)))
/** an id for a new property that nobody else gets, also when the property is never made */
draftRouter.post('/id', h(async (_req, res) => ok(res, { id: await propertyRepository.nextPublicId() }, 201)))
draftRouter.put('/:id', validate({ params, body }), h(async (req, res) => ok(res, await save(req.params.id, req.body, req.user.name))))
draftRouter.delete('/:id', validate({ params }), h(async (req, res) => { await query('DELETE FROM property_drafts WHERE id = $1', [req.params.id]); res.status(204).end() }))
