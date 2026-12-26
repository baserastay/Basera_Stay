// Check-in and check-out dates, the same rules in every form. Dates are plain "YYYY-MM-DD" texts and are compared as texts;
// adding days uses UTC, so time zones and daylight saving can never move a date. The server checks again (server/src/utils/dates.js).

export const MIN_DATE = '2000-01-01', MAX_DATE = '2100-12-31' // for min / max of the inputs: also stops years with 5 digits
export const MAX_NIGHTS = 365

/** A day that exists (29 Feb only in leap years), in a sensible year */
export function isDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < MIN_DATE || v > MAX_DATE) return false
  const d = new Date(v + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
/** The day n days later; '' for something that is not a date */
export function addDays(v: string, n: number): string {
  if (!isDate(v)) return ''
  const d = new Date(v + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const nightsBetween = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000)
/** Today where the person sits (toISOString() alone is UTC and can be a day off) */
export const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export type StayProblem = { field: 'checkIn' | 'checkOut'; code: 'missing' | 'invalid' | 'past' | 'far' | 'same' | 'order' | 'long' }
/** What is wrong, the first problem of each field. from / to: earliest check-in and latest date allowed */
export function stayProblems(checkIn: string, checkOut: string, { from, to, nights = MAX_NIGHTS }: { from?: string; to?: string; nights?: number } = {}): StayProblem[] {
  const one = (field: StayProblem['field'], v: string): StayProblem | null =>
    !v ? { field, code: 'missing' } : !isDate(v) ? { field, code: 'invalid' } : from && field === 'checkIn' && v < from ? { field, code: 'past' } : to && v > to ? { field, code: 'far' } : null
  const a = one('checkIn', checkIn), pair = isDate(checkIn) && isDate(checkOut)
  const b = one('checkOut', checkOut) ?? (!pair ? null : checkOut === checkIn ? { field: 'checkOut', code: 'same' } as const : checkOut < checkIn ? { field: 'checkOut', code: 'order' } as const : nightsBetween(checkIn, checkOut) > nights ? { field: 'checkOut', code: 'long' } as const : null)
  return [a, b].filter((x): x is StayProblem => !!x)
}
/** After another check-in was chosen: is the check-out not later any more? (while a year is being typed, "0002-…", nothing happens yet) */
export const outdated = (checkIn: string, checkOut: string) => !!checkOut && isDate(checkIn) && checkOut <= checkIn

const NAME = { checkIn: 'check-in', checkOut: 'check-out' }
/** Messages of the admin forms */
export const adminDateError = ({ field, code }: StayProblem) => ({
  missing: `Choose the ${NAME[field]} date.`, invalid: `The ${NAME[field]} date is not valid.`, past: 'The check-in date is in the past.', far: `The ${NAME[field]} date is too far ahead.`,
  same: 'Check-in and check-out cannot be on the same date. Choose a later check-out.', order: 'Check-out must be after check-in.', long: `A stay can be at most ${MAX_NIGHTS} nights. Check the dates.`,
})[code]
/** Shown at once while the form is filled: everything except dates that are still empty */
export const liveDateError = (checkIn: string, checkOut: string) => { const p = stayProblems(checkIn, checkOut).find(x => x.code !== 'missing' && !/^0/.test(x.field === 'checkIn' ? checkIn : checkOut)); return p ? adminDateError(p) : '' }
export const CLEARED = 'The check-out date was emptied, because it was not after the new check-in. Choose it again.'
