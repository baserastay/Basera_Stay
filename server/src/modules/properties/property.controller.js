import { propertyService as s } from './property.service.js'
import { ok } from '../../utils/response.js'

export const propertyController = {
  listPublic: async (_req, res) => ok(res, await s.listPublic()),
  getPublic: async (req, res) => ok(res, await s.getPublic(req.params.id)),
  listAdmin: async (req, res) => ok(res, await s.listAdmin({ includeTrash: req.query.include === 'trash' })),
  create: async (req, res) => ok(res, await s.create(req.body), 201),
  update: async (req, res) => ok(res, await s.update(req.params.id, req.body)),
  hide: async (req, res) => ok(res, await s.setHidden(req.params.id, true)),
  unhide: async (req, res) => ok(res, await s.setHidden(req.params.id, false)),
  remove: async (req, res) => ok(res, await s.softDelete(req.params.id)),
  restore: async (req, res) => ok(res, await s.restore(req.params.id)),
  purge: async (req, res) => { await s.purge(req.params.id); res.status(204).end() },
  availability: async (req, res) => ok(res, await s.availability(req.params.id, req.body)),
  reorder: async (req, res) => ok(res, await s.reorder(req.body.ids)),
}
