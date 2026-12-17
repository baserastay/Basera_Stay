// Alt text = what a photo shows, in words. Google Images and screen readers read it; visitors don't see it.
// Admin types it per photo (PropertyItem.imageAlts: photo link → text).
import type { PropertyItem } from './types'

/** "Aravali Farm – A Unit of Basera Stay's" → "Aravali Farm" */
const shortName = (title: string) => title.replace(/\s*[–—-]\s*a unit of .*$/i, '').replace(/\s+/g, ' ').trim()

export const ALT_MAX = 125
export const ALT_HINT = 'Describe what this photo shows, e.g. "Private swimming pool at farmhouse in Gurgaon". Be specific and true; don\'t repeat the same keywords on every photo.'
export const ALT_EXAMPLES = ['Private swimming pool at farmhouse in Gurgaon', 'Lawn decorated for birthday party at night', 'Master bedroom with king size bed', 'Living room with sofa set and TV']

/** The alt text for one of a property's photos: the admin's own description, else a short automatic one:
 *  "Aravali Farm, Gurgaon Manesar – photo 2" (property page) or the card title "3 BHK Farmhouse With Swimming Pool In Gurgaon" (cards). */
export function photoAlt(p: Pick<PropertyItem, 'title' | 'imageAlts'> & Partial<Pick<PropertyItem, 'location' | 'cardTitle'>> | null | undefined, src: string | undefined, n?: number, card = false): string {
  const own = src ? p?.imageAlts?.[src]?.trim() : ''
  if (own) return own
  if (card && p?.cardTitle?.trim()) return p.cardTitle.trim()
  const name = shortName(p?.title || '') || 'Farmhouse'
  const place = (p?.location || '').replace(/\s*[·|/]\s*/g, ', ').trim()
  const base = place && !name.toLowerCase().includes(place.toLowerCase()) ? `${name}, ${place}` : name
  return n && n > 1 ? `${base} – photo ${n}` : base
}
