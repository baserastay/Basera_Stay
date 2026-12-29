import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize, optionalAuth } from '../../middlewares/auth.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { searchLimiter, visitLimiter } from '../../middlewares/rateLimit.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { leadService as s } from './lead.service.js'
import * as v from './lead.validation.js'

// /api/v1/admin/leads — admins (a viewer only reads)
export const leadRouter = Router()
leadRouter.use(authenticate, authorize('admin'), (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() }, searchLimiter, idempotent)
leadRouter.get('/', validate({ query: v.listQuery }), h(async (req, res) => { const { items, meta } = await s.list(req.query); ok(res, items, 200, meta) }))
leadRouter.get('/options', h(async (_req, res) => ok(res, await s.options())))
leadRouter.get('/summary', validate({ query: v.summaryQuery }), h(async (req, res) => ok(res, await s.summary(req.query.source))))
leadRouter.get('/queues', h(async (_req, res) => ok(res, await s.queues())))
leadRouter.get('/report', validate({ query: v.reportQuery }), h(async (req, res) => ok(res, await s.report(req.query))))
leadRouter.get('/visits', validate({ query: v.visitsQuery }), h(async (req, res) => { const { items, meta } = await s.visits(req.query); ok(res, items, 200, meta) }))
leadRouter.get('/:id', validate({ params: v.idParam }), h(async (req, res) => ok(res, await s.get(req.params.id))))
leadRouter.post('/', validate({ body: v.createBody }), h(async (req, res) => ok(res, await s.create(req.body, req.user.name), 201)))
leadRouter.post('/import', validate({ body: v.importBody }), h(async (req, res) => ok(res, await s.importRows(req.body, req.user.name), 201)))
leadRouter.post('/from-enquiries', h(async (_req, res) => ok(res, await s.addOldEnquiries(), 201)))
leadRouter.post('/:id/follow-ups', validate({ params: v.idParam, body: v.followUpBody }), h(async (req, res) => ok(res, await s.followUp(req.params.id, req.body, req.user.name), 201)))
leadRouter.patch('/:id', validate({ params: v.idParam, body: v.patchBody }), h(async (req, res) => ok(res, await s.update(req.params.id, req.body, req.user.name))))
leadRouter.delete('/:id', validate({ params: v.idParam }), h(async (req, res) => { await s.remove(req.params.id); res.status(204).end() }))

// POST /api/v1/visits — the public website says which pages one visit saw (app/components/VisitTracker.tsx). Our own team is not counted
export const visitRouter = Router()
visitRouter.post('/', visitLimiter, optionalAuth, validate({ body: v.visitBody }), h(async (req, res) => { if (!req.user) await s.visit(req.body); res.status(204).end() }))
