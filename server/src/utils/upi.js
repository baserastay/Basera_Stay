// Where guests pay: a UPI ID ("name@bank") or a 10-digit UPI number. Same checks in lib/upi.ts.
import { z } from './zod.js'

/** " +91 98765 43210 " → "9876543210", "Name@OkAxis" → "name@okaxis" */
export function cleanUpi(v) {
  const s = String(v ?? '').replace(/\s+/g, '')
  return /^\+?[\d-]+$/.test(s) ? s.replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '') : s.toLowerCase()
}
export const isUpi = v => /^[a-z0-9][a-z0-9._-]{1,99}@[a-z][a-z0-9.-]{1,49}$/.test(v) || /^[6-9]\d{9}$/.test(v)
/** Opens the guest's UPI app with everything filled in. '' for a UPI number: apps cannot be opened with one, the guest types it. */
export const upiLink = ({ upiId, upiName, amount, note }) => (upiId.includes('@')
  ? `upi://pay?pa=${upiId}&pn=${encodeURIComponent(upiName || 'Basera Stays')}&am=${amount}.00&cu=INR&tn=${encodeURIComponent(note)}` : '')
export const upiField = z.string().max(200).transform(cleanUpi).refine(v => !v || isUpi(v), 'Enter a UPI ID like name@okaxis, or a 10-digit UPI number')
