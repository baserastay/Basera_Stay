import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize, optionalAuth } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { loginLimiter } from '../../middlewares/rateLimit.js'
import { upload, storeUploads } from '../../middlewares/upload.js'
import { cookieOptions, deviceCookieOptions } from '../../utils/jwt.js'
import { ApiError } from '../../utils/ApiError.js'
import { authService } from '../auth/auth.service.js'
import { legacyService } from './legacy.service.js'
import { contentSaveBody, legacyLoginBody } from './legacy.validation.js'
import { env } from '../../config/env.js'

// TEMPORARY local convenience: ADMIN_OPEN_LOGIN=true in server/.env lets the "Log in" button sign in as the
// .env admin (ADMIN_USERNAME / ADMIN_PASSWORD) without typing anything. Never active in production.
const openLogin = () => !env.isProd && process.env.ADMIN_OPEN_LOGIN === 'true' && !!process.env.ADMIN_USERNAME && !!process.env.ADMIN_PASSWORD
const fillOpenLogin = (req, res, next) => {
  if (openLogin()) req.body = { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }
  next()
}

// Same URLs and response shapes the current Next.js frontend already uses.
export const legacyRouter = Router()

legacyRouter.get('/content', optionalAuth, h(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(await legacyService.getContent({ isAdmin: req.user?.role === 'admin' }))
}))

legacyRouter.put('/content', authenticate, authorize('admin'), validate({ body: contentSaveBody }), h(async (req, res) => {
  const { version } = await legacyService.saveContent(req.body)
  res.json({ ok: true, version })
}))

// optional form field "property": the property the photos belong to (stored in its own S3 bucket)
legacyRouter.post('/upload', authenticate, authorize('admin'), upload.array('files', 30), h(async (req, res) => {
  if (!req.files?.length) throw ApiError.badRequest('No files received')
  res.json({ urls: await storeUploads(req) })
}))

// Admin login used by /admin. "Admin ID" can be the admin's username or email.
legacyRouter.get('/admin/login', optionalAuth, (req, res) => res.set('Cache-Control', 'no-store').json({ loggedIn: req.user?.role === 'admin', openLogin: openLogin() }))

legacyRouter.post('/admin/login', loginLimiter, fillOpenLogin, validate({ body: legacyLoginBody }), h(async (req, res) => {
  try {
    const dev = `${req.app.locals.cookieName}_dev`
    const { token, deviceToken } = await authService.login({ login: req.body.username, password: req.body.password }, { requireRole: 'admin', deviceToken: req.cookies?.[dev] })
    res.cookie(dev, deviceToken, deviceCookieOptions()).cookie(req.app.locals.cookieName, token, cookieOptions()).json({ ok: true })
  } catch (e) {
    // Don't reveal whether the account exists / is a non-admin
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) throw new ApiError(401, e.message.includes('blocked') ? e.message : 'Wrong email/username or password.')
    throw e
  }
}))

legacyRouter.delete('/admin/login', optionalAuth, h(async (req, res) => {
  await authService.logout(req.user)
  res.clearCookie(req.app.locals.cookieName, { path: '/' }).json({ ok: true })
}))
