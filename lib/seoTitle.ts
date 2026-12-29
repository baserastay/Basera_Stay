// Google title for a property page, built from its own data (Admin → Website Texts → "Property pages: title pattern").
// e.g. "Aravali Farm – 3 BHK Pool Farmhouse in Gurgaon Manesar | Basera"
import type { PropertyItem, SiteContent } from './types'
import { textOf } from './texts/groups'
import { kindLabel, stayKind } from './propertyTypes'

const MAX = 60 // Google cuts longer titles

type Content = Pick<SiteContent, 'texts'> & Partial<Pick<SiteContent, 'stayTypes'>> | null | undefined
/** The type as guests know it: "Hotel" is stored for Airbnb and "tag:hotel" for a tag of the admin; neither may reach Google */
const typeName = (p: PropertyItem, content: Content) => {
  const t = (p.propertyType || 'Farmhouse').trim()
  return stayKind(p, content?.stayTypes ?? null) === 'farm' && !t.startsWith('tag:') ? t : kindLabel(p, content?.stayTypes).trim()
}

/** "Aravali Farm – A Unit of Basera Stay's" → "Aravali Farm" (the brand is already at the end of the title) */
export const shortName = (title: string) =>
  title.replace(/\s*[–—-]\s*a unit of .*$/i, '').replace(/\s*\|\s*basera.*$/i, '').replace(/\s+/g, ' ').trim()

export function propertySeoTitle(p: PropertyItem, content: Content): string {
  const name = shortName(p.title || p.cardTitle || '') || 'Farmhouse'
  const type = typeName(p, content)
  // words already in the name are not repeated ("Hotel ShivAura" + Hotel; "Aravali Farm Noida" + "Noida · Sector 135" → "Sector 135")
  const nameWords = new Set(name.toLowerCase().split(/\W+/))
  const kind = nameWords.has(type.toLowerCase()) ? '' : p.showPool && /farm|villa/i.test(type) ? `Pool ${type}` : type
  const place = (p.location || '').split(/[·,|/]+|\s+/).map(w => w.trim()).filter(w => w && !nameWords.has(w.toLowerCase())).join(' ')
  const bhk = p.bedrooms > 0 ? `${p.bedrooms} BHK` : ''
  const build = (withPlace: boolean, withBhk = true) => textOf(content, 'seo.propertyTitle', { name, bhk: withBhk ? bhk : '', type: kind, place: withPlace ? place : '' })
    .replace(/\s+in\s+(?=\||$)/i, ' ')        // "{type} in {place}" with no place
    .replace(/\s+–\s+(?=\s*\||$)/, ' ')        // nothing after the dash
    .replace(/\s{2,}/g, ' ').replace(/\s+\|/g, ' |').trim()
  // too long: drop "3 BHK" first (the place is the stronger search word), then the place
  for (const t of [build(true), build(true, false), build(false)]) if (t.length <= MAX) return t
  return build(false, false)
}

const MAX_DESC = 160 // Google cuts longer descriptions

/** Google description for a property page, from its own data, e.g.
 *  "3 BHK farmhouse with private pool in Gurgaon Manesar for 20-30 guests. From ₹10,000/night. Check open dates and book on call or WhatsApp." */
export function propertySeoDescription(p: PropertyItem, content: Content): string {
  const type = typeName(p, content).toLowerCase().replace(/\bairbnb\b/g, 'Airbnb')
  const what = [p.bedrooms > 0 ? `${p.bedrooms} BHK` : '', type, p.showPool ? 'with private pool' : ''].filter(Boolean).join(' ')
  const place = (p.location || '').replace(/\s*[·|/]\s*/g, ', ').trim()
  const g = (p.guests || '').trim()
  const guests = /\d/.test(g) ? ` for ${g.replace(/guest'?s?/i, '').trim().toLowerCase().replace(/^(\d)/, '$1')} guests` : ''
  const amount = (p.price || p.cardPrice || '').match(/₹\s?[\d,]+/)?.[0]?.replace(/\s/g, '')
  const price = amount ? `From ${amount}${p.pricing?.mode === 'person' ? ' per person' : ''}/night` : ''
  const build = (withTail: boolean) => {
    let t = textOf(content, 'seo.propertyDescription', { what: what.charAt(0).toUpperCase() + what.slice(1), place, guests, price })
    if (!place) t = t.replace(/\s+in\s+(?=[.\s]|for\b)/, ' ')
    if (!price) t = t.replace(/\.\s*\.\s*/, '. ')
    if (!withTail) t = t.replace(/\s*Check open dates.*$/i, '')
    return t.replace(/\s{2,}/g, ' ').replace(/\s+\./g, '.').trim()
  }
  const full = build(true)
  if (full.length <= MAX_DESC) return full
  const short = build(false)
  if (short.length <= MAX_DESC) return short
  // last resort: the admin's own description, cut at a sentence end
  const own = (p.description || '').replace(/\s+/g, ' ').trim()
  const cut = own.slice(0, MAX_DESC); const end = cut.lastIndexOf('. ')
  return end > 60 ? cut.slice(0, end + 1) : short.slice(0, MAX_DESC - 1).replace(/\s+\S*$/, '') + '…'
}
