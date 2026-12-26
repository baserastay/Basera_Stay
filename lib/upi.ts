// Same checks as server/src/utils/upi.js
export function cleanUpi(v: string) {
  const s = v.replace(/\s+/g, '')
  return /^\+?[\d-]+$/.test(s) ? s.replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '') : s.toLowerCase()
}
export const isUpi = (v: string) => /^[a-z0-9][a-z0-9._-]{1,99}@[a-z][a-z0-9.-]{1,49}$/.test(v) || /^[6-9]\d{9}$/.test(v)
export const UPI_WRONG = 'Enter a UPI ID like name@okaxis, or a 10-digit UPI number'
