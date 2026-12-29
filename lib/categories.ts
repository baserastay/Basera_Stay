// The three kinds of stay Basera offers, each with its own indexable landing page.
// One list, so pages, metadata, sitemap, llms.txt, schema breadcrumbs and redirects always agree.
import { nightRange } from './pricing'
import type { PropertyItem, SiteContent, Faq } from './types'
import { stayKind, HOTEL_TAG } from './propertyTypes'
import { textOf } from './texts/groups'
import { maxGuestsOf } from './guestOptions'
import { DEFAULT_EMAIL } from './site'

export type Category = {
  key: 'farm' | 'airbnb' | 'hotel'
  /** landing page address */
  path: string
  /** stayKind value of its properties */
  kind: string
  /** words used in generated answers */
  one: string
  many: string
  /** text keys (lib/texts/seo.ts) */
  title: string; description: string; keywords: string; h1?: string; intro: string
}

export const CATEGORIES: Category[] = [
  { key: 'farm', path: '/farmhouses-in-gurgaon', kind: 'farm', one: 'farmhouse', many: 'farmhouses',
    title: 'seo.galleryTitle', description: 'seo.galleryDescription', keywords: 'seo.galleryKeywords', intro: 'seo.farmIntro' },
  { key: 'hotel', path: '/hotels-in-gurgaon', kind: HOTEL_TAG, one: 'hotel', many: 'hotels',
    title: 'seo.hotelsTitle', description: 'seo.hotelsDescription', keywords: 'seo.hotelsKeywords', h1: 'seo.hotelsH1', intro: 'seo.hotelsIntro' },
  { key: 'airbnb', path: '/airbnb-in-gurgaon', kind: 'hotel', one: 'Airbnb apartment', many: 'Airbnb apartments',
    title: 'seo.airbnbTitle', description: 'seo.airbnbDescription', keywords: 'seo.airbnbKeywords', h1: 'seo.airbnbH1', intro: 'seo.airbnbIntro' },
]
export const categoryByKey = (k: Category['key']) => CATEGORIES.find(c => c.key === k)!

/** visible properties of one category */
export const propertiesOf = (c: Category, content: SiteContent | null) =>
  (content?.properties ?? []).filter(p => !p.hidden && stayKind(p, content?.stayTypes ?? null) === c.kind)

/** the category a property belongs to (its breadcrumb parent) */
export const categoryOf = (p: PropertyItem, content: Pick<SiteContent, 'stayTypes'> | null) =>
  CATEGORIES.find(c => c.kind === stayKind(p, content?.stayTypes ?? null)) ?? CATEGORIES[0]

const clean = (s?: string) => (s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
/** lowest nightly price the admin entered: room prices, else the first ₹ number in the price text */
export function fromPrice(p: PropertyItem): number | null {
  const rooms = (p.roomTypes ?? []).map(r => r.price).filter(n => n > 0)
  if (rooms.length) return Math.min(...rooms)
  if (p.pricing?.mode === 'person' && p.pricing.price) return p.pricing.minGuests ? p.pricing.price * p.pricing.minGuests : null // a price per guest is not the price of a night
  const m = clean(p.price || p.cardPrice).replace(/,/g, '').match(/\d{3,}/)
  return m ? Number(m[0]) : null
}
const an = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`
const list = (xs: string[], and = 'and') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`)

/**
 * Questions people ask Google / ChatGPT about this kind of stay, answered only from the admin's own data
 * (prices, places, guest limits, contact) — so every answer stays true when the data changes.
 */
export function categoryFaqs(c: Category, content: SiteContent | null): Faq[] {
  const props = propertiesOf(c, content)
  if (!props.length) return []
  const names = props.map(p => clean(p.cardTitle || p.title).replace(/\s*[–—-]\s*a unit of .*$/i, ''))
  const out: Faq[] = []
  const prices = props.map(fromPrice).filter((n): n is number => !!n)
  if (prices.length) {
    // dearest: the top room price where rooms are priced, else each property's own "from" price
    const tops = props.map(p => { const r = (p.roomTypes ?? []).flatMap(x => [x.price, x.weekendPrice ?? 0]).filter(n => n > 0), w = nightRange(p)?.[1] ?? 0; return r.length ? Math.max(...r) : Math.max(fromPrice(p) ?? 0, w) || null }).filter((n): n is number => !!n)
    const lo = Math.min(...prices), hi = Math.max(...tops)
    out.push({ question: `How much does ${an(c.one)} in Gurgaon cost at Basera Stay's?`,
      answer: lo === hi ? `Basera Stay's ${c.many} start from ${rupees(lo)} per night.` : `Basera Stay's ${c.many} start from ${rupees(lo)} per night; prices go up to ${rupees(hi)} depending on the property${c.key === 'hotel' ? ' and room type' : ''}. Confirm the price for your dates on call or WhatsApp.` })
  }
  const places = Array.from(new Set(props.map(p => clean(p.cardLocation || p.location)).filter(Boolean)))
  if (places.length) out.push({ question: `Where are Basera Stay's ${c.many} located?`,
    answer: `${props.length === 1 ? `${names[0]} is` : `Basera has ${props.length} ${c.many}:`} ${props.length === 1 ? `in ${places[0]}` : props.map((p, i) => `${names[i]} (${clean(p.cardLocation || p.location)})`).join(', ')}.`.replace(/\s+/g, ' ').trim() })
  const caps = props.map(p => maxGuestsOf(p.guests)).filter((n): n is number => !!n)
  if (caps.length) out.push({ question: `How many guests can stay in a Basera ${c.one}?`,
    answer: props.filter(p => clean(p.guests)).map(p => `${clean(p.cardTitle || p.title).replace(/\s*[–—-]\s*a unit of .*$/i, '')}: ${clean(p.guests)}`).join('; ') + '.' })
  const pool = props.filter(p => p.showPool)
  if (pool.length && c.key === 'farm') out.push({ question: 'Do Basera farmhouses in Gurgaon have a private swimming pool?',
    answer: pool.length === props.length ? `Yes — every Basera farmhouse has a private swimming pool used only by your group.` : `Yes — ${list(pool.map(p => clean(p.cardTitle || p.title)))} ${pool.length === 1 ? 'has' : 'have'} a private swimming pool.` })
  const rooms = props.flatMap(p => (p.roomTypes ?? []).filter(r => clean(r.name) && r.price > 0).map(r => `${clean(r.name)} (${rupees(r.price)})`))
  if (rooms.length) out.push({ question: `What room types do Basera ${c.many} offer?`, answer: `Room types: ${list(rooms)} — prices per night.` })
  out.push(...searchFaqs(c, content, props))
  const phone = content?.contact?.phones?.find(p => p?.number || p?.whatsapp)
  const how = [phone?.number ? `call ${clean(phone.number)}` : '', phone?.whatsapp ? `WhatsApp ${phone.whatsapp.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '+91 ')}` : '', `email ${clean(content?.contact?.email) || DEFAULT_EMAIL}`, 'use the enquiry form on baserastay.in/contact'].filter(Boolean)
  out.push({ question: `How do I book a Basera ${c.one} in Gurgaon?`,
    answer: `Choose your dates on the ${c.one} page to see if it is open, then ${list(how, 'or')}. You book directly with the Basera team — no booking agent in between.` })
  return out
}

// emoji and symbols off amenity names ("📶 High-Speed Wi-Fi" → "High-Speed Wi-Fi"); built at run time, the compile target is ES5
const EMOJI = new RegExp('[\\p{Extended_Pictographic}\\uFE0F\\u200D]', 'gu')
const plain = (s?: string) => clean((s || '').replace(EMOJI, '')).replace(/^[-–•·:]\s*/, '')
const nameOf = (p: PropertyItem) => clean(p.cardTitle || p.title).replace(/\s*[–—-]\s*a unit of .*$/i, '')
const placeOf = (p: PropertyItem) => clean(p.cardLocation || p.location)
const textAll = (p: PropertyItem) => [p.title, p.cardTitle, p.description, ...(p.amenities ?? []), ...(p.roomTypes ?? []).map(r => `${r.name} ${r.features ?? ''}`)].join(' ')
const line = (p: PropertyItem) => { const pr = fromPrice(p); return `${nameOf(p)}${placeOf(p) ? ` (${placeOf(p)}` : ''}${pr ? `${placeOf(p) ? ', ' : ' ('}from ${rupees(pr)}/night)` : placeOf(p) ? ')' : ''}` }

/**
 * The question searches from the keyword plan (best / budget / Manesar / IMT Manesar / facilities; for Airbnb also
 * kitchen, studio, 1–2 BHK, "also on Airbnb?", hotel vs homestay). Each question is asked only when the admin's
 * data answers it: no Manesar property → no Manesar question. Couple-friendly, family, one-night and corporate answers
 * are fixed text the owner confirmed true.
 */
function searchFaqs(c: Category, content: SiteContent | null, props: PropertyItem[]): Faq[] {
  if (c.key === 'farm') return []
  const out: Faq[] = []
  const many = c.key === 'hotel' ? 'hotels' : 'Airbnb stays and homestays'
  const by = (re: RegExp, f: (p: PropertyItem) => string = placeOf) => props.filter(p => re.test(f(p)))
  out.push({ question: c.key === 'hotel' ? 'Which are the best hotels in Gurgaon and Manesar by Basera Stay\'s?' : 'Which are the best Airbnb stays and homestays in Gurgaon by Basera Stay\'s?',
    answer: `Basera Stay's ${many}: ${props.map(line).join('; ')}. Each one is run by the Basera team and booked directly, with no agent.` })
  const ggn = by(/gurgaon|gurugram/i), mnsr = by(/manesar/i), imt = by(/\bimt\b/i)
  if (mnsr.length) out.push({ question: `Where can I book ${c.key === 'hotel' ? 'a hotel' : 'an Airbnb or homestay'} in Manesar?`, answer: `Basera Stay's ${many} in Manesar: ${mnsr.map(line).join('; ')}. Book on baserastay.in, on call or on WhatsApp.` })
  if (ggn.length && c.key === 'airbnb') out.push({ question: 'Where can I find Airbnb stays in Gurgaon?', answer: `Basera Stay's Airbnb stays in Gurgaon: ${ggn.map(line).join('; ')}.` })
  if (imt.length) out.push({ question: `Are there ${c.key === 'hotel' ? 'affordable hotels' : 'private stays'} near IMT Manesar?`, answer: `Yes — ${imt.map(line).join('; ')}.` })
  const priced = props.filter(p => fromPrice(p)).sort((a, b) => fromPrice(a)! - fromPrice(b)!)
  if (priced.length > 1) out.push({ question: c.key === 'hotel' ? 'Which are the best budget hotels in Gurgaon?' : 'What is the price of a private stay in Gurgaon?',
    answer: `The lowest-priced is ${line(priced[0])}. Prices by stay: ${priced.map(p => `${nameOf(p)} from ${rupees(fromPrice(p)!)}`).join(', ')} per night.` })
  // facilities: amenities named in at least one stay, most common first
  const count = new Map<string, number>()
  for (const p of props) for (const a of Array.from(new Set([...(p.amenities ?? []), ...(p.roomTypes ?? []).flatMap(r => r.amenities ?? [])].map(plain).filter(a => a && a.length <= 40)))) count.set(a, (count.get(a) ?? 0) + 1)
  const facilities = Array.from(count.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([a]) => a)
  if (facilities.length) out.push({ question: `What facilities are available in Basera Stay's ${c.key === 'hotel' ? 'hotels' : 'Airbnb stays'}?`,
    answer: `Facilities listed for Basera ${many} include ${list(facilities)}. Each stay's page lists exactly what it has.` })
  // confirmed by the owner (2026-12-20): couples, families, one-night stays and company guests are all welcome
  const kind = c.key === 'hotel' ? 'hotels' : 'Airbnb stays and homestays', place = 'Gurgaon and Manesar'
  out.push(
    { question: `Are Basera Stay's ${kind} couple friendly?`,
      answer: `Yes — Basera Stay's ${kind} in ${place} are couple friendly. Unmarried couples are welcome; each guest needs a valid government photo ID at check-in.` },
    { question: `Are Basera Stay's ${kind} suitable for families?`,
      answer: `Yes — families are welcome at every Basera ${c.key === 'hotel' ? 'hotel' : 'Airbnb stay'} in ${place}. Check each stay's guest limit on its page, or ask on call or WhatsApp for the right room or apartment for your family.` },
    { question: `Can I book ${c.key === 'hotel' ? 'a hotel' : 'a homestay or Airbnb stay'} for one night in Gurgaon?`,
      answer: `Yes — you can book a Basera ${c.key === 'hotel' ? 'hotel room' : 'Airbnb stay'} for just one night. Pick your check-in and check-out dates on the stay's page to see if it is open, then book on call or WhatsApp.` },
    { question: c.key === 'hotel' ? 'Do Basera hotels offer corporate stays for business travellers and company guests?' : 'Can companies book Basera apartments for corporate or employee stays?',
      answer: `Yes — Basera Stay's ${kind} in ${place} host business travellers and company guests, for one night or longer stays. Companies can book for their employees and guests directly with the Basera team on call, WhatsApp or email.` },
  )
  if (c.key === 'airbnb') {
    // kitchen: across every visible stay, since people ask "which Basera properties have a kitchen?"
    const all = (content?.properties ?? []).filter(p => !p.hidden)
    const kitchen = all.filter(p => /kitchen|kitchenette/i.test(textAll(p)))
    if (kitchen.length) out.push({ question: 'Which Basera Stay\'s properties have a kitchen? (private rooms or apartments with kitchen in Gurgaon)', answer: `${list(kitchen.map(line))} ${kitchen.length === 1 ? 'has' : 'have'} a kitchen you can use.` })
    const studio = props.filter(p => /studio/i.test(textAll(p)))
    if (studio.length) out.push({ question: 'Are studio apartments available for short stays?', answer: `Yes — ${list(studio.map(line))}.` })
    const bhk = props.map(p => [p, textAll(p).match(/\b([1-5])\s*BHK\b/i)?.[1]] as const).filter(([, n]) => n)
    if (bhk.length) out.push({ question: 'Are fully furnished 1 BHK and 2 BHK apartments available?', answer: bhk.map(([p, n]) => `${n} BHK: ${line(p)}`).join('; ') + '.' })
    const onAirbnb = all.filter(p => (p.listings ?? []).some(l => !l.hidden && /airbnb/i.test(`${l.platform} ${l.name} ${l.url}`)))
    out.push({ question: 'Are Basera Stay\'s properties also listed on Airbnb?', answer: onAirbnb.length
      ? `Yes — ${list(onAirbnb.map(nameOf))} ${onAirbnb.length === 1 ? 'is' : 'are'} also listed on Airbnb; the link is on ${onAirbnb.length === 1 ? 'its' : 'each'} page. You can also book directly with Basera.`
      : 'You book Basera Stay\'s Airbnb-style apartments directly with the Basera team — on baserastay.in, on call or on WhatsApp.' })
    if (propertiesOf(categoryByKey('hotel'), content).length) out.push({ question: 'What is the difference between a hotel and a homestay (Airbnb)?',
      answer: 'A hotel rents you a room in a building with other guests and hotel staff. A homestay or Airbnb gives you a whole furnished home or apartment to yourself, usually with a kitchen and living space. Basera Stay\'s has both: hotels at baserastay.in/hotels-in-gurgaon and Airbnb stays at baserastay.in/airbnb-in-gurgaon.' })
  }
  return out
}

export const categoryText = (c: Category, content: SiteContent | null, which: 'title' | 'description' | 'keywords' | 'intro' | 'h1') =>
  which === 'h1' ? (c.h1 ? textOf(content, c.h1) : '') : textOf(content, c[which])
