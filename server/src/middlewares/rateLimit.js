import { MemoryStore, rateLimit } from 'express-rate-limit'
import { env } from '../config/env.js'
import { countDown, countUp, forget } from '../utils/redis.js'

const json = message => (_req, res) => res.status(429).json({ success: false, error: message })

// With Redis all copies of the API count together. While it is not reachable each one counts by itself: a limit is never switched off.
class SharedStore {
  constructor(name) { this.prefix = `limit:${name}:`; this.memory = new MemoryStore() }
  init(o) { this.ms = o.windowMs; this.memory.init(o) }
  async increment(key) {
    try { const { n, ms } = await countUp(this.prefix + key, this.ms); return { totalHits: n, resetTime: new Date(Date.now() + ms) } } catch { return this.memory.increment(key) }
  }
  async decrement(key) { try { await countDown(this.prefix + key) } catch { await this.memory.decrement(key) } }
  async resetKey(key) { await this.memory.resetKey(key); await forget(this.prefix + key).catch(() => {}) }
}
const limiter = (name, o) => rateLimit({ standardHeaders: 'draft-7', legacyHeaders: false, ...(env.REDIS_URL && { store: new SharedStore(name) }), ...o })
const MIN = 60_000

// All API calls
// GET /api/content is not counted: the website's own server reads it once per page render, all from ONE address,
// so normal traffic would use up the shared budget and pages would lose their content.
const isContentRead = req => req.method === 'GET' && req.originalUrl.split('?')[0].replace(/\/$/, '') === '/api/content'
// The small photos in "Choose from S3" have a limit of their own: scrolling through them must not use up the admin's budget
const isPreview = req => req.method === 'GET' && req.originalUrl.split('?')[0] === '/api/media/preview'
export const previewLimiter = limiter('preview', { windowMs: 15 * MIN, limit: 3000, handler: json('Too many previews. Please wait a minute.') })
export const apiLimiter = limiter('api', { windowMs: 15 * MIN, limit: env.API_LIMIT, skip: req => isContentRead(req) || isPreview(req), handler: json('Too many requests. Please slow down.') })

// Searching reads whole tables: a script must not be able to do it non-stop (typing never gets near this)
export const searchLimiter = limiter('search', { windowMs: MIN, limit: 60, skip: req => !req.query.search, handler: json('Too many searches. Please wait a minute.') })

// Login: 5 failed tries per IP in 15 minutes (successful logins do not count)
export const loginLimiter = limiter('login', { windowMs: 15 * MIN, limit: 5, skipSuccessfulRequests: true, handler: json('Too many wrong attempts. Try again in 15 minutes.') })
// Changing a password: only failed tries count (guessing the current one)
export const passwordLimiter = limiter('password', { windowMs: 15 * MIN, limit: 10, skipSuccessfulRequests: true, handler: json('Too many wrong attempts. Try again in 15 minutes.') })
// Emails to guests, per admin's address
export const emailLimiter = limiter('email', { windowMs: 60 * MIN, limit: 60, handler: json('Too many emails in one hour. Please try again later.') })

// Registration and public forms
export const registerLimiter = limiter('register', { windowMs: 60 * MIN, limit: 10, handler: json('Too many sign-ups from this network. Try again later.') })
// a whole group may upload from the same Wi-Fi, so this is generous
export const guestIdLimiter = limiter('guest-id', { windowMs: 15 * MIN, limit: 100, handler: json('Too many uploads. Please try again in a few minutes.') })
export const enquiryLimiter = limiter('enquiry', { windowMs: 15 * MIN, limit: 20, handler: json('Too many messages. Please try again later.') })
// Pages seen on the website: a few small messages per visitor, many visitors can share one address (mobile networks)
export const visitLimiter = limiter('visit', { windowMs: 15 * MIN, limit: 300, handler: json('Too many requests.') })
// Booking sites reading our calendars and Channex' messages: all from a few addresses, so generous
export const hookLimiter = limiter('hook', { windowMs: 15 * MIN, limit: 300, handler: json('Too many requests.') })
