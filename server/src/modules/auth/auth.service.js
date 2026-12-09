import bcrypt from 'bcryptjs'
import { userRepository } from '../users/user.repository.js'
import { signToken, signDevice, isKnownDevice } from '../../utils/jwt.js'
import { ApiError } from '../../utils/ApiError.js'

// Used when the account doesn't exist, so a wrong email takes as long as a wrong password
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12)

// Per-account protection that does not depend on the caller's IP address (IP limits can be dodged):
// after MAX_FAILS wrong passwords in a row from browsers that never logged in to the account, logins from such
// browsers are paused for LOCK_MS. A browser that logged in before (known-device cookie) is never paused, so
// guessing cannot lock the real owner out. Login names that do not exist are counted the same way (in memory),
// so the answer does not reveal which accounts exist.
export const MAX_FAILS = 10
export const LOCK_MS = 15 * 60_000
const tooMany = until => new ApiError(429, `Too many wrong attempts for this account. Try again in ${Math.max(1, Math.ceil((until - Date.now()) / 60_000))} minutes, or log in from a device you have used before.`)
const ghosts = new Map() // unknown login name → { n, until }
function ghostFail(name) {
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
    const user = await userRepository.create({ name, email, phone, password: await bcrypt.hash(password, 12), role: 'user' })
    return { user, token: signToken(user) }
  },

  async login({ login, password }, { requireRole, deviceToken } = {}) {
    const user = await userRepository.findByLogin(login)
    const known = isKnownDevice(deviceToken, user)
    if (!known && user?.lockUntil && user.lockUntil > new Date()) throw tooMany(user.lockUntil.getTime())
    const valid = await bcrypt.compare(password, user?.password ?? DUMMY_HASH)
    if (!user) ghostFail(login.trim().toLowerCase().slice(0, 254))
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
    if (requireRole && user.role !== requireRole) throw ApiError.forbidden('This account does not have admin access')
    user.lastLoginAt = new Date()
    user.failedLogins = 0
    user.lockUntil = undefined
    await user.save()
    return { user, token: signToken(user), deviceToken: signDevice(user) }
  },

  // Invalidate every token for this user (all devices)
  async logout(user) {
    if (user) await userRepository.updateById(user._id, { $inc: { tokenVersion: 1 } })
  },
}
