import { Router } from 'express'
import { newId } from '../../config/db.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize, optionalAuth } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { enquiryLimiter, searchLimiter } from '../../middlewares/rateLimit.js'
import { ok } from '../../utils/response.js'
import { enquiryService as s } from './enquiry.service.js'
import * as v from './enquiry.validation.js'

// POST /api/v1/enquiries (public website forms)
export const publicEnquiryRouter = Router()
const THANKS = 'Thank you! We will get back to you soon.'
// Honeypot filled → a bot. It gets the normal answer (so it learns nothing) and nothing is stored.
const honeypot = (req, res, next) => (req.body?.website ? ok(res, { id: newId(), message: THANKS }, 201) : next())
publicEnquiryRouter.post('/', enquiryLimiter, honeypot, optionalAuth, validate({ body: v.createEnquiryBody }),
  h(async (req, res) => { const e = await s.create(req.body, req.user); ok(res, { id: e.id, message: THANKS }, 201) }))

// /api/v1/admin/enquiries
export const adminEnquiryRouter = Router()
adminEnquiryRouter.use(authenticate, authorize('admin'), searchLimiter)
adminEnquiryRouter.get('/', validate({ query: v.listEnquiriesQuery }), h(async (req, res) => { const { items, meta } = await s.list(req.query); ok(res, items, 200, meta) }))
adminEnquiryRouter.get('/counts', h(async (_req, res) => ok(res, await s.counts())))
adminEnquiryRouter.patch('/:id', validate({ params: v.idParam, body: v.updateEnquiryBody }), h(async (req, res) => ok(res, await s.update(req.params.id, req.body))))
adminEnquiryRouter.delete('/:id', validate({ params: v.idParam }), h(async (req, res) => { await s.remove(req.params.id); res.status(204).end() }))
