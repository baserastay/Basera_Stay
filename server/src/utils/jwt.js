import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

export const signToken = user =>
  jwt.sign({ sub: String(user._id), role: user.role, tv: user.tokenVersion }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN, algorithm: 'HS256' })

export const verifyToken = token => jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] })

const ms = s => { const m = /^(\d+)([smhd])$/.exec(s); return m ? Number(m[1]) * { s: 1e3, m: 6e4, h: 3.6e6, d: 8.64e7 }[m[2]] : 12 * 3.6e6 }

export const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: ms(env.JWT_EXPIRES_IN),
})

// "Known device" cookie: set after a successful login and kept for 90 days. A browser that has logged in to an
// account before is not affected when that account's login is paused after many wrong passwords from elsewhere,
// so nobody can lock the real owner out just by guessing.
export const DEVICE_DAYS = 90
export const signDevice = user => jwt.sign({ sub: String(user._id), typ: 'dev' }, env.JWT_SECRET, { expiresIn: `${DEVICE_DAYS}d`, algorithm: 'HS256' })
export const isKnownDevice = (token, user) => {
  if (!token || !user) return false
  try { const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }); return p.typ === 'dev' && p.sub === String(user._id) } catch { return false }
}
export const deviceCookieOptions = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'lax', path: '/', maxAge: DEVICE_DAYS * 8.64e7 })
