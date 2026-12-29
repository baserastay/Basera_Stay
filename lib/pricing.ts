// Prices per property (Admin → Pricing): one place for the text on the website, the rate card, the estimate in the enquiry form and
// the amount offered in a new booking, so they can never disagree. The server only stores the numbers (property.validation.js).
import type { PriceTier, Pricing, PropertyItem, RoomType } from './types'
import { storedProblem } from './amounts'
import { isAirbnbStay, isHotelStay } from './urls'
import { guestsLow, maxGuestsOf } from './guestOptions'
import { addDays, isDate, nightsBetween, MAX_NIGHTS } from './stayDates'

export const WEEKEND = [5, 6] // the nights of Friday and Saturday (0 = Sunday)
export const NO_PRICING: Pricing = { mode: 'night', price: 0, weekendPrice: 0, included: 0, extraPerson: 0, minGuests: 0, weekendDays: WEEKEND }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WEEK = [1, 2, 3, 4, 5, 6, 0].map(n => ({ n, name: DAYS[n] })) // Monday first
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export const pricingOf = (p?: Pick<PropertyItem, 'pricing'> | null): Pricing => ({ ...NO_PRICING, ...(p?.pricing ?? {}) })
/** a number that can be used: a box with a wrong value holds text until it is corrected */
const good = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0)
export const weekendNames = (p?: Pick<PropertyItem, 'pricing'> | null) => WEEK.filter(d => pricingOf(p).weekendDays.includes(d.n)).map(d => d.name).join(', ')
/** mode 'guests': the rows that have a price, fewest guests first */
export const tiersOf = (p?: Pick<PropertyItem, 'pricing'> | null): PriceTier[] => (pricingOf(p).tiers ?? []).filter(t => good(t.price)).sort((a, b) => a.guests - b.guests)
/** "7" or, when counts are left out, "6–10" */
export const tierRange = (l: PriceTier[], i: number) => { const lo = (l[i - 1]?.guests ?? 0) + 1, hi = l[i].guests; return lo === hi ? String(hi) : `${lo}–${hi}` }
/** the rows a visitor can use: none above the most guests of the property ("6–10" becomes "6–8" where 8 are allowed) */
export const tiersShown = (p: PropertyItem): PriceTier[] => {
  const cap = maxGuestsOf(p.guests), l = tiersOf(p)
  const shown = cap ? l.filter((_, i) => (l[i - 1]?.guests ?? 0) < cap).map(t => ({ ...t, guests: Math.min(t.guests, cap) })) : l
  // rows that cost the same are one line: "1–10 guests", not ten lines with one price
  const same = (a: PriceTier, b?: PriceTier) => !!b && a.price === b.price && (good(a.weekendPrice) || a.price) === (good(b.weekendPrice) || b.price)
  return shown.filter((t, i) => !same(t, shown[i + 1]))
}
/** Guest choices of a form: every single number where the price depends on it (up to 50 guests), else the usual list. What is already chosen always stays in the list */
export function guestChoices(list: string[], p: PropertyItem | undefined, cap: number | null, chosen = '', room?: RoomType): string[] {
  const x = pricingOf(p), hotel = !!p && isHotelStay(p)
  const depends = !!p && (hotel ? (good(room?.price) && good(room?.extraPerson)) || (room ? [room] : p.roomTypes ?? []).some(hasOccupancy) : hasPricing(p) && (x.mode !== 'night' || good(x.extraPerson)))
  const out = depends && cap && cap <= 50 ? [...Array.from({ length: cap }, (_, i) => String(i + 1)), ...list.filter(g => (guestsLow(g) ?? 0) > cap)] : [...list]
  if (chosen && !out.includes(chosen)) { const at = out.findIndex(g => (guestsLow(g) ?? 0) > (guestsLow(chosen) ?? 0)); out.splice(at < 0 ? out.length : at, 0, chosen) }
  return out
}
/** Hotel rooms: the price is for 2 guests. true = 1 guest pays another price. From the 3rd guest on extraPerson is added, if the room takes more than 2 */
export const ROOM_BASE = 2
export const hasOccupancy = (r?: Partial<RoomType> | null) => !!r && good(r.price) > 0 && good(r.onePrice) > 0
/** What a room costs for one night with so many guests, without the charge for extra guests. own = the price of that date (for 2 guests): 1 guest keeps the distance to it, or has a price of its own on that date (ownOne) */
export function roomNight(r: Partial<RoomType>, people: number, weekend: boolean, own = 0, ownOne = 0): number {
  const price = good(r.price), two = (weekend && good(r.weekendPrice)) || price, day = people === 1 ? good(r.onePrice) : 0
  if (people === 1 && ownOne) return Math.min(ownOne, own || two)
  if (!day) return own || two
  const usual = (weekend && good(r.oneWeekend)) || Math.max(1, two + day - price) // no weekend price of its own: as much less as on a weekday
  return own ? Math.max(1, own + usual - two) : usual
}
/** '' or why the price for 1 guest does not fit */
function occupancyProblem(r: RoomType): string {
  if (r.oneWeekend && !r.onePrice) return 'enter the weekday price for 1 guest too'
  for (const weekend of good(r.onePrice) ? [false, true] : []) {
    const one = roomNight(r, 1, weekend), two = roomNight(r, 2, weekend)
    if (one > two) return `${weekend ? 'on weekend nights, ' : ''}1 guest (${rupees(one)}) cannot cost more than 2 guests (${rupees(two)})`
  }
  return ''
}
/** a farmhouse starts with a row for 1, 2, 3 … 20 guests, whatever its size */
const FARM_ROWS = 20
/** rows to start with, others: every count for a small place, steps of 5 for a big one */
export const firstTiers = (most: number | null, farm = false): PriceTier[] => {
  const n = farm ? FARM_ROWS : most || 10, counts = farm || n <= 12 ? Array.from({ length: n }, (_, i) => i + 1) : Array.from({ length: Math.ceil(n / 5) }, (_, i) => Math.min(n, (i + 1) * 5))
  return counts.slice(0, 40).map(guests => ({ guests, price: 0, weekendPrice: 0 }))
}
/** rows whose weekday price is still empty: the default price can only be saved when there are none */
export const emptyRows = (x: Pricing) => (x.mode === 'guests' ? (x.tiers ?? []).filter(t => !t.price).map(t => t.guests).sort((a, b) => a - b) : [])
export const emptyRowsText = (list: number[]) => (list.length ? `fill the weekday price in every row, or remove the rows you do not need. Empty: ${list.slice(0, 12).join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''} ${list.length === 1 && list[0] === 1 ? 'guest' : 'guests'}` : '')
const MAX_ROWS = 40 // the server's limit
/** one price for the whole property, or per person, written as rows by number of guests: every group pays what it paid before */
function flatToRows(p: PropertyItem, x: Pricing): Pricing {
  const person = x.mode === 'person', most = maxGuestsOf(p.guests) ?? 0, included = person ? 0 : good(x.included), extra = included ? good(x.extraPerson) : 0
  const start = firstTiers(most || null, !isAirbnbStay(p)).map(t => t.guests), last = start[start.length - 1]
  let counts = start
  if (person || extra) { // every number of guests has its own price
    const n = Math.max(last, most, included)
    counts = Array.from({ length: Math.min(n, MAX_ROWS) }, (_, i) => i + 1)
    if (included > MAX_ROWS) counts[MAX_ROWS - 1] = included
  } else if (most > last) counts = [...start.slice(0, MAX_ROWS - 1), most]
  const cost = (n: number, price: number) => Math.min(10_000_000, person ? price * Math.max(n, good(x.minGuests)) : price + extra * Math.max(0, n - included))
  return {
    ...x, mode: 'guests', price: 0, weekendPrice: 0, included: 0, minGuests: 0, extraPerson: person ? good(x.price) : extra,
    tiers: counts.map(guests => ({ guests, price: cost(guests, good(x.price)), weekendPrice: good(x.weekendPrice) ? cost(guests, good(x.weekendPrice)) : 0 })),
    dates: Object.fromEntries(Object.entries(x.dates ?? {}).filter(([, v]) => good(v[0])).map(([d, v]) => [d, Object.fromEntries(counts.map(n => [n, cost(n, good(v[0]))]))])),
  }
}
/** what Admin → Pricing edits: a farmhouse or Airbnb always has rows by number of guests: filled from its one price, or empty ones to start with */
export const editPricing = (p: PropertyItem): Pricing => {
  const x = pricingOf(p)
  if (isHotelStay(p) || x.mode === 'guests') return x
  return good(x.price) ? flatToRows(p, x) : { ...x, mode: 'guests', tiers: firstTiers(maxGuestsOf(p.guests), !isAirbnbStay(p)), dates: {} }
}
/** rows next to each other that cost the same, also on every date with its own price: shown as one line. Rows without a price count too when withEmpty */
export const tierGroups = (x: Pricing, withEmpty = false): PriceTier[][] => {
  const days = Object.values(x.dates ?? {}), out: PriceTier[][] = []
  const same = (a: PriceTier, b: PriceTier) => a.price === b.price && (a.weekendPrice || 0) === (b.weekendPrice || 0) && days.every(d => d[a.guests] === d[b.guests])
  for (const t of [...(x.tiers ?? [])].filter(t => withEmpty || good(t.price)).sort((a, b) => a.guests - b.guests)) { const l = out[out.length - 1]; if (l && same(l[0], t)) l.push(t); else out.push([t]) }
  return out
}
/** true = some coming night has a price of its own */
export const hasSpecial = (x: { dates?: Record<string, unknown> } | null | undefined, today: string) => Object.keys(x?.dates ?? {}).some(d => d >= today)

/** a price was entered in Admin → Pricing (hotels: at least one room category has one) */
export const hasPricing = (p: PropertyItem) => (isHotelStay(p) ? (p.roomTypes ?? []).some(r => good(r.price)) : p.pricing?.mode === 'guests' ? tiersOf(p).length > 0 : good(p.pricing?.price) > 0)

/** The property with its new prices, and the two price texts of the website made from them. Without a price the texts stay as they are */
export function withPricing(p: PropertyItem, pricing: Pricing): PropertyItem {
  const q = { ...p, pricing }, low = Math.min(...(pricing.mode === 'guests' ? tiersOf({ pricing }) : [pricing]).flatMap(x => [good(x.price), good(x.weekendPrice)]).filter(Boolean))
  if (isHotelStay(p) || !hasPricing(q)) return q
  q.price = `Starting From ${rupees(low)}${pricing.mode === 'person' ? ' per person' : ''}`
  q.cardPrice = `${q.price} / night`
  return q
}

/** Admin → Pricing saves two parts separately: the default price, and the calendar (prices of single dates + blocked dates) */
export type PricePart = 'default' | 'calendar'
const sorted = <T,>(o?: Record<string, T>) => Object.entries(o ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))
/** the values of one part, to see whether it was changed */
export const partKey = (p: PropertyItem, part: PricePart) => {
  const x = editPricing(p), rooms = p.roomTypes ?? [] // one price and the same price in every row are no difference
  return JSON.stringify(part === 'calendar'
    ? [sorted(x.dates).map(([d, v]) => [d, sorted(v)]), [...p.bookedDates].sort(), rooms.map(r => [sorted(r.dates), [...(r.bookedDates ?? [])].sort(), sorted(r.oneDates), sorted(r.extraDates)])]
    : [x.mode, x.price, x.weekendPrice, x.included, x.minGuests, x.extraPerson, x.weekendDays, (x.tiers ?? []).map(t => [t.guests, t.price, t.weekendPrice]), rooms.map(r => [r.price, r.weekendPrice ?? 0, r.included ?? 0, r.extraPerson ?? 0, r.onePrice ?? 0, r.oneWeekend ?? 0, r.guests])])
}
/** true = this part differs from the saved property. The most guests of a farmhouse or Airbnb are entered with the default price */
export const partChanged = (old: PropertyItem, now: PropertyItem, part: PricePart) => (part === 'default' && !isHotelStay(now) && (old.guests ?? '') !== (now.guests ?? '')) || partKey(old, part) !== partKey(now.pricing?.mode === 'guests' ? now : { ...now, guests: old.guests }, part)
/** A bigger group never pays less than a smaller one (the same is fine). The rows that break this, each with the smaller group that pays more */
export interface LowRow { guests: number; price: number; than: number /* guests */; min: number }
export const lowRows = (rows: { guests: number; price: unknown }[]): LowRow[] => {
  let top = { guests: 0, price: 0 }
  return [...rows].sort((a, b) => a.guests - b.guests).flatMap(r => {
    const price = good(r.price)
    if (price && price < top.price) return [{ guests: r.guests, price, than: top.guests, min: top.price }]
    if (price) top = { guests: r.guests, price }
    return []
  })
}
export const lowText = (l: LowRow[]) => l.slice(0, 3).map(r => `${some(r.guests, 'guest')} (${rupees(r.price)}) cannot cost less than ${some(r.than, 'guest')} (${rupees(r.min)})`).join('; ') + (l.length > 3 ? ` and ${l.length - 3} more rows` : '')
/** the default price: weekday, and the weekend where that is what is wrong */
export const lowDefault = (x: Pricing) => {
  const t = x.mode === 'guests' ? x.tiers ?? [] : [], weekday = lowRows(t)
  return { weekday, weekend: lowRows(t.map(r => ({ guests: r.guests, price: good(r.price) && (r.weekendPrice || r.price) }))).filter(r => !weekday.some(w => w.guests === r.guests)) }
}
/** one night: its own prices together with the usual ones of the other rows */
export const lowOn = (x: Pricing, d: string): LowRow[] => {
  const own = x.dates?.[d]
  if (x.mode !== 'guests' || !own || !Object.keys(own).length) return []
  const weekend = x.weekendDays.includes(new Date(d + 'T00:00:00Z').getUTCDay())
  return lowRows((x.tiers ?? []).filter(t => t.price).map(t => ({ guests: t.guests, price: own[t.guests] || (weekend && t.weekendPrice) || t.price })))
}
/** why one part cannot be saved, '' = fine */
export function partProblem(p: PropertyItem, part: PricePart, old?: PropertyItem /* as saved: only nights that were changed are compared */): string {
  const x = pricingOf(p), hotel = isHotelStay(p)
  if (part === 'calendar') {
    const wrong = sorted(hotel ? undefined : x.dates).filter(([, v]) => Object.values(v).some(n => storedProblem(n, true))).map(([d]) => d)
    for (const r of hotel ? p.roomTypes ?? [] : []) for (const [d, n] of [r.dates, r.oneDates, r.extraDates].flatMap(o => sorted(o))) if (storedProblem(n, true) && !wrong.includes(d)) wrong.push(d)
    const was = old && editPricing(old).dates, low = hotel ? undefined : sorted(x.dates).map(([d, v]) => ({ d, l: JSON.stringify(sorted(v)) === JSON.stringify(sorted(was?.[d])) ? [] : lowOn(x, d) })).filter(n => n.l.length)
    if (!wrong.length && low?.length) return `on ${low[0].d.split('-').reverse().join('/')}, ${lowText(low[0].l)}${low.length > 1 ? `. The same on ${some(low.length - 1, 'more date')}` : ''}`
    return wrong.length ? `the price is not a whole number in rupees on ${wrong.slice(0, 6).map(d => d.split('-').reverse().join('/')).join(', ')}${wrong.length > 6 ? ` and ${wrong.length - 6} more dates` : ''}` : ''
  }
  const problem = pricingProblem({ ...p, pricing: p.pricing && { ...p.pricing, dates: {} }, roomTypes: p.roomTypes?.map(r => ({ ...r, dates: {} })) })
  if (problem || hotel) return problem
  return x.mode === 'guests' && !x.tiers?.length ? 'add at least one row with a price' : emptyRowsText(emptyRows(x)) || lowText(lowDefault(x).weekday) || (l => l && `on weekend nights, ${l}`)(lowText(lowDefault(x).weekend))
}
/** the key in the prices of a date: the charge per guest above the last row on that night, in place of extraPerson */
export const EXTRA = 'extra'
/** the saved property with one part taken from the edited one; everything else stays as saved */
export function withPart(saved: PropertyItem, now: PropertyItem, part: PricePart): PropertyItem {
  const def = part === 'default', q = { ...saved }, a = saved.roomTypes ?? [], b = now.roomTypes ?? []
  if (!partChanged(saved, now, def ? 'calendar' : 'default')) { if (now.pricing) q.pricing = now.pricing } // the other part has no changes
  else if (def) {
    if (now.pricing) {
      const has = new Set((now.pricing.tiers ?? []).map(t => String(t.guests))) // a removed row takes its prices of single dates along
      q.pricing = { ...now.pricing, dates: Object.fromEntries(Object.entries(editPricing(saved).dates ?? {}).map(([d, v]) => [d, Object.fromEntries(Object.entries(v).filter(([k]) => k === EXTRA || has.has(k)))] as const).filter(([, v]) => Object.keys(v).length)) }
    }
  } else if (saved.pricing || Object.keys(now.pricing?.dates ?? {}).length) q.pricing = { ...editPricing(saved), dates: now.pricing?.dates ?? {} }
  if (def && !isHotelStay(now)) q.guests = now.guests
  if (!def) q.bookedDates = now.bookedDates
  else if (hasPricing(now)) Object.assign(q, { price: now.price, cardPrice: now.cardPrice }, isHotelStay(now) && { guests: now.guests, bedrooms: now.bedrooms, bathrooms: now.bathrooms, showPool: now.showPool })
  if (b.length) q.roomTypes = a.length !== b.length || a.some((r, i) => r.name !== b[i].name) ? b // rooms were added, removed or renamed: they belong together
    : a.map((r, i) => (def ? { ...r, price: b[i].price, weekendPrice: b[i].weekendPrice, included: b[i].included, extraPerson: b[i].extraPerson, onePrice: b[i].onePrice, oneWeekend: b[i].oneWeekend, guests: b[i].guests } : { ...r, bookedDates: b[i].bookedDates, dates: b[i].dates, oneDates: b[i].oneDates, extraDates: b[i].extraDates }))
  return q
}

/** only the numbers of this section: to see whether they were changed */
export const pricingKey = (p?: PropertyItem) => JSON.stringify([p?.pricing ?? null, (p?.roomTypes ?? []).map(r => [r.weekendPrice ?? 0, r.included ?? 0, r.extraPerson ?? 0, r.onePrice ?? 0, r.oneWeekend ?? 0, r.dates ?? 0, r.oneDates ?? 0, r.extraDates ?? 0])])
const extraProblem = (included: unknown, extra: unknown, most: number | null) => {
  if (good(extra) && !good(included)) return 'enter how many guests are included in the price, so extra guests can be counted'
  return most && good(included) > most ? `the price includes ${good(included)} guests, but at most ${most} are allowed` : ''
}
/** '' or what is wrong with the prices of a property */
export function pricingProblem(p: PropertyItem): string {
  if (isHotelStay(p)) {
    for (const r of p.roomTypes ?? []) {
      const wrong = [r.price, r.weekendPrice, r.extraPerson, r.onePrice, r.oneWeekend, ...Object.values(r.dates ?? {})].map(v => storedProblem(v, true)).find(Boolean) || storedProblem(r.included) || extraProblem(r.included, r.extraPerson, null) || (!r.price && (r.weekendPrice || r.included || r.extraPerson || r.onePrice || r.oneWeekend) ? 'enter the weekday price too' : '') || occupancyProblem(r)
      if (wrong) return `${r.name.trim() || 'Room category'}: ${wrong.replace(/\.$/, '')}`
    }
    return ''
  }
  const x = pricingOf(p), person = x.mode === 'person'
  const special = Object.entries(x.dates ?? {}).find(([, v]) => Object.values(v).some(n => storedProblem(n, true)))
  if (special) return `price calendar, ${special[0].split('-').reverse().join('/')}: ${storedProblem(Object.values(special[1]).find(n => storedProblem(n, true)), true).replace(/\.$/, '')}`
  if (x.mode === 'guests') {
    // every wrong row is named, not only the first
    const wrong = (x.tiers ?? []).map(t => ({ n: t.guests, why: [t.price, t.weekendPrice].map(v => storedProblem(v, true)).find(Boolean)?.replace(/\.$/, '') || (t.weekendPrice && !t.price ? 'enter the weekday price too' : '') })).filter(t => t.why)
    if (wrong.length) return `${wrong.map(t => t.n).join(', ')} ${wrong.length === 1 && wrong[0].n === 1 ? 'guest' : 'guests'}: ${Array.from(new Set(wrong.map(t => t.why))).join('; ')}`
    return storedProblem(x.extraPerson, true).replace(/\.$/, '')
  }
  const wrong = [x.price, x.weekendPrice, person ? 0 : x.extraPerson].map(v => storedProblem(v, true)).find(Boolean) || storedProblem(person ? x.minGuests : x.included)
  if (wrong) return wrong.replace(/\.$/, '')
  if (!x.price && (x.weekendPrice || (person ? x.minGuests : x.included || x.extraPerson))) return 'enter the weekday price too'
  const most = maxGuestsOf(p.guests)
  if (person) return most && x.minGuests > most ? `the minimum is ${x.minGuests} guests, but at most ${most} are allowed` : ''
  return extraProblem(x.included, x.extraPerson, most)
}

/** lowest and highest price of a night, or null (no price yet, or priced per person) */
export function nightRange(p: PropertyItem): [number, number] | null {
  const x = pricingOf(p), all = (isHotelStay(p) ? (p.roomTypes ?? []).filter(r => good(r.price)).flatMap(r => [r.price, r.weekendPrice]) : x.mode === 'guests' ? tiersShown(p).flatMap(t => [t.price, t.weekendPrice]) : x.mode === 'person' || !good(x.price) ? [] : [x.price, x.weekendPrice]).map(good).filter(Boolean)
  return all.length ? [Math.min(...all), Math.max(...all)] : null
}
/** the prices of a farmhouse or Airbnb in one line of English, for llms.txt; '' = not set */
export function ratesText(p: PropertyItem): string {
  const x = pricingOf(p), person = x.mode === 'person', per = person ? 'per person per night' : 'per night', days = weekendNames(p)
  if (isHotelStay(p) || !hasPricing(p)) return ''
  if (x.mode === 'guests') return tiersShown(p).map((t, i, l) => `${tierRange(l, i)} ${t.guests === 1 ? 'guest' : 'guests'} ${rupees(t.price)}${good(t.weekendPrice) && t.weekendPrice !== t.price && days ? ` (${days}: ${rupees(t.weekendPrice)})` : ''}`).join(', ') + ' per night'
  return [`${rupees(x.price)} ${per}`, good(x.weekendPrice) && x.weekendPrice !== x.price && days ? `${rupees(x.weekendPrice)} ${per} on weekend nights (${days})` : '',
    person ? good(x.minGuests) > 1 && `charged for at least ${x.minGuests} guests` : good(x.included) && `price includes ${x.included} guests${good(x.extraPerson) ? `, every extra guest ${rupees(x.extraPerson)} per night` : ''}`].filter(Boolean).join('; ')
}

/** why there is no price for a stay, in words for the admin; '' = there is one */
export function quoteProblem(p: PropertyItem, s: { checkIn: string; checkOut: string; people: number; room?: string; rooms?: number }): string {
  if (!hasPricing(p)) return 'Enter a price first.'
  if (!isDate(s.checkIn) || !isDate(s.checkOut)) return 'Choose the check-in and check-out dates.'
  const nights = nightsBetween(s.checkIn, s.checkOut)
  if (nights < 1) return 'Check-out must be after check-in.'
  if (nights > MAX_NIGHTS) return `A stay can be at most ${MAX_NIGHTS} nights.`
  if (!(s.people > 0)) return 'Enter the number of guests.'
  if (!((s.rooms ?? 1) > 0)) return 'Enter the number of rooms.'
  if (quote(p, s)) return ''
  if (isHotelStay(p)) return `No price yet for ${s.room || 'this room category'}.`
  return `No price for ${some(s.people, 'guest')}: the last row is for ${tiersOf(p).pop()?.guests ?? 0}. Add a row or an extra guest charge.`
}

/** the charge for extra guests, one line for every amount (a date can have its own) */
function extraLines(lines: Quote['lines'], extra: number, checkIn: string, nights: number, charge: (day: string) => number) {
  const sums = new Map<number, number>() // charge → nights
  if (extra) for (let i = 0; i < nights; i++) { const each = charge(addDays(checkIn, i)); if (each) sums.set(each, (sums.get(each) ?? 0) + 1) }
  sums.forEach((n, each) => lines.push({ text: `${some(extra, 'extra guest')} × ${rupees(each)} × ${some(n, 'night')}`, amount: extra * each * n }))
}

/** Rooms with a price for 1 guest: the group is spread evenly over the rooms (5 guests in 2 rooms: 3 + 2), each room pays for its own guests */
function occupancyQuote(r: Partial<RoomType>, weekendDays: number[], checkIn: string, nights: number, people: number, rooms: number): Quote {
  const guests = Math.max(people, rooms) // a room is never charged for less than one guest
  const least = Math.floor(guests / rooms), more = guests % rooms, lines: Quote['lines'] = []
  for (const [each, count] of [[least + 1, more], [least, rooms - more]]) {
    if (!count) continue
    const split = roomNight(r, each, true) !== roomNight(r, each, false), sums = new Map<string, { what: string; price: number; n: number }>()
    for (let i = 0; i < nights; i++) {
      const day = addDays(checkIn, i), weekend = weekendDays.includes(new Date(day + 'T00:00:00Z').getUTCDay()), own = good(r.dates?.[day]), one = each === 1 ? good(r.oneDates?.[day]) : 0
      const what = own || one ? 'special-price ' : !split ? '' : weekend ? 'weekend ' : 'weekday ', price = roomNight(r, each, weekend, own, one), s = sums.get(what + price)
      if (s) s.n++; else sums.set(what + price, { what, price, n: 1 })
    }
    const who = `${rooms > 1 ? ` × ${some(count, 'room')}` : ''} (${some(each, 'guest')}${rooms > 1 ? ' each' : ''})`
    sums.forEach(s => lines.push({ text: `${some(s.n, `${s.what}night`)} × ${rupees(s.price)}${who}`, amount: s.n * s.price * count }))
    extraLines(lines, Math.max(0, each - Math.max(good(r.included), ROOM_BASE)) * count, checkIn, nights, day => good(r.extraDates?.[day]) || good(r.extraPerson))
  }
  return { total: lines.reduce((n, l) => n + l.amount, 0), nights, lines }
}

export type Quote = { total: number; nights: number; lines: { text: string; amount: number }[] }
/** Price of a stay; null when there is no price, or dates, people or the room are missing */
export function quote(p: PropertyItem | undefined, { checkIn, checkOut, people, room = '', rooms = 1 }: { checkIn: string; checkOut: string; people: number; room?: string; rooms?: number }): Quote | null {
  if (!p || !isDate(checkIn) || !isDate(checkOut) || !(people > 0) || !(rooms > 0)) return null
  const nights = nightsBetween(checkIn, checkOut)
  if (nights < 1 || nights > MAX_NIGHTS) return null
  const x = pricingOf(p), hotel = isHotelStay(p), r: Partial<RoomType> | undefined = hotel ? p.roomTypes?.find(t => t.name === room) : undefined
  if (hotel && !r) return null
  // mode 'guests': the first row that is big enough; a bigger group pays extraPerson above the last row, or gets no price here
  const tiers = tiersOf(p), byGuests = !hotel && x.mode === 'guests'
  const charge = (day: string) => (byGuests && good(x.dates?.[day]?.[EXTRA])) || good(r?.extraDates?.[day]) || good(r ? r.extraPerson : x.extraPerson) // per extra guest on that night
  const tier = byGuests ? tiers.find(t => t.guests >= people) ?? (Array.from({ length: nights }, (_, i) => addDays(checkIn, i)).every(charge) ? tiers[tiers.length - 1] : undefined) : undefined
  if (byGuests && !tier) return null
  const from = r ?? tier ?? x, weekday = good(from.price), weekend = good(from.weekendPrice) || weekday
  if (!weekday) return null
  if (r && (hasOccupancy(r) || Array.from({ length: nights }, (_, i) => addDays(checkIn, i)).some(d => good(r.oneDates?.[d])))) return occupancyQuote(r, x.weekendDays, checkIn, nights, people, rooms)
  let wd = 0, we = 0
  const special = new Map<number, number>() // nights with their own price: price → nights
  for (let i = 0; i < nights; i++) {
    const day = addDays(checkIn, i), own = good(r ? r.dates?.[day] : x.dates?.[day]?.[tier ? tier.guests : 0])
    if (own) special.set(own, (special.get(own) ?? 0) + 1)
    else if (x.weekendDays.includes(new Date(day + 'T00:00:00Z').getUTCDay())) we++; else wd++
  }
  const person = !hotel && x.mode === 'person', units = person ? Math.max(people, good(x.minGuests)) : hotel ? rooms : 1
  const per = person ? ` × ${some(units, 'guest')}` : hotel && rooms > 1 ? ` × ${rooms} rooms` : ''
  const lines: Quote['lines'] = []
  const add = (n: number, price: number, what: string) => { if (n) lines.push({ text: `${some(n, `${what}night`)} × ${rupees(price)}${per}`, amount: n * price * units }) }
  if (weekend === weekday) add(wd + we, weekday, '')
  else { add(wd, weekday, 'weekday '); add(we, weekend, 'weekend ') }
  special.forEach((n, price) => add(n, price, 'special-price '))
  const included = tier ? tier.guests : (from === x ? good(x.included) : good(r?.included) || (r?.extraDates ? ROOM_BASE : 0)) * (hotel ? rooms : 1), extra = person || !included ? 0 : Math.max(0, people - included)
  extraLines(lines, extra, checkIn, nights, charge)
  return { total: lines.reduce((n, l) => n + l.amount, 0), nights, lines }
}
