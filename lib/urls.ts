// Public web addresses (URL slugs). One place, so links, sitemap, canonicals and schema always agree.
import type { PropertyItem } from './types'

/** All farmhouses (was /Gallery — old spellings get a 301 in middleware.ts) */
export const ALL_STAYS = '/farmhouses-in-gurgaon'
/** Property pages live under /farmhouse/<slug> (was /property/<id> — that now 301s here) */
export const PROPERTY_BASE = '/farmhouse'

/** "Aravali Farm Gurgaon!" → "aravali-farm-gurgaon" (lower case, a–z 0–9 and -, max 80) */
export function slugify(s: string): string {
  return (s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Suggested address for a property: short name + its town, e.g. "aravali-farm-gurgaon" */
export function autoSlug(p: Pick<PropertyItem, 'title' | 'cardTitle' | 'location' | 'id'>): string {
  const name = (p.title || p.cardTitle || '').replace(/\s*[–—-]\s*a unit of .*$/i, '').trim()
  const nameWords = new Set(slugify(name).split('-'))
  const placeWords = slugify(p.location || '').split('-').filter(w => w && !/^\d+$/.test(w) && !['near', 'sector', 'road', 'the', 'and'].includes(w))
  // name already says where it is ("Aravali Farm Noida") → nothing added; else the first place word
  const town = placeWords.some(w => nameWords.has(w)) ? '' : placeWords[0] ?? ''
  return slugify(`${name} ${town}`) || `farmhouse-${slugify(p.id) || 'stay'}`
}

/** id → slug for a whole list: the admin's own slug, else the suggested one; a clash gets "-<id>" added */
export function slugMap(list: Pick<PropertyItem, 'id' | 'slug' | 'title' | 'cardTitle' | 'location'>[]): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<string>()
  // stable whatever the list order: the older property (smaller id) keeps the plain address
  const byAge = [...list].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0) || a.id.localeCompare(b.id))
  // own slugs first, so an admin-chosen address always wins
  for (const own of [true, false]) for (const p of byAge) {
    if (out.has(p.id) || !!p.slug?.trim() !== own) continue
    let s = own ? p.slug!.trim() : autoSlug(p)
    if (used.has(s)) s = `${s}-${slugify(p.id)}`
    used.add(s); out.set(p.id, s)
  }
  return out
}

/** "/farmhouse/aravali-farm-gurgaon" for a property, given every property (live + hidden) so slugs stay unique */
export function propertyPath(p: Pick<PropertyItem, 'id'>, all: Pick<PropertyItem, 'id' | 'slug' | 'title' | 'cardTitle' | 'location'>[]): string {
  const s = slugMap(all).get(p.id) ?? slugify(p.id)
  return `${PROPERTY_BASE}/${s}`
}

/**
 * The property that already has this address (or would lose its address to it), excluding `self`.
 * Used by the admin panel so an address chosen for one property never silently changes another one's.
 */
export function slugTakenBy<T extends Pick<PropertyItem, 'id' | 'slug' | 'title' | 'cardTitle' | 'location'>>(slug: string, self: string, all: T[]): T | undefined {
  if (!slug) return undefined
  const others = all.filter(p => p.id !== self)
  const now = slugMap(others) // the others' addresses without this property
  return others.find(p => now.get(p.id) === slug)
}
