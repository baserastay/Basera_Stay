import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { validate } from '../../middlewares/validate.js'
import { optionalAuth } from '../../middlewares/auth.js'
import { loginLimiter, registerLimiter } from '../../middlewares/rateLimit.js'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { authController as c } from './auth.controller.js'
import { registerBody, loginBody } from './auth.validation.js'

// /api/v1/auth
export const authRouter = Router()
const registrationOpen = (_req, _res, next) => next(env.ALLOW_REGISTRATION ? undefined : ApiError.forbidden('Sign-up is turned off'))
authRouter.post('/register', registrationOpen, registerLimiter, validate({ body: registerBody }), h(c.register))
authRouter.post('/login', loginLimiter, validate({ body: loginBody }), h(c.login))
authRouter.post('/logout', optionalAuth, h(c.logout))
authRouter.get('/me', optionalAuth, h(c.me))
