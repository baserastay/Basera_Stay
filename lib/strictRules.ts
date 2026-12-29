// Strict rules: shown in the admin panel only, never sent to visitors. Same defaults as server/src/utils/strictRules.js.
import type { PaidExtra, SiteContent, StrictRules } from './types'

const COMMON = [
  'The final amount must be paid before check-in.',
  'Any vomiting or damage to property will result in additional charges.',
  'Please bring your ID with you at the property.',
]
const FARM = [...COMMON, 'Late check-out after 11:00 AM: ₹999 per hour (strictly no negotiation).']
const HOTEL = [...COMMON, 'Check-out time is 11:00 AM.'] // to start with; the admin changes them
const COMMON_STRICT_RULES: StrictRules = { FM: FARM, AB: COMMON, HL: HOTEL }
/** Rules shared by every property of a type (FM / AB / HL); a type that was never saved has the defaults */
export const commonStrictRules = (saved?: Partial<StrictRules>): StrictRules => ({ ...COMMON_STRICT_RULES, ...(saved ?? {}) })

/** Same rule: capitals, spaces and full stops do not matter (same on the server) */
export const ruleKey = (r: string) => r.toLowerCase().replace(/[\s.]+/g, ' ').trim()

/** Paid extras every farm starts with (same list as server/src/utils/strictRules.js) */
export const FARM_EXTRAS: PaidExtra[] = [{ name: 'Bonfire', price: '₹500', time: '7 PM to 12 AM' }, { name: 'Barbecue', price: '₹1,200', time: '7 PM to 12 AM' }, { name: 'Card games', price: '₹200' }]

/** Placeholder details until the admin enters the real ones (same in server/src/utils/strictRules.js) */
export const DEMO_DETAILS = { wifiName: 'Demo-WiFi', wifiPassword: 'demo12345', caretakerName: 'Demo Caretaker', caretakerPhone: '0000000000' }
export const hasDemo = (x: Partial<Record<keyof typeof DEMO_DETAILS, string>>) => (Object.keys(DEMO_DETAILS) as (keyof typeof DEMO_DETAILS)[]).some(k => x[k] === DEMO_DETAILS[k])

/** What visitors may see: no hidden or deleted properties, no admin-only fields (same list as ADMIN_ONLY_FIELDS on the server) */
export function publicContent(c: SiteContent): SiteContent {
  const { strictRules: _adminOnly, ...rest } = c
  return { ...rest, trash: [], properties: c.properties.filter(p => !p.hidden).map(({ strictRules: _r, wifiName: _n, wifiPassword: _w, paidExtras: _x, caretakerName: _c, caretakerPhone: _p, upiId: _u, upiName: _m, upiQr: _q, stayInfo: _s, ...p }) => p) }
}
