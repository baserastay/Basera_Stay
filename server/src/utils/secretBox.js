// Encrypts personal data (Aadhaar numbers, guests' ID photos) before it is stored: AES-256-GCM.
// Key: ID_ENCRYPTION_KEY, or JWT_SECRET when that is not set. Losing / changing the key makes stored IDs unreadable.
import crypto from 'node:crypto'
import { env } from '../config/env.js'

const key = Buffer.from(crypto.hkdfSync('sha256', env.ID_ENCRYPTION_KEY || env.JWT_SECRET, 'basera-guest-ids', 'v1', 32))

/** Buffer or text → Buffer (12-byte nonce + 16-byte tag + data) */
export function seal(data) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([c.update(data), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body])
}
export function open(box) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, box.subarray(0, 12))
  d.setAuthTag(box.subarray(12, 28))
  return Buffer.concat([d.update(box.subarray(28)), d.final()])
}
