import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { ok } from '../../utils/response.js'
import { validate } from '../../middlewares/validate.js'
import { dashboardService } from './dashboard.service.js'
import { legacyService } from '../legacy/legacy.service.js'
import { idParam } from '../users/user.validation.js'
import { adminUsersRouter } from '../users/user.routes.js'
import { adminPropertyRouter } from '../properties/property.routes.js'
import { draftRouter } from '../drafts/draft.routes.js'
import { adminEnquiryRouter } from '../enquiries/enquiry.routes.js'
import { leadRouter } from '../leads/lead.routes.js'
import { platformRouter, noteBlocks } from '../bookings/platform.js'
import { financeRouter } from '../finance/finance.js'
import { adminChannelRouter } from '../channels/channel.routes.js'
import { adminBookingRouter } from '../bookings/booking.routes.js'

// Everything under /api/v1/admin
export const adminRouter = Router()
adminRouter.get('/dashboard', authenticate, authorize('admin'), h(async (_req, res) => ok(res, await dashboardService.summary())))
// Automatic backups taken before every full save ("Save changes" in the admin panel)
adminRouter.get('/backups', authenticate, authorize('admin'), h(async (_req, res) => ok(res, await legacyService.listBackups())))
adminRouter.post('/backups/:id/restore', authenticate, authorize('admin'), validate({ params: idParam }), h(async (req, res) => { const r = await legacyService.restoreBackup(req.params.id); await noteBlocks(req.user.name); ok(res, r) }))
adminRouter.use('/users', adminUsersRouter)
adminRouter.use('/properties', adminPropertyRouter)
adminRouter.use('/property-drafts', draftRouter)
adminRouter.use('/enquiries', adminEnquiryRouter)
adminRouter.use('/leads', leadRouter)
adminRouter.use('/bookings', adminBookingRouter)
adminRouter.use('/platform-bookings', platformRouter)
adminRouter.use('/finance', financeRouter)
adminRouter.use('/channels', adminChannelRouter)
