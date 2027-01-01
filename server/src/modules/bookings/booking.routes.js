import { Router } from 'express'
import multer from 'multer'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { emailLimiter, guestIdLimiter, searchLimiter } from '../../middlewares/rateLimit.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { ok } from '../../utils/response.js'
import { ApiError } from '../../utils/ApiError.js'
import { bookingService as s } from './booking.service.js'
import { activeBookings, noShowBody, dieselBody, setDiesel } from './booking.dates.js'
import { markDetailsSent, markSent, platformRouter, sentBody } from './platform.js'
import { addMessage, listMessages, messageBody, messageId, removeMessage, saveMessage } from './guest.messages.js'
import { usedRefs } from './booking.ref.js'
import * as v from './booking.validation.js'

const PRIVATE = (_req, res, next) => { res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }); next() }
const sendPdf = (res, { name, data }) => res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"` }).send(data)

// /api/v1/admin/bookings — admin only
export const adminBookingRouter = Router()
adminBookingRouter.use(authenticate, authorize('admin'), PRIVATE, searchLimiter, idempotent)
adminBookingRouter.get('/', validate({ query: v.listQuery }), h(async (req, res) => { const { items, meta } = await s.list(req.query); ok(res, items, 200, meta) }))
adminBookingRouter.post('/', validate({ body: v.bookingBody }), h(async (req, res) => ok(res, await s.create(req.body, req.user.name), 201)))
adminBookingRouter.get('/dates', h(async (_req, res) => ok(res, await activeBookings()))) // before /:id
adminBookingRouter.get('/refs', h(async (_req, res) => ok(res, await usedRefs())))
adminBookingRouter.get('/due', h(async (_req, res) => ok(res, await s.due())))
adminBookingRouter.get('/arrivals', validate({ query: v.fromQuery }), h(async (req, res) => ok(res, await s.arrivals(req.query.from))))
adminBookingRouter.put('/stay-details/:property', validate({ params: v.propertyParam, body: v.stayDetailsBody }), h(async (req, res) => ok(res, await s.saveStayDetails(req.params.property, req.body))))
adminBookingRouter.post('/:id/details-sent', validate({ params: v.idParam }), h(async (req, res) => ok(res, await markDetailsSent('bookings', req.params.id))))
adminBookingRouter.patch('/:id/sent', validate({ params: v.idParam, body: sentBody }), h(async (req, res) => ok(res, await markSent('bookings', req.params.id, req.body))))
adminBookingRouter.get('/messages', h(async (_req, res) => ok(res, await listMessages())))
adminBookingRouter.post('/messages', validate({ body: messageBody }), h(async (req, res) => ok(res, await addMessage(req.body), 201)))
adminBookingRouter.put('/messages/:id', validate({ params: messageId, body: messageBody }), h(async (req, res) => ok(res, await saveMessage(req.params.id, req.body))))
adminBookingRouter.delete('/messages/:id', validate({ params: messageId }), h(async (req, res) => { await removeMessage(req.params.id); res.status(204).end() }))
adminBookingRouter.post('/open-dates', validate({ body: v.openDatesBody }), h(async (req, res) => ok(res, await s.openDates(req.body))))
adminBookingRouter.patch('/:id/status', validate({ params: v.idParam, body: v.statusBody }), h(async (req, res) => ok(res, await s.setStatus(req.params.id, req.body))))
adminBookingRouter.patch('/:id/no-show', validate({ params: v.idParam, body: noShowBody }), h(async (req, res) => ok(res, await s.noShow(req.params.id, req.body))))
adminBookingRouter.patch('/:id/diesel', validate({ params: v.idParam, body: dieselBody }), h(async (req, res) => ok(res, await setDiesel('bookings', req.params.id, req.body))))
adminBookingRouter.post('/:id/payments', validate({ params: v.idParam, body: v.paymentBody }), h(async (req, res) => ok(res, await s.addPayment(req.params.id, req.body, req.user.name), 201)))
adminBookingRouter.delete('/:id/payments/:paymentId', validate({ params: v.paymentParam }), h(async (req, res) => ok(res, await s.removePayment(req.params.id, req.params.paymentId))))
adminBookingRouter.get('/:id', validate({ params: v.idParam }), h(async (req, res) => ok(res, await s.detail(req.params.id))))
adminBookingRouter.put('/:id', validate({ params: v.idParam, body: v.bookingBody }), h(async (req, res) => ok(res, await s.update(req.params.id, req.body, req.user.name))))
adminBookingRouter.delete('/:id', validate({ params: v.idParam }), h(async (req, res) => { await s.remove(req.params.id); res.status(204).end() }))
adminBookingRouter.get('/:id/pdf', validate({ params: v.idParam }), h(async (req, res) => sendPdf(res, await s.pdf(req.params.id))))
adminBookingRouter.get('/:id/message/:kind', validate({ params: v.messageParam }), h(async (req, res) => res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https: data:; frame-ancestors 'none'").type('html').send(await s.preview(req.params.id, req.params.kind))))
// guests of other sites (platform.js knows nothing about emails)
platformRouter.post('/:id/open', validate({ params: v.idParam }), h(async (req, res) => ok(res, await s.openPlatform(req.params.id))))
platformRouter.get('/:id/email', validate({ params: v.idParam }), h(async (req, res) => ok(res, await s.platformRules(req.params.id))))
platformRouter.post('/:id/email/preview', validate({ params: v.idParam, body: v.platformEmailBody }), h(async (req, res) => ok(res, await s.previewPlatform(req.params.id, req.body))))
platformRouter.post('/:id/email', emailLimiter, validate({ params: v.idParam, body: v.platformEmailBody }), h(async (req, res) => ok(res, await s.platformEmail(req.params.id, req.body))))
adminBookingRouter.post('/:id/email', emailLimiter, validate({ params: v.idParam }), h(async (req, res) => ok(res, await s.email(req.params.id))))
// only emails count for the limit: a WhatsApp reminder is sent by the admin's own phone and only noted here
adminBookingRouter.post('/:id/reminder/:via', validate({ params: v.reminderParam }), (req, res, next) => (req.params.via === 'email' ? emailLimiter(req, res, next) : next()), h(async (req, res) => ok(res, await s.remind(req.params.id, req.params.via))))
adminBookingRouter.get('/:id/ids/:guestId/:side', validate({ params: v.photoParam }), h(async (req, res) => res.type('jpeg').send(await s.photo(req.params.id, req.params.guestId, req.params.side))))
adminBookingRouter.delete('/:id/ids/:guestId', validate({ params: v.guestIdParam }), h(async (req, res) => { await s.removeGuestId(req.params.id, req.params.guestId); res.status(204).end() }))

// /api/v1/bookings — opened by guests with the secret link they were sent
export const publicBookingRouter = Router()
publicBookingRouter.use(PRIVATE)
// kept in memory only: an ID photo is never written to disk unencrypted
const photos = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 2, fields: 8, fieldSize: 1000 } }).fields([{ name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }])
const readPhotos = (req, res, next) => photos(req, res, err => {
  if (!err) return next()
  next(ApiError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'This photo is too large (max 12 MB)' : 'The upload did not work. Please try again.'))
})
publicBookingRouter.get('/pdf/:token', validate({ params: v.tokenParam }), h(async (req, res) => sendPdf(res, await s.publicPdf(req.params.token))))
publicBookingRouter.get('/pay/:token', validate({ params: v.tokenParam }), h(async (req, res) => ok(res, await s.payPage(req.params.token))))
publicBookingRouter.get('/pay/:token/qr.png', validate({ params: v.tokenParam }), h(async (req, res) => { const q = await s.payQr(req.params.token); if (q.url) res.redirect(302, q.url); else res.type('png').send(q.png) }))
publicBookingRouter.get('/ids/:token', validate({ params: v.tokenParam }), h(async (req, res) => ok(res, await s.guestPage(req.params.token))))
publicBookingRouter.post('/ids/:token', guestIdLimiter, validate({ params: v.tokenParam }),
  h(async (req, _res, next) => { await s.guestPage(req.params.token); next() }), // dead link: refused before reading any photo
  readPhotos, validate({ body: v.guestIdBody }),
  h(async (req, res) => { await s.addGuestId(req.params.token, req.body, req.files ?? {}); ok(res, { received: true }, 201) }))
