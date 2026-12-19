// Property codes by category: FM001 (farm), HL001 (hotel), AB001 (Airbnb). Same rules as server/src/utils/propertyCode.js.
// A code is stored on the property and never reused: a new one is the highest number of its letters + 1.
import { isHotelStay, isAirbnbStay } from './urls'

export const CODE_RE = /^(FM|HL|AB)\d{3,4}$/
export const CODE_CATEGORIES = [
  { letters: 'FM', name: 'Farm properties' },
  { letters: 'HL', name: 'Hotel properties' },
  { letters: 'AB', name: 'Airbnb properties' },
] as const
type P = { id: string; code?: string; propertyType?: string; roomTypes?: unknown[] }

/** FM / HL / AB for this property's type */
export const codeLetters = (p: Omit<P, 'id'>) => (isHotelStay(p) ? 'HL' : isAirbnbStay(p) ? 'AB' : 'FM')
const norm = (c?: string) => (c ?? '').trim().toUpperCase()
/** true when the code has the right form and the right letters for the property's type */
export const codeFits = (p: Omit<P, 'id'>) => CODE_RE.test(norm(p.code)) && norm(p.code).startsWith(codeLetters(p))
/** why a code cannot be used, or '' */
export function codeProblem(p: Omit<P, 'id'>): string {
  const c = norm(p.code), L = codeLetters(p)
  if (!c) return 'Enter a property code'
  if (!CODE_RE.test(c)) return `Use 2 letters + 3 digits, e.g. ${L}001`
  if (!c.startsWith(L)) return `This is a ${CODE_CATEGORIES.find(x => x.letters === L)!.name.replace(' properties', '').toLowerCase()} property, so its code must start with ${L}`
  return ''
}
/** next free code for this property's type: highest number in use (live + Recovery) + 1 */
export function nextCode(p: Omit<P, 'id'> & { id?: string }, all: P[]): string {
  const L = codeLetters(p)
  const max = Math.max(0, ...all.filter(x => x.id !== p.id).map(x => norm(x.code)).filter(c => CODE_RE.test(c) && c.startsWith(L)).map(c => Number(c.slice(2))))
  return L + String(max + 1).padStart(3, '0')
}
/** the property with a valid code: kept if it fits its type, else the next free one */
export const withFittingCode = <T extends P>(p: T, all: P[]): T => (codeFits(p) ? p : { ...p, code: nextCode(p, all) })
