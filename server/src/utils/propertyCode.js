// Property code shown to guests ("BAS001"). A property can have its own code (Admin → property → Property code);
// empty = automatic: the prefix (Admin → Contact → Property code letters, default BAS) + the id padded to 3 digits.
// Codes must be unique across live properties and Recovery (so a restore never creates a duplicate).
import { isPhoneText } from './people.js'
export const DEFAULT_CODE_PREFIX = 'BAS'
export const autoCode = (id, prefix) => `${(prefix ?? '').trim().toUpperCase() || DEFAULT_CODE_PREFIX}${String(id).padStart(3, '0')}`
// New convention: FM001 (farm), HL001 (hotel: Hotel tag or room categories), AB001 (Airbnb: type "Hotel"). Same as lib/propertyCodes.ts
export const CODE_RE = /^(FM|HL|AB)\d{3,4}$/
export const codeLetters = p => (p.propertyType === 'tag:hotel' || (Array.isArray(p.roomTypes) && p.roomTypes.length) ? 'HL'
  : (p.propertyType ?? '').trim().toLowerCase() === 'hotel' ? 'AB' : 'FM')
const norm = c => (c ?? '').trim().toUpperCase()
export const codeFits = p => CODE_RE.test(norm(p.code)) && norm(p.code).startsWith(codeLetters(p))
const idNum = p => Number(p.publicId ?? p.id) || 0
/**
 * Gives every property whose code is missing, badly formed or of the wrong type (FM on a hotel…) the next
 * free code of its type (highest number in use + 1, never reused). Oldest property first. Changes `list` in place;
 * returns the properties that got a new code.
 */
const KIND = { FM: 'farm', HL: 'hotel', AB: 'Airbnb' }
/** A code that was typed but cannot be used (wrong form or wrong letters for the type) → message, else '' (empty = gets one) */
export function codeError(p) {
  const c = norm(p.code), L = codeLetters(p), name = (p.title || p.cardTitle || 'this property').trim()
  if (!c || codeFits(p)) return ''
  if (!CODE_RE.test(c)) return `Property code ${c} of “${name}”: use 2 letters + 3 digits, e.g. ${L}001 (FM farm, HL hotel, AB Airbnb)`
  return `Property code ${c} of “${name}”: a ${KIND[L]} property's code must start with ${L}`
}
/** Other things a property cannot be saved with → message, else ''. Only what differs from `old` is checked, so old data never blocks a save */
export function detailsError(p, old) {
  const name = (p.title || p.cardTitle || 'this property').trim(), tel = p.caretakerPhone ?? '', rooms = l => (l ?? []).map(r => (r.name ?? '').trim().toLowerCase())
  if (tel && tel !== old?.caretakerPhone && !isPhoneText(tel)) return `Caretaker number of “${name}”: enter a number with at least 10 digits, without letters`
  if (old?.mapUrl?.trim() && !p.mapUrl?.trim()) return `“${name}” needs its Google Maps link: guests get it in the WhatsApp message, email and PDF`
  const now = rooms(p.roomTypes), twice = p.roomTypes?.find((_, i) => now.indexOf(now[i]) !== i)
  return twice && now.join('\n') !== rooms(old?.roomTypes).join('\n') ? `“${name}” has two room categories called “${twice.name.trim()}”. Give each a different name` : ''
}
export function assignCodes(list) {
  const changed = []
  for (const p of [...list].sort((a, b) => idNum(a) - idNum(b))) {
    if (codeFits(p)) { p.code = norm(p.code); continue }
    const L = codeLetters(p)
    const max = Math.max(0, ...list.filter(x => x !== p && codeFits(x) && norm(x.code).startsWith(L)).map(x => Number(norm(x.code).slice(2))))
    p.code = L + String(max + 1).padStart(3, '0')
    changed.push(p)
  }
  return changed
}
export const codeOf = (p, prefix) => ((p.code ?? '').trim() ? p.code.trim().toUpperCase() : autoCode(p.publicId ?? p.id, prefix))

/** first clash as a readable message, or '' */
export function duplicateCodeMessage(list, prefix) {
  const seen = new Map()
  for (const p of list) {
    const c = codeOf(p, prefix).toUpperCase(), name = (p.title || p.cardTitle || `property #${p.publicId ?? p.id}`).trim()
    if (seen.has(c)) return `Property code ${c} is used by both “${seen.get(c)}” and “${name}”. Each property needs its own code.`
    seen.set(c, name)
  }
  return ''
}

/** At start: properties without a code of the new kind (FM / HL / AB) get one, oldest first. Runs only when something needs it. */
export async function migratePropertyCodes() {
  const { propertyRepository: repo } = await import('../modules/properties/property.repository.js')
  const { settingsRepository } = await import('../modules/settings/settings.repository.js')
  const all = (await repo.all()).map(p => ({ ...p }))
  const changed = assignCodes(all)
  for (const p of changed) await repo.update(p.publicId, { code: p.code })
  if (changed.length) {
    await settingsRepository.bumpVersion() // admin panels open before this must reload, so they never save the old codes back
    console.log(`🏷️  Property codes updated to FM/HL/AB: ${changed.map(p => `${p.title || p.publicId} → ${p.code}`).join(', ')}`)
  }
}
