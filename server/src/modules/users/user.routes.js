import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { userController as c } from './user.controller.js'
import { passwordLimiter, searchLimiter } from '../../middlewares/rateLimit.js'
import { idempotent } from '../../middlewares/idempotent.js'
import * as v from './user.validation.js'

// /api/v1/users  — the logged-in user's own account
export const meRouter = Router()
meRouter.use(authenticate)
meRouter.get('/me', h(c.me))
meRouter.patch('/me', validate({ body: v.updateMeBody }), h(c.updateMe))
meRouter.patch('/me/password', passwordLimiter, validate({ body: v.changePasswordBody }), h(c.changePassword))

// /api/v1/admin/users — admin user management
export const adminUsersRouter = Router()
adminUsersRouter.use(authenticate, authorize('admin'), searchLimiter, idempotent)
adminUsersRouter.get('/', validate({ query: v.listUsersQuery }), h(c.list))
adminUsersRouter.post('/', validate({ body: v.adminCreateUserBody }), h(c.create))
adminUsersRouter.get('/:id', validate({ params: v.idParam }), h(c.get))
adminUsersRouter.patch('/:id', validate({ params: v.idParam, body: v.adminUpdateUserBody }), h(c.update))
adminUsersRouter.patch('/:id/password', validate({ params: v.idParam, body: v.resetPasswordBody }), h(c.resetPassword))
adminUsersRouter.patch('/:id/block', validate({ params: v.idParam, body: v.blockBody }), h(c.block))
adminUsersRouter.patch('/:id/unblock', validate({ params: v.idParam }), h(c.unblock))
adminUsersRouter.delete('/:id', validate({ params: v.idParam }), h(c.remove))
