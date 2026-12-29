// Number boxes of the admin panel. What is typed is never changed into another number: 1500.50 once became 1,50,050 and -500 became 500.
// So a dot or a minus stays in the box and gets a message; only ₹, commas, spaces and letters are left out. Money is whole rupees everywhere (server: .int()).
/** The text to keep in the box. digits = most digits before the dot */
export function typedNumber(v: string, digits = 8): string {
  // "10,000/-" is how prices are written here: the "/-" is not a minus. १५०० = 1500
  const t = v.replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x966)).replace(/\/\s*[-−–—=]*\s*$/, '').replace(/rs\.?|inr/gi, '').replace(/[−–—]/g, '-').replace(/[^\d.-]/g, ''), m = /^(-?)(\d*)(.*)$/.exec(t)!
  return m[1] + m[2].slice(0, digits) + m[3].slice(0, 4)
}
/** "1500" and "1500.00" are whole; '' is empty, not wrong */
const isWhole = (v: string) => /^(\d+(\.0*)?)?$/.test(v)
/** '' or what is wrong with a typed amount */
export const amountProblem = (v: string) => isWhole(v) ? '' : v.startsWith('-') ? 'A minus sign is not allowed here.' : /^\d*\.\d*$/.test(v) ? 'Enter whole rupees, without paise. For example 1500.' : 'Enter a number, for example 1500.'
/** the same for a number of people, rooms, bedrooms … */
export const countProblem = (v: string) => isWhole(v) ? '' : v.startsWith('-') ? 'A minus sign is not allowed here.' : 'Enter a whole number, for example 2.'
/** for sums on the screen: 0 while the box is empty or wrong */
export const numberOf = (v: string) => (isWhole(v) ? Number(v || 0) : 0)

/** For boxes whose value is stored as a number (property editor): a wrong value stays as typed, so it can be shown and saving can stop */
export function typedCount(v: string, max: number): number {
  const t = typedNumber(v, 12)
  if (!t) return (v.trim() ? v.trim().slice(0, 20) : 0) as number // "abc" must not become 0
  return (isWhole(t) ? Math.min(max, Number(t)) : t) as number
}
/** '' or what is wrong with such a stored value */
export const storedProblem = (v: unknown, money = false) => typeof v !== 'string' ? '' : (money ? amountProblem(v) : countProblem(v)) || ''
