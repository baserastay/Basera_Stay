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
 *  - 'tag:villa', 'tag:hotel'  the default tags Villa and Hotel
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
  if (isTagId(t) && (st === undefined || isDefaultTag(t) || (st?.extra ?? []).some(e => e?.id === t))) return t
  return 'farm'
}
/** The four tags every site has: they can be hidden, not deleted. White text is readable on every colour */
export const VILLA_TAG = 'tag:villa'
export const STAY_DEFAULTS: StayTypes = {
  farm: { label: 'Farmhouses', one: 'Farmhouse', icon: '🏡', points: 'Whole villa just for you · Private pool & lawn · Groups, parties, weekends', color: '#1f6b3a', soft: '#e8f3ec', showTag: true },
  hotel: { label: 'Airbnb', one: 'Airbnb', icon: '🏢', points: 'Whole private apartment · Kitchen & Wi-Fi · Couples, families, work trips', color: '#c02f4e', soft: '#fdecef', showTag: true },
  splitSections: true,
  extra: [
    { id: VILLA_TAG, label: 'Villas', one: 'Villa', icon: '🏠', points: 'Whole villa just for you · Private pool & lawn · Groups, parties, weekends', color: '#6d3fa6', soft: '#f2ecfa', showTag: true },
    { id: HOTEL_TAG, label: 'Hotels', one: 'Hotel', icon: '🏨', points: 'Book a single room · Daily housekeeping · Couples, families, work trips', color: '#c24a08', soft: '#fff4ea', showTag: true },
  ],
}
export const isDefaultTag = (k: StayKind) => k === 'farm' || k === 'hotel' || STAY_DEFAULTS.extra!.some(e => e.id === k)
/** Defaults for a newly added tag */
export const NEW_TAG_DEFAULTS: StayKindSettings = { label: 'Tag', one: 'Tag', icon: '🏠', points: '', color: '#9a5b0b', soft: '#fbf2e2', showTag: true }
/** colours for the admin's own tags: a new tag gets the first one that is not used yet */
const TAG_COLORS = [['#9a5b0b', '#fbf2e2'], ['#0f766e', '#e6f4f2'], ['#a3357f', '#fbebf5'], ['#4a5568', '#eef1f5'], ['#1d5a96', '#e8f1fa']] // no orange: that is Hotel
export const newTagColors = (used: string[]) => { const [color, soft] = TAG_COLORS.find(([c]) => !used.includes(c)) ?? TAG_COLORS[used.length % TAG_COLORS.length]; return { color, soft } }
/** Colours the default tags had before: saved with every save, so nobody chose them. They become today's */
const OLD_COLORS = ['#0f766e #e6f4f2', '#a16207 #fbf3e2', '#7c3aed #f3eefe', '#1d5a96 #e8f1fa']

export const defaultsOfKind = (k: StayKind): StayKindSettings => {
  if (k === 'farm' || k === 'hotel') return STAY_DEFAULTS[k]
  const e = STAY_DEFAULTS.extra!.find(x => x.id === k); if (!e) return NEW_TAG_DEFAULTS
  const { id: _id, ...d } = e; return d
}

/** value stored in propertyType for a kind */
export const kindValue = (k: StayKind) => (k === 'farm' ? 'Farmhouse' : k === 'hotel' ? 'Hotel' : k)

export type KindEntry = StayKindSettings & { key: StayKind; custom: boolean }
/** stayTypes with all tags in order (Farmhouse, Airbnb, Villa, Hotel, then the admin's own) */
export type StayView = StayTypes & { extra: StayExtra[]; list: KindEntry[]; get: (k: StayKind) => StayKindSettings }

/** The choices admins pick from: stored as "Farmhouse" / "Hotel" / "tag:…", shown with the customised icon + name */
export const kindOptions = (st?: Partial<StayTypes> | null) =>
  stayTypesOf(st).list.map(e => ({ value: kindValue(e.key), kind: e.key, icon: e.icon, label: e.one, hidden: !!e.hidden }))
/** kindOptions without the hidden tags, except the one that is chosen now */
export const kindChoices = (st?: Partial<StayTypes> | null, now?: string) => kindOptions(st).filter(o => !o.hidden || o.value === now)
/** Label to show for a property's type (customised name) */
export const kindLabel = (p: { propertyType?: string }, st?: Partial<StayTypes> | null) => stayTypesOf(st).get(stayKind(p, st ?? null)).one

export const HEX = /^#[0-9a-fA-F]{6}$/
/** Saved admin settings merged over the defaults (empty text / bad colours fall back) */
export function stayTypesOf(st?: Partial<StayTypes> | null, raw = false): StayView {
  const norm = (v: any, d: StayKindSettings, isDefault = true): StayKindSettings => {
    v = v ?? {}
    if (isDefault && OLD_COLORS.includes(`${v.color} ${v.soft}`.toLowerCase())) v = { ...v, color: d.color, soft: d.soft, icon: v.icon === '🏨' ? d.icon : v.icon }
    const t = (x: any, f: string) => (typeof x === 'string' && x.trim() ? x : f)
    return { label: t(v.label, d.label), one: t(v.one, d.one), icon: typeof v.icon === 'string' ? v.icon : d.icon, points: typeof v.points === 'string' ? v.points : d.points,
      color: (raw ? typeof v.color === 'string' : HEX.test(v.color ?? '')) ? v.color : d.color, soft: (raw ? typeof v.soft === 'string' : HEX.test(v.soft ?? '')) ? v.soft : d.soft, showTag: v.showTag !== false,
      ...(v.hidden === true && { hidden: true, hid: Array.isArray(v.hid) ? v.hid.filter((x: any) => typeof x === 'string') : [] }) }
  }
  const farm = norm(st?.farm, STAY_DEFAULTS.farm), hotel = norm(st?.hotel, STAY_DEFAULTS.hotel)
  const seen = new Set<string>()
  const saved = Array.isArray(st?.extra) ? st!.extra : []
  // the default ones are always there (also when one was deleted before they became defaults), then the admin's own
  const base: StayExtra[] = STAY_DEFAULTS.extra!.map(d => { seen.add(d.id); return { id: d.id, ...norm([...saved, ...(Array.isArray(st?.trash) ? st!.trash : [])].find(e => e?.id === d.id), defaultsOfKind(d.id)) } })
  const extra: StayExtra[] = [...base, ...saved
    .filter(e => e && typeof e.id === 'string' && isTagId(e.id) && !seen.has(e.id) && seen.add(e.id))
    .map(e => ({ id: e.id, ...norm(e, NEW_TAG_DEFAULTS, false) }))]
  const trash = (Array.isArray(st?.trash) ? st!.trash : []).filter(e => e && typeof e.id === 'string' && isTagId(e.id) && !seen.has(e.id) && seen.add(e.id))
  const view = { farm, hotel, splitSections: st?.splitSections !== false, extra, trash } as StayView
  const list: KindEntry[] = [{ key: 'farm', custom: false, ...farm }, { key: 'hotel', custom: false, ...hotel }, ...extra.map(({ id, ...s }) => ({ key: id, custom: !isDefaultTag(id), ...s }))]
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
