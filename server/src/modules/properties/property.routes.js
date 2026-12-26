import { Router } from 'express'
import { z } from '../../utils/zod.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { validate } from '../../middlewares/validate.js'
import { propertyController as c } from './property.controller.js'
import * as v from './property.validation.js'

// /api/v1/properties — public website
export const publicPropertyRouter = Router()
const listQuery = z.object({ page: z.coerce.number().int().min(1).max(10_000).optional(), limit: z.coerce.number().int().min(1).max(100).optional() })
publicPropertyRouter.get('/', validate({ query: listQuery }), h(c.listPublic))
publicPropertyRouter.get('/:id', validate({ params: v.idParam }), h(c.getPublic))

// /api/v1/admin/properties — admin only
export const adminPropertyRouter = Router()
adminPropertyRouter.use(authenticate, authorize('admin'), idempotent)
adminPropertyRouter.get('/', validate({ query: z.object({ include: z.enum(['trash']).optional() }) }), h(c.listAdmin))
adminPropertyRouter.post('/', validate({ body: v.createBody }), h(c.create))
adminPropertyRouter.put('/order', validate({ body: v.orderBody }), h(c.reorder))
adminPropertyRouter.patch('/:id', validate({ params: v.idParam, body: v.updateBody }), h(c.update))
adminPropertyRouter.patch('/:id/hide', validate({ params: v.idParam }), h(c.hide))
adminPropertyRouter.patch('/:id/unhide', validate({ params: v.idParam }), h(c.unhide))
adminPropertyRouter.patch('/:id/availability', validate({ params: v.idParam, body: v.availabilityBody }), h(c.availability))
adminPropertyRouter.delete('/:id', validate({ params: v.idParam }), h(c.remove))            // → Recovery
adminPropertyRouter.post('/:id/restore', validate({ params: v.idParam }), h(c.restore))
adminPropertyRouter.delete('/:id/permanent', validate({ params: v.idParam }), h(c.purge))
