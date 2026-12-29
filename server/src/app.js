// Builds the Express app (no network listening here → easy to test).
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import { isDbUp } from './config/db.js'
import { env } from './config/env.js'
import { apiLimiter } from './middlewares/rateLimit.js'
import { viewerGuard } from './middlewares/auth.js'
import { notFound, errorHandler } from './middlewares/error.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { meRouter } from './modules/users/user.routes.js'
import { publicPropertyRouter } from './modules/properties/property.routes.js'
import { settingsRouter } from './modules/settings/settings.routes.js'
import { publicEnquiryRouter } from './modules/enquiries/enquiry.routes.js'
import { visitRouter } from './modules/leads/lead.routes.js'
import { publicBookingRouter } from './modules/bookings/booking.routes.js'
import { publicChannelRouter } from './modules/channels/channel.routes.js'
import { adminRouter } from './modules/admin/admin.routes.js'
import { mediaRouter } from './modules/media/media.routes.js'
import { uploadRouter } from './modules/uploads/upload.routes.js'
import { legacyRouter } from './modules/legacy/legacy.routes.js'
import { sendPropertyFile } from './utils/propertyStorage.js'
import { dropCache, redisState } from './utils/redis.js'

export function createApp() {
  const app = express()
  app.locals.cookieName = env.COOKIE_NAME
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY) // behind Next.js / a reverse proxy: use the real client IP for rate limits

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || env.corsOrigins.includes(origin)),
    credentials: true,
  }))
  app.use(compression())
  // Small JSON bodies everywhere; only the admin panel's full save (PUT /api/content) and a property draft may be big
  const json = express.json({ limit: '200kb' }), bigJson = express.json({ limit: '5mb' })
  // (anonymous callers never get the big limit: without a login cookie / token the save is refused anyway)
  const hasLogin = req => !!req.headers.authorization || (req.headers.cookie ?? '').includes(`${env.COOKIE_NAME}=`)
  app.use((req, res, next) => (req.method === 'PUT' && /^\/api\/(content|v1\/admin\/property-drafts\/\d+)\/?$/.test(req.path) && hasLogin(req) ? bigJson : json)(req, res, next))
  app.use(cookieParser())
  if (env.NODE_ENV !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'))

  // Uploaded photos/videos
  app.use('/uploads', express.static(env.uploadDir, { maxAge: '30d', immutable: true, index: false, dotfiles: 'deny' }))
  // Property photos/videos stored on S3 (one bucket / folder per property)
  app.get('/media/:pid/:file', sendPropertyFile)

  app.get('/health', (_req, res) => {
    const up = isDbUp()
    res.status(up ? 200 : 503).json({ status: 'ok', db: up ? 'up' : 'down', ...(redisState() !== 'off' && { redis: redisState() }), uptime: Math.round(process.uptime()) })
  })

  // Changes may only come from our own pages: a browser on another website (Origin header) is refused.
  // Own = listed in CORS_ORIGINS, or the same host the visitor used (the Next.js proxy passes it as X-Forwarded-Host).
  // No Origin header (curl, server-to-server) → not a browser cross-site request, allowed.
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin
    if (!origin || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || env.corsOrigins.includes(origin)) return next()
    const own = (String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim() || req.headers.host || '').toLowerCase()
    let host = ''
    try { host = new URL(origin).host } catch { /* "null" or junk */ }
    if (host && host === own) return next()
    res.status(403).json({ success: false, error: 'This request came from another website and was blocked.' })
  })

  // If PostgreSQL is unreachable, answer clearly instead of hanging and showing a generic error
  app.use('/api', (_req, res, next) => {
    if (isDbUp()) return next()
    res.status(503).set('Retry-After', '30').json({ success: false, error: 'The database is not reachable right now. Check that PostgreSQL is running and DATABASE_URL in server/.env is right, then try again.' })
  })

  app.use('/api', viewerGuard)

  // Whatever a logged-in user changed (property, dates, texts…) is on the website at once: the cached public answers are
  // dropped before the answer to the change is sent.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || redisState() === 'off' || req.path.startsWith('/v1/admin/property-drafts')) return next() // drafts are not on the website
    const end = res.end
    res.end = function (...a) {
      res.end = end
      if (req.user) dropCache().finally(() => end.apply(res, a)); else end.apply(res, a)
      return res
    }
    next()
  })

  // REST API v1
  const v1 = express.Router()
  v1.use('/auth', authRouter)
  v1.use('/users', meRouter)
  v1.use('/properties', publicPropertyRouter)
  v1.use('/settings', settingsRouter)
  v1.use('/enquiries', publicEnquiryRouter)
  v1.use('/visits', visitRouter)
  v1.use('/bookings', publicBookingRouter)
  v1.use('/channels', publicChannelRouter)
  v1.use('/admin/uploads', uploadRouter)
  v1.use('/admin', adminRouter)
  app.use('/api/v1', apiLimiter, v1)

  // Endpoints the existing frontend already calls
  app.use('/api/media', apiLimiter, mediaRouter)
  app.use('/api', apiLimiter, legacyRouter)

  app.use(notFound)
  app.use(errorHandler)
  return app
}
