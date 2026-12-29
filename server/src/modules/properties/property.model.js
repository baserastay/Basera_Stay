// Property record (PostgreSQL table "properties"). Lists (photos, amenities, FAQs, booked dates…) are JSONB columns.
// A loaded property is a plain object with the columns + toJSON() (the shape the website expects: id = public id).

// Every column with its default (used when a full save or a create leaves a field out)
export const PROPERTY_DEFAULTS = {
  title: '', location: '', price: '', bedrooms: 0, bathrooms: 0, beds: 0, images: [], imageAlts: {}, description: '', amenities: [], faqs: [],
  cardTitle: '', cardLocation: '', cardPrice: '', coverImage: '',
  propertyType: 'Farmhouse', guests: '', showPool: false, poolLabel: 'Swimming Pool', houseRules: [], strictRules: [], wifiName: '', wifiPassword: '', paidExtras: [], caretakerName: '', caretakerPhone: '', upiId: '', upiName: '', upiQr: '', stayInfo: {}, roomTypes: [], pricing: null, mapQuery: '', mapUrl: '', code: '', slug: '',
  airbnbUrl: '', mmtUrl: '', bookingUrl: '', listings: null,
  bookedDates: [], hidden: false, order: 0, deletedAt: null,
}
export const PROPERTY_COLUMNS = Object.keys(PROPERTY_DEFAULTS)
export const JSON_COLUMNS = new Set(['images', 'imageAlts', 'amenities', 'faqs', 'houseRules', 'strictRules', 'paidExtras', 'roomTypes', 'pricing', 'listings', 'bookedDates', 'stayInfo'])
const TRIMMED = ['title', 'location', 'price']

// Only known columns; FAQ / listing entries keep only their own fields (like the old schema did)
export function cleanProperty(data) {
  const out = {}
  for (const k of PROPERTY_COLUMNS) if (data[k] !== undefined) out[k] = data[k]
  for (const k of TRIMMED) if (typeof out[k] === 'string') out[k] = out[k].trim()
  // photo descriptions: only for photos the property still has, trimmed, empty ones dropped
  if (out.imageAlts && typeof out.imageAlts === 'object') {
    const keep = Array.isArray(out.images) ? new Set([...out.images, out.coverImage].filter(Boolean)) : null // the cover may be its own photo
    out.imageAlts = Object.fromEntries(Object.entries(out.imageAlts)
      .filter(([src, alt]) => typeof alt === 'string' && alt.trim() && (!keep || keep.has(src)))
      .map(([src, alt]) => [src, alt.trim()]))
  }
  if (Array.isArray(out.faqs)) out.faqs = out.faqs.map(f => ({ question: f?.question, answer: f?.answer }))
  if (Array.isArray(out.roomTypes)) out.roomTypes = out.roomTypes.map(r => ({ name: r?.name ?? '', price: Number(r?.price) || 0, count: Number(r?.count) || 0, guests: Number(r?.guests) || 0, features: r?.features ?? '', images: Array.isArray(r?.images) ? r.images : [], amenities: Array.isArray(r?.amenities) ? r.amenities : [], bookedDates: Array.isArray(r?.bookedDates) ? [...new Set(r.bookedDates)].sort() : [], ...Object.fromEntries(['weekendPrice', 'included', 'extraPerson', 'onePrice', 'oneWeekend'].filter(k => Number(r?.[k]) > 0).map(k => [k, Number(r[k])])), ...Object.fromEntries(['dates', 'oneDates', 'extraDates'].filter(k => r?.[k] && typeof r[k] === 'object' && Object.keys(r[k]).length).map(k => [k, r[k]])) }))
  if (Array.isArray(out.listings)) out.listings = out.listings.map(l => ({ platform: l?.platform ?? 'custom', name: l?.name ?? '', url: l?.url ?? '', logo: l?.logo ?? '', hidden: !!l?.hidden }))
  return out
}

export function toProperty(row) {
  if (!row) return null
  const p = { ...row }
  Object.defineProperty(p, 'toJSON', {
    enumerable: false,
    value() {
      const { publicId, order, deletedAt, listings, pricing, ...rest } = this
      return {
        ...rest,
        ...(listings ? { listings } : {}),
        ...(pricing ? { pricing } : {}),
        ...(deletedAt ? { deletedAt } : {}),
        strictRules: this.strictRules ?? [], // admin only: removed from public answers
        bookedDates: [...new Set(this.bookedDates ?? [])].sort(),
        id: publicId,
      }
    },
  })
  return p
}
