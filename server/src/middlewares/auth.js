// authenticate: reads the JWT (httpOnly cookie or "Authorization: Bearer"), loads the user,
// and rejects blocked users or tokens issued before a logout / password change.
// authorize(...roles): role-based access control. A viewer may read what an admin reads.
// viewerGuard: a logged-in viewer can change nothing anywhere under /api, whatever the route.
import { env } from '../config/env.js'
import { verifyToken } from '../utils/jwt.js'
import { ApiError } from '../utils/ApiError.js'
import { userRepository } from '../modules/users/user.repository.js'

function readToken(req) {
  const h = req.headers.authorization
  if (h?.startsWith('Bearer ')) return h.slice(7)
  return req.cookies?.[env.COOKIE_NAME]
}

async function resolveUser(req) {
  const token = readToken(req)
  if (!token) return null
  let payload
  try { payload = verifyToken(token) } catch { return null }
  const user = await userRepository.findById(payload.sub)
  if (!user || user.status !== 'active' || user.tokenVersion !== payload.tv) return null
  return user
}

export const authenticate = async (req, _res, next) => {
  try {
    const user = await resolveUser(req)
    if (!user) throw ApiError.unauthorized('Your session has expired. Please log in again.')
    req.user = user
    next()
  } catch (e) { next(e) }
}

// Like authenticate, but lets anonymous visitors through (req.user stays undefined)
export const optionalAuth = async (req, _res, next) => {
  try { req.user = (await resolveUser(req)) ?? undefined; next() } catch (e) { next(e) }
}

const READS = ['GET', 'HEAD', 'OPTIONS']
/** same text as lib/viewer.ts */
export const VIEWER_MESSAGE = "You are logged in as a Viewer. You have permission to explore and preview all features, but you don't have permission to save or execute changes. Please contact your Admin for full access."
/** may open the admin panel */
export const canSeeAdmin = user => user?.role === 'admin' || user?.role === 'viewer'

export const authorize = (...roles) => (req, _res, next) => {
  if (req.user && roles.includes(req.user.role)) return next()
  if (req.user?.role === 'viewer' && roles.includes('admin')) return next(READS.includes(req.method) ? undefined : ApiError.forbidden(VIEWER_MESSAGE))
  next(ApiError.forbidden())
}

// logging in and out are the only things a viewer may send
const SESSION = /^\/(v1\/auth\/(login|logout)|admin\/login)\/?$/i
/** On /api, before every route (and before files are read), so a new route is safe too */
export const viewerGuard = async (req, _res, next) => {
  try {
    if (READS.includes(req.method) || SESSION.test(req.path)) return next()
    next((await resolveUser(req))?.role === 'viewer' ? ApiError.forbidden(VIEWER_MESSAGE) : undefined)
  } catch (e) { next(e) }
}
