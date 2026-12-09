import rateLimit from 'express-rate-limit'

const json = message => (_req, res) => res.status(429).json({ success: false, error: message })

// All API calls
// GET /api/content is not counted: the website's own server reads it once per page render, all from ONE address,
// so normal traffic would use up the shared budget and pages would lose their content.
const isContentRead = req => req.method === 'GET' && req.originalUrl.split('?')[0].replace(/\/$/, '') === '/api/content'
export const apiLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 600, skip: isContentRead, standardHeaders: 'draft-7', legacyHeaders: false, handler: json('Too many requests. Please slow down.') })

// Login: 5 failed tries per IP in 15 minutes (successful logins do not count)
export const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, handler: json('Too many wrong attempts. Try again in 15 minutes.') })

// Registration and public forms
export const registerLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, handler: json('Too many sign-ups from this network. Try again later.') })
export const enquiryLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, handler: json('Too many messages. Please try again later.') })
