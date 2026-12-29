// Strict rules: ADMIN ONLY, never sent to the website (see legacy.service.js, property.controller.js, settings.model.js).
//  - common rules: one list per property type (settings."strictRules": { FM, AB, HL }), so a new property has them at once
//  - a property's own rules: properties."strictRules"
// The common defaults are the same as in lib/strictRules.ts
import { directionsTo } from './directions.js'

const COMMON = [
  'The final amount must be paid before check-in.',
  'Any vomiting or damage to property will result in additional charges.',
  'Please bring your ID with you at the property.',
]
const FARM = [...COMMON, 'Late check-out after 11:00 AM: ₹999 per hour (strictly no negotiation).']
const HOTEL = [...COMMON, 'Check-out time is 11:00 AM.'] // to start with; the admin changes them
export const COMMON_STRICT_RULES = { FM: FARM, AB: COMMON, HL: HOTEL }
/** saved common rules; a type that was never saved has the defaults (an emptied list stays empty) */
export const commonStrictRules = saved => ({ ...COMMON_STRICT_RULES, ...(saved ?? {}) })

/** Same rule: capitals, spaces and full stops do not matter (same in lib/strictRules.ts) */
export const ruleKey = r => r.toLowerCase().replace(/[\s.]+/g, ' ').trim()
const unique = l => l.filter((r, i) => r && l.findIndex(x => ruleKey(x) === ruleKey(r)) === i)
/** The list for the next bookings: what the admin saw (was) → what they left ticked (now). A list changed elsewhere meanwhile keeps those changes. */
export function mergeRules(saved, { was, now }) {
  if (JSON.stringify(saved) === JSON.stringify(was)) return unique(now).slice(0, 50)
  const has = (l, r) => l.some(x => ruleKey(x) === ruleKey(r))
  return unique([...saved.filter(r => !has(was, r) || has(now, r)), ...now.filter(r => !has(was, r))]).slice(0, 50)
}

/** Paid extras every farm starts with; the admin can change or remove them (same list in lib/strictRules.ts) */
export const FARM_EXTRAS = [{ name: 'Bonfire', price: '₹500', time: '7 PM to 12 AM' }, { name: 'Barbecue', price: '₹1,200', time: '7 PM to 12 AM' }, { name: 'Card games', price: '₹200' }]
/** At start, once ever: farms without paid extras get them. New farms get them when created, so a list emptied later stays empty. */
export async function fillFarmExtras() {
  const { query } = await import('../config/db.js')
  const { settingsRepository } = await import('../modules/settings/settings.repository.js')
  const { rowCount } = await query(
    `WITH once AS (INSERT INTO data_fixes (name) VALUES ('farm-extras') ON CONFLICT DO NOTHING RETURNING name)
     UPDATE properties SET "paidExtras" = $1::jsonb WHERE "paidExtras" = '[]' AND upper(code) LIKE 'FM%' AND EXISTS (SELECT 1 FROM once)`, [JSON.stringify(FARM_EXTRAS)])
  if (rowCount) await settingsRepository.bumpVersion() // admin pages opened before this must reload
}

/** At start, once ever: bonfire (now ₹500) and barbecue with their time in every farm. A charge the admin changed stays. */
export async function updateFarmExtras() {
  const { query } = await import('../config/db.js')
  const { settingsRepository } = await import('../modules/settings/settings.repository.js')
  if (!(await query(`INSERT INTO data_fixes (name) VALUES ('farm-extras-time') ON CONFLICT DO NOTHING`)).rowCount) return
  const { rows } = await query(`SELECT "publicId", "paidExtras" FROM properties WHERE upper(code) LIKE 'FM%'`)
  for (const { publicId, paidExtras } of rows) {
    const list = [...paidExtras]
    FARM_EXTRAS.filter(x => x.time).forEach((x, i) => {
      const at = list.findIndex(y => y.name.trim().toLowerCase() === x.name.toLowerCase())
      if (at < 0) list.splice(i, 0, x)
      else list[at] = { ...list[at], price: list[at].price === '₹700' && x.name === 'Bonfire' ? x.price : list[at].price, time: list[at].time || x.time }
    })
    await query(`UPDATE properties SET "paidExtras" = $2 WHERE "publicId" = $1`, [publicId, JSON.stringify(list)])
  }
  if (rows.length) await settingsRepository.bumpVersion()
}

/** Placeholder details until the admin enters the real ones; clearly not real (same in lib/strictRules.ts) */
export const DEMO_DETAILS = { wifiName: 'Demo-WiFi', wifiPassword: 'demo12345', caretakerName: 'Demo Caretaker', caretakerPhone: '0000000000' }
/** At start, once ever (after details from old bookings are copied): empty Wi-Fi / caretaker fields get the demo details */
export async function fillDemoDetails() {
  const { query } = await import('../config/db.js')
  const { settingsRepository } = await import('../modules/settings/settings.repository.js')
  const keys = Object.keys(DEMO_DETAILS)
  const { rowCount } = await query(
    `WITH once AS (INSERT INTO data_fixes (name) VALUES ('demo-details') ON CONFLICT DO NOTHING RETURNING name)
     UPDATE properties SET ${keys.map((k, i) => `"${k}" = CASE WHEN "${k}" = '' THEN $${i + 1} ELSE "${k}" END`).join(', ')}
     WHERE '' IN (${keys.map(k => `"${k}"`).join(', ')}) AND EXISTS (SELECT 1 FROM once)`, Object.values(DEMO_DETAILS))
  if (rowCount) await settingsRepository.bumpVersion()
}

/** Fields of a property only the admin may see (same list in lib/strictRules.ts) */
export const ADMIN_ONLY_FIELDS = ['strictRules', 'wifiName', 'wifiPassword', 'paidExtras', 'caretakerName', 'caretakerPhone', 'upiId', 'upiName', 'upiQr', 'stayInfo']
/** the property without its admin-only fields: use for everything a visitor can see */
export const publicProperty = p => ({ ...Object.fromEntries(Object.entries(p.toJSON ? p.toJSON() : p).filter(([k]) => !ADMIN_ONLY_FIELDS.includes(k))), directionsUrl: directionsTo(p).url })

// First own rules, by property code
const FIRST_RULES = {
  FM001: ['Bonfire is not allowed inside the property.'],
  FM003: ['The Pool Table is not accessible to guests.', 'Late check-out after 11:00 AM: ₹999 per hour (strictly no negotiation).'],
}
/** At start (after the property codes are set): fills "strictRules" of properties that never had it (NULL). Runs once per property. */
export async function fillFirstStrictRules() {
  const { query } = await import('../config/db.js')
  const { settingsRepository } = await import('../modules/settings/settings.repository.js')
  const { rowCount } = await query(
    `UPDATE properties SET "strictRules" = coalesce($1::jsonb -> upper(code), '[]'::jsonb) WHERE "strictRules" IS NULL`, [JSON.stringify(FIRST_RULES)])
  if (rowCount) await settingsRepository.bumpVersion() // admin pages opened before this must reload
}
