import { propertyService as s } from './property.service.js'
import { cached } from '../../utils/redis.js'
import { ok } from '../../utils/response.js'

import { publicProperty } from '../../utils/strictRules.js'
import { noteBlocks } from '../bookings/platform.js'
import { withBookingDates } from '../bookings/booking.dates.js'

// who blocked / opened dates is noted after every change of a property
const noted = async (req, r) => { await noteBlocks(req.user.name); return r }

export const propertyController = {
  // ?page=1&limit=20 → one page with "meta"; without them the whole list, as before
  listPublic: async (req, res) => {
    const all = await cached('properties', 60, async () => withBookingDates((await s.listPublic()).map(publicProperty)))
    const { page, limit } = req.query
    if (!page && !limit) return ok(res, all)
    const n = limit ?? 20, p = page ?? 1
    ok(res, all.slice((p - 1) * n, p * n), 200, { page: p, limit: n, total: all.length, pages: Math.max(1, Math.ceil(all.length / n)) })
  },
  getPublic: async (req, res) => ok(res, (await withBookingDates([publicProperty(await s.getPublic(req.params.id))]))[0]),
  listAdmin: async (req, res) => ok(res, await s.listAdmin({ includeTrash: req.query.include === 'trash' })),
  create: async (req, res) => ok(res, await noted(req, await s.create(req.body)), 201),
  update: async (req, res) => ok(res, await noted(req, await s.update(req.params.id, req.body))),
  hide: async (req, res) => ok(res, await s.setHidden(req.params.id, true)),
  unhide: async (req, res) => ok(res, await s.setHidden(req.params.id, false)),
  remove: async (req, res) => ok(res, await s.softDelete(req.params.id)),
  restore: async (req, res) => ok(res, await s.restore(req.params.id)),
  purge: async (req, res) => { await s.purge(req.params.id); res.status(204).end() },
  availability: async (req, res) => ok(res, await noted(req, await s.availability(req.params.id, req.body))),
  reorder: async (req, res) => ok(res, await s.reorder(req.body.ids)),
}
