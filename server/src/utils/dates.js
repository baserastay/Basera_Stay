export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const isValidDate = s => DATE_RE.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime()) && new Date(s + 'T00:00:00Z').toISOString().startsWith(s)
/** Today in India, whatever the time zone of the server (hosting runs in UTC: until 5:30 AM it would still be "yesterday") */
export const indiaToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

// ---- check-in / check-out: same rules as lib/stayDates.ts ----
/** a real day in a sensible year ("0026-12-05" is a typing mistake) */
export const isStayDate = s => isValidDate(s) && s >= '2000-01-01' && s <= '2100-12-31'
/** What is wrong with two valid dates, or '' */
export function stayProblem(checkIn, checkOut) {
  if (checkOut === checkIn) return 'Check-in and check-out cannot be on the same date'
  if (checkOut < checkIn) return 'Check-out must be after check-in'
  return Date.parse(checkOut) - Date.parse(checkIn) > 365 * 86_400_000 ? 'A stay can be at most 365 nights. Check the dates' : ''
}
/** for zod's superRefine on an object with checkIn and checkOut */
export const checkStay = (b, ctx) => { const message = b.checkIn && b.checkOut && stayProblem(b.checkIn, b.checkOut); if (message) ctx.addIssue({ code: 'custom', message, path: ['checkOut'] }) }
