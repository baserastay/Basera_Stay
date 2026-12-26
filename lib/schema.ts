// schema.org data (JSON-LD) built only from what the admin entered, so nothing claimed in it can be untrue.
import type { PropertyItem, Faq } from './types'
import { propertyPath, isHotelStay, isAirbnbStay } from './urls'
import { SITE_URL, SITE_NAME } from './site'
import { maxGuestsOf } from './guestOptions'

const absUrl = (src: string) => (src.startsWith('/') ? `${SITE_URL}/_next/image?url=${encodeURIComponent(src)}&w=1200&q=75` : src)
const clean = (s?: string) => (s || '').replace(/\s+/g, ' ').trim()

export function faqSchema(faqs: Faq[] | undefined) {
  const list = (faqs ?? []).filter(f => clean(f.question) && clean(f.answer))
  if (!list.length) return null
  return {
    '@type': 'FAQPage',
    mainEntity: list.map(f => ({ '@type': 'Question', name: clean(f.question), acceptedAnswer: { '@type': 'Answer', text: clean(f.answer) } })),
  }
}

export function breadcrumbSchema(items: [string, string][]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + path })),
  }
}

/** One property page: the place itself, its FAQs and where it sits in the site */
export function propertySchema(p: PropertyItem, all: PropertyItem[]) {
  const path = propertyPath(p, all)
  const url = `${SITE_URL}${path}`
  // photos the admin described go out as ImageObjects with that description as caption; others as plain links
  const photos = [p.coverImage, ...(p.images ?? [])].filter((x, i, a): x is string => !!x && a.indexOf(x) === i).slice(0, 8)
    .map(src => { const caption = p.imageAlts?.[src]?.trim(); return caption ? { '@type': 'ImageObject', url: absUrl(src), caption } : absUrl(src) })
  const guests = maxGuestsOf(p.guests)
  const hotel = isHotelStay(p), airbnb = !hotel && isAirbnbStay(p)
  // breadcrumb parent: the landing page for this kind of stay
  const parent: [string, string] = hotel ? ['Hotels in Gurgaon', '/hotels-in-gurgaon'] : airbnb ? ['Airbnb in Gurgaon', '/airbnb-in-gurgaon'] : ['Farmhouses in Gurgaon', '/farmhouses-in-gurgaon']
  const rooms = (p.roomTypes ?? []).filter(r => clean(r.name))
  const place: Record<string, unknown> = {
    '@type': hotel ? 'Hotel' : 'LodgingBusiness',
    additionalType: hotel ? undefined : airbnb ? 'https://schema.org/Apartment' : 'https://schema.org/House',
    '@id': `${url}#place`,
    name: clean(p.title || p.cardTitle),
    url,
    description: clean(p.description).slice(0, 500) || undefined,
    image: photos.length ? photos : undefined,
    brand: { '@id': `${SITE_URL}/#organization` },
    parentOrganization: { '@id': `${SITE_URL}/#organization` },
    address: clean(p.location) ? { '@type': 'PostalAddress', addressLocality: clean(p.location), addressCountry: 'IN' } : undefined,
    hasMap: p.mapUrl || undefined,
    priceRange: (() => { const pr = (p.roomTypes ?? []).map(r => r.price).filter(n => n > 0); return pr.length ? `₹${Math.min(...pr).toLocaleString('en-IN')} – ₹${Math.max(...pr).toLocaleString('en-IN')}` : undefined })() || clean(p.price || p.cardPrice) || undefined,
    numberOfRooms: p.bedrooms || undefined,
    maximumAttendeeCapacity: guests || undefined,
    amenityFeature: (p.amenities ?? []).filter(a => clean(a)).map(a => ({ '@type': 'LocationFeatureSpecification', name: clean(a), value: true })),
    // hotel room categories, each with its nightly price
    containsPlace: rooms.length ? rooms.map(r => ({
      '@type': 'HotelRoom', name: clean(r.name), description: clean(r.features) || undefined,
      occupancy: r.guests > 0 ? { '@type': 'QuantitativeValue', maxValue: r.guests } : undefined,
      offers: r.price > 0 ? { '@type': 'Offer', price: r.price, priceCurrency: 'INR', url, unitText: 'night' } : undefined,
    })) : undefined,
    sameAs: (p.listings ?? []).filter(l => !l.hidden && /^https?:\/\//.test(l.url)).map(l => l.url),
  }
  if (p.showPool) (place.amenityFeature as unknown[]).push({ '@type': 'LocationFeatureSpecification', name: p.poolLabel || 'Swimming Pool', value: true })
  for (const k of Object.keys(place)) if (place[k] === undefined || (Array.isArray(place[k]) && !(place[k] as unknown[]).length)) delete place[k]
  const graph: unknown[] = [place, breadcrumbSchema([['Home', ''], parent, [String(place.name), path]])]
  const faq = faqSchema(p.faqs)
  if (faq) graph.push({ ...faq, '@id': `${url}#faq` })
  return { '@context': 'https://schema.org', '@graph': graph }
}

export const ldJson = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') })
export { SITE_NAME }
