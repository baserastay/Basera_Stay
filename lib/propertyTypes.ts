import type { StayTypes, StayKindSettings, StayExtra } from './types'

// Property types the admin can choose (shown as a tag on the property page)
export const PROPERTY_TYPES = [
  { value: 'Farmhouse', icon: '🏡' },
  { value: 'Hotel', icon: '🏨' },
  { value: 'Farmstay', icon: '🌾' },
  { value: 'Airbnb Unit', icon: '🏢' },
] as const
export const DEFAULT_PROPERTY_TYPE = 'Farmhouse'

/**
 * Gallery / admin grouping ("kind"):
 *  - 'hotel'      propertyType "Hotel" (shown as Airbnb by default)
 *  - 'tag:<slug>' a tag the admin added (Admin → Properties → tags & sections); propertyType stores that id
 *  - 'farm'       everything else, and properties whose custom tag was deleted
 */
export type StayKind = string
/** The "Hotel" tag (Admin → Properties → tags & sections) that the menu's Hotel link opens. 'hotel' above is Airbnb, for old data and links */
export const HOTEL_TAG = 'tag:hotel'
export const TAG_ID = /^tag:[a-z0-9-]{1,40}$/
export const isTagId = (s: string) => TAG_ID.test(s)

/** Pass the site's stayTypes so a property whose tag was deleted falls back to Farmhouse */
export const stayKind = (p: { propertyType?: string }, st?: Partial<StayTypes> | null): StayKind => {
  const t = (p?.propertyType ?? '').trim()
  if (t.toLowerCase() === 'hotel') return 'hotel'
  if (isTagId(t) && (st === undefined || (st?.extra ?? []).some(e => e?.id === t))) return t
  return 'farm'
}
export const STAY_DEFAULTS: StayTypes = {
  farm: { label: 'Farmhouses', one: 'Farmhouse', icon: '🏡', points: 'Whole villa just for you · Private pool & lawn · Groups, parties, weekends', color: '#1f6b3a', soft: '#e8f3ec', showTag: true },
  hotel: { label: 'Airbnb', one: 'Airbnb', icon: '🏨', points: 'Whole private apartment · Kitchen & Wi-Fi · Couples, families, work trips', color: '#0f766e', soft: '#e6f4f2', showTag: true },
  splitSections: true,
  extra: [],
}
/** Defaults for a newly added tag */
export const NEW_TAG_DEFAULTS: StayKindSettings = { label: 'Villas', one: 'Villa', icon: '🏠', points: '', color: '#7c3aed', soft: '#f3eefe', showTag: true }

/** value stored in propertyType for a kind */
export const kindValue = (k: StayKind) => (k === 'farm' ? 'Farmhouse' : k === 'hotel' ? 'Hotel' : k)

export type KindEntry = StayKindSettings & { key: StayKind; custom: boolean }
/** stayTypes with all tags in order (Farmhouse, Airbnb, then the admin's own) */
export type StayView = StayTypes & { extra: StayExtra[]; list: KindEntry[]; get: (k: StayKind) => StayKindSettings }

/** The choices admins pick from: stored as "Farmhouse" / "Hotel" / "tag:…", shown with the customised icon + name */
export const kindOptions = (st?: Partial<StayTypes> | null) =>
  stayTypesOf(st).list.map(e => ({ value: kindValue(e.key), kind: e.key, icon: e.icon, label: e.one }))
/** Label to show for a property's type (customised name) */
export const kindLabel = (p: { propertyType?: string }, st?: Partial<StayTypes> | null) => stayTypesOf(st).get(stayKind(p, st ?? null)).one

export const HEX = /^#[0-9a-fA-F]{6}$/
/** Saved admin settings merged over the defaults (empty text / bad colours fall back) */
export function stayTypesOf(st?: Partial<StayTypes> | null, raw = false): StayView {
  const norm = (v: any, d: StayKindSettings): StayKindSettings => {
    v = v ?? {}
    const t = (x: any, f: string) => (typeof x === 'string' && x.trim() ? x : f)
    return { label: t(v.label, d.label), one: t(v.one, d.one), icon: typeof v.icon === 'string' ? v.icon : d.icon, points: typeof v.points === 'string' ? v.points : d.points,
      color: (raw ? typeof v.color === 'string' : HEX.test(v.color ?? '')) ? v.color : d.color, soft: (raw ? typeof v.soft === 'string' : HEX.test(v.soft ?? '')) ? v.soft : d.soft, showTag: v.showTag !== false }
  }
  const farm = norm(st?.farm, STAY_DEFAULTS.farm), hotel = norm(st?.hotel, STAY_DEFAULTS.hotel)
  const seen = new Set<string>()
  const extra: StayExtra[] = (Array.isArray(st?.extra) ? st!.extra : [])
    .filter(e => e && typeof e.id === 'string' && isTagId(e.id) && !seen.has(e.id) && seen.add(e.id))
    .map(e => ({ id: e.id, ...norm(e, NEW_TAG_DEFAULTS) }))
  const trash = (Array.isArray(st?.trash) ? st!.trash : []).filter(e => e && typeof e.id === 'string' && isTagId(e.id) && !seen.has(e.id) && seen.add(e.id))
  const view = { farm, hotel, splitSections: st?.splitSections !== false, extra, trash } as StayView
  const list: KindEntry[] = [{ key: 'farm', custom: false, ...farm }, { key: 'hotel', custom: false, ...hotel }, ...extra.map(({ id, ...s }) => ({ key: id, custom: true, ...s }))]
  // not saved with the settings: helpers only
  Object.defineProperties(view, {
    list: { value: list, enumerable: false },
    get: { value: (k: StayKind) => list.find(e => e.key === k) ?? list[0], enumerable: false },
  })
  return view
}

/** id for a new tag from its name: "Luxury Villas" → "tag:luxury-villas" (unique among existing ids) */
export function newTagId(name: string, taken: string[]): string {
  const base = 'tag:' + ((name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)) || 'tag')
  let id = base, n = 2
  while (taken.includes(id)) id = `${base}-${n++}`
  return id
}
