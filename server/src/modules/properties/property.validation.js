import { z, patchOf } from '../../utils/zod.js'
import { isValidDate } from '../../utils/dates.js'
import { upiField } from '../../utils/upi.js'
import { mediaUrl } from '../../utils/url.js'

const str = (max, d = '') => z.string().trim().max(max).default(d)
// empty, or an http(s) link
const platformUrl = z.string().trim().max(1000).refine(v => v === '' || /^https?:\/\//i.test(v), 'Link must start with https://').default('')
const date = z.string().refine(isValidDate, 'Dates must be YYYY-MM-DD')

const money = z.coerce.number().int('Enter whole rupees').min(0).max(10000000).default(0), guests = z.coerce.number().int().min(0).max(1000).default(0)

// Admin → Pricing: other prices on single nights
const nightPrice = z.number().int('Enter whole rupees').min(1).max(10000000), fewDates = o => Object.keys(o).length <= 1100, TOO_MANY = 'Too many dates with their own price'

export const strictRulesList = z.array(z.string().trim().max(500)).max(50).transform(a => a.filter(Boolean))

/** For the check-in message of the guest (Bookings → Guest details) */
export const stayInfoField = z.object({ address: str(300), speaker: str(100), note: str(1000), mapUrl: z.string().trim().max(1000).refine(v => v === '' || /^https:\/\/\S+$/i.test(v), 'The Google Maps link must start with https://').default('') }).strict()

// Full property as the admin panel edits it
export const propertyFields = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  location: str(200),
  price: str(100),
  bedrooms: z.coerce.number().int().min(0).max(100).default(0),
  bathrooms: z.coerce.number().int().min(0).max(100).default(0),
  beds: z.coerce.number().int().min(0).max(200).default(0), // 0 = not shown
  images: z.array(mediaUrl).max(200).default([]),
  imageAlts: z.record(z.string().max(1000), z.string().trim().max(200)).refine(o => Object.keys(o).length <= 200, 'Too many photo descriptions').default({}), // photo link → alt text
  description: str(10000),
  amenities: z.array(z.string().trim().max(300)).max(100).default([]),
  faqs: z.array(z.object({ question: str(500), answer: str(3000) })).max(50).default([]),
  cardTitle: str(200), cardLocation: str(200), cardPrice: str(100),
  coverImage: mediaUrl.default(''),
  propertyType: str(60, 'Farmhouse'),
  guests: str(60),
  showPool: z.boolean().default(false),
  poolLabel: str(60, 'Swimming Pool'),
  houseRules: z.array(z.string().trim().max(500)).max(50).default([]),
  // admin only (never sent to visitors, see utils/strictRules.js)
  strictRules: strictRulesList.optional(),
  wifiName: z.string().trim().max(100).optional(),
  caretakerName: z.string().trim().max(100).optional(),
  caretakerPhone: z.string().trim().max(60).optional(),
  wifiPassword: z.string().max(100).optional(),
  stayInfo: stayInfoField.partial().optional(),
  upiId: upiField.optional(), upiName: z.string().trim().max(60).optional(), upiQr: mediaUrl.optional(),
  paidExtras: z.array(z.object({ name: str(200), price: str(100), time: z.string().trim().max(60).optional().transform(v => v || undefined) })).max(50).transform(a => a.filter(x => x.name || x.price)).optional(),
  // hotel room categories (Standard / Deluxe / …): price per night, rooms of that kind, guests per room
  roomTypes: z.array(z.object({
    name: z.string().trim().min(1, 'Room category needs a name').max(60),
    price: z.coerce.number().int().min(0).max(10000000).default(0),
    count: z.coerce.number().int().min(0).max(1000).default(0),
    guests: z.coerce.number().int().min(0).max(50).default(0),
    features: str(300),
    images: z.array(mediaUrl).max(100).default([]),
    amenities: z.array(z.string().trim().max(300)).max(100).default([]),
    bookedDates: z.array(date).max(3000).default([]), // this room category's own blocked dates
    weekendPrice: money, included: guests, extraPerson: money, // 0 = not set
    onePrice: money, oneWeekend: money, // the room with 1 guest (price = 2 guests, more = extraPerson)
    dates: z.record(date, nightPrice).refine(fewDates, TOO_MANY).optional(), // another price on one night (2 guests)
    oneDates: z.record(date, nightPrice).refine(fewDates, TOO_MANY).optional(), extraDates: z.record(date, nightPrice).refine(fewDates, TOO_MANY).optional(), // the same for 1 guest, and per extra guest
  }).strict()).max(20).default([]),
  // Admin → Pricing (see lib/pricing.ts). null / not sent = not set
  pricing: z.object({
    mode: z.enum(['night', 'person', 'guests']).default('night'), price: money, weekendPrice: money, included: guests, extraPerson: money, minGuests: guests,
    // price of a night for up to so many guests (mode 'guests')
    tiers: z.array(z.object({ guests: z.number().int().min(1).max(1000), price: money, weekendPrice: money }).strict()).max(40).refine(l => new Set(l.map(t => t.guests)).size === l.length, 'The same number of guests is there twice').transform(l => [...l].sort((x, y) => x.guests - y.guests)).optional(),
    dates: z.record(date, z.record(z.string().regex(/^(\d{1,4}|extra)$/), nightPrice)).refine(fewDates, TOO_MANY).optional(), // { night: { '0' or guests of a tier: price, extra: charge per guest above the last tier } }
    weekendDays: z.array(z.number().int().min(0).max(6)).max(7).default([5, 6]).transform(a => [...new Set(a)].sort()),
  }).strict().nullable().optional(),
  mapQuery: str(300),
  code: z.string().trim().max(20).regex(/^[A-Za-z0-9-]*$/, 'Property code: letters, numbers and - only').transform(s => s.toUpperCase()).default(''),
  slug: z.string().trim().toLowerCase().max(80).regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, 'Web address: small letters, numbers and - only (e.g. aravali-farm-gurgaon)').default(''), // /farmhouse/<slug>
  mapUrl: z.string().trim().max(1000).refine(v => v === '' || /^https:\/\/\S+$/i.test(v), 'Map link must start with https://').default(''), // Google Maps link the admin pasted ("Open in Google Maps" goes here)
  airbnbUrl: platformUrl,
  mmtUrl: platformUrl,
  bookingUrl: platformUrl,
  listings: z.array(z.object({
    platform: z.string().trim().max(30).default('custom'), name: str(60),
    url: platformUrl, logo: mediaUrl.default(''), hidden: z.boolean().default(false),
  }).strict()).max(20).optional(),
  bookedDates: z.array(date).max(3000).default([]),
  hidden: z.boolean().default(false),
})

export const idParam = z.object({ id: z.string().trim().min(1).max(20) })
export const createBody = propertyFields.strict()
export const updateBody = patchOf(propertyFields).strict()
export const availabilityBody = z.object({
  block: z.array(date).max(1000).default([]),
  unblock: z.array(date).max(1000).default([]),
}).strict().refine(b => b.block.length || b.unblock.length, 'Send dates to block or unblock')
  .refine(b => !b.block.some(d => b.unblock.includes(d)), 'The same date cannot be blocked and unblocked at once')
export const orderBody = z.object({ ids: z.array(z.string().min(1).max(20)).min(1).max(1000).refine(a => new Set(a).size === a.length, 'Order must list every property exactly once') }).strict()
