// authenticate: reads the JWT (httpOnly cookie or "Authorization: Bearer"), loads the user,
// and rejects blocked users or tokens issued before a logout / password change.
// authorize(...roles): role-based access control.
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

export const authorize = (...roles) => (req, _res, next) =>
  req.user && roles.includes(req.user.role) ? next() : next(ApiError.forbidden())
