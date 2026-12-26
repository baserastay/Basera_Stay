import crypto from 'node:crypto'
import { checkNobody, checkPassword, hashPassword } from '../../utils/password.js'
import { countUp, peek, putCount } from '../../utils/redis.js'
import { userRepository } from '../users/user.repository.js'
import { signToken, signDevice, isKnownDevice } from '../../utils/jwt.js'
import { ApiError } from '../../utils/ApiError.js'

// Per-account protection that does not depend on the caller's IP address (IP limits can be dodged):
// after MAX_FAILS wrong passwords in a row from browsers that never logged in to the account, logins from such
// browsers are paused for LOCK_MS. A browser that logged in before (known-device cookie) is never paused, so
// guessing cannot lock the real owner out. Login names that do not exist are counted the same way (in Redis, else in memory),
// so the answer does not reveal which accounts exist.
export const MAX_FAILS = 10
export const LOCK_MS = 15 * 60_000
const tooMany = until => new ApiError(429, `Too many wrong attempts for this account. Try again in ${Math.max(1, Math.ceil((until - Date.now()) / 60_000))} minutes, or log in from a device you have used before.`)
const ghosts = new Map() // unknown login name → { n, until }
async function ghostFail(name) {
  // shared by all copies of the API; the name itself is not stored
  const id = crypto.createHash('sha256').update(name).digest('base64url'), lock = `ghost-lock:${id}`
  let shared = null
  try {
    const paused = await peek(lock)
    shared = paused ? { until: Date.now() + paused.ms } : (await countUp(`ghost:${id}`, 24 * 60 * 60_000)).n % MAX_FAILS === 0 ? { until: Date.now() + LOCK_MS } : {}
    if (!paused && shared.until) await putCount(lock, 1, LOCK_MS)
  } catch { shared = null }
  if (shared) { if (shared.until) throw tooMany(shared.until); return }
  const now = Date.now()
  let g = ghosts.get(name)
  if (g?.until && g.until <= now) g = undefined
  if (g?.until) throw tooMany(g.until)
  g = { n: (g?.n ?? 0) + 1, until: 0 }
  if (ghosts.size > 5000) ghosts.clear()
  ghosts.set(name, g)
  if (g.n >= MAX_FAILS) { g.until = now + LOCK_MS; g.n = 0; throw tooMany(g.until) }
}

export const authService = {
  async register({ name, email, password, phone }) {
    if (await userRepository.existsByEmail(email)) throw ApiError.conflict('An account with this email already exists')
    const user = await userRepository.create({ name, email, phone, password: await hashPassword(password), role: 'user' })
    return { user, token: signToken(user) }
  },

  async login({ login, password }, { requireRole, deviceToken } = {}) {
    const user = await userRepository.findByLogin(login)
    const known = isKnownDevice(deviceToken, user)
    if (!known && user?.lockUntil && user.lockUntil > new Date()) throw tooMany(user.lockUntil.getTime())
    const { ok: valid, stale } = user ? await checkPassword(password, user.password) : { ok: false }
    if (!user) await checkNobody(password, await userRepository.bcryptInUse())
    if (!user) await ghostFail(login.trim().toLowerCase().slice(0, 254))
    if (user && !valid && !known) {
      // atomic, so parallel guesses are all counted
      const after = await userRepository.updateById(user._id, { $inc: { failedLogins: 1 } })
      if (after.failedLogins >= MAX_FAILS) {
        const until = Date.now() + LOCK_MS
        await userRepository.updateById(user._id, { $set: { lockUntil: new Date(until), failedLogins: 0 } })
        throw tooMany(until)
      }
    }
    if (!user || !valid) throw ApiError.unauthorized('Wrong email or password')
    if (user.status === 'blocked') throw ApiError.forbidden('Your account has been blocked. Please contact support.')
    if (requireRole && !requireRole.includes(user.role)) throw ApiError.forbidden('This account does not have admin access')
    user.lastLoginAt = new Date()
    user.failedLogins = 0
    user.lockUntil = undefined
    if (stale) user.password = await hashPassword(password) // stored with bcrypt before
    await user.save()
    return { user, token: signToken(user), deviceToken: signDevice(user) }
  },

  // Invalidate every token for this user (all devices)
  async logout(user) {
    if (user) await userRepository.updateById(user._id, { $inc: { tokenVersion: 1 } })
  },
}
