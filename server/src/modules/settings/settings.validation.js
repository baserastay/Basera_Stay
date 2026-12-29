import { z, patchOf } from '../../utils/zod.js'
import { mediaUrl, requiredMediaUrl, linkUrl } from '../../utils/url.js'

const s = (max, d = '') => z.string().trim().max(max).default(d)

export const heroSchema = z.object({
  title: s(200), buttonText: s(60, 'Explore Farmhouse'), buttonLink: linkUrl('/farmhouses-in-gurgaon'),
  slides: z.array(z.object({ image: requiredMediaUrl, alt: s(300) })).max(50).default([]),
  // small texts around the site (empty = the website's built-in default)
  scrollText: s(80), galleryTitle: s(120), tagline: s(120), taglineNote: s(120),
})
export const trustedBySchema = z.object({
  title: s(200),
  hidden: z.boolean().default(false), // switched off in the admin: the website does not show the section
  // one item is a video (videoUrl) or a photo (image)
  reels: z.array(z.object({ id: z.coerce.number(), title: s(200), subtitle: s(200), videoUrl: mediaUrl.default(''), image: requiredMediaUrl.optional() })
    .refine(r => r.videoUrl || r.image, 'Add a video or a photo')).max(50).default([]),
})
export const reviewsSchema = z.object({
  title: s(200, 'What Our Guests Say'),
  hidden: z.boolean().default(false),
  items: z.array(z.object({
    id: z.coerce.number(), source: s(60), reviewer: s(100), reviewText: s(3000), image: mediaUrl.default(''),
    rating: z.coerce.number().int().min(1).max(5).catch(5), photos: z.array(mediaUrl).max(30).default([]),
    // photo link → alt text; only for this review's own photos, empty ones dropped
    photoAlts: z.record(z.string().max(1000), z.string().trim().max(200)).default({}),
  }).transform(r => ({ ...r, photoAlts: Object.fromEntries(Object.entries(r.photoAlts).filter(([src, alt]) => alt && r.photos.includes(src))) }))).max(100).default([]),
})
// Admin → Website Texts: { "contact.heroTitle": "Get in touch", … }. Empty text = website uses its built-in default.
export const textsSchema = z.record(z.string().max(100).regex(/^[\w.-]+$/, 'Invalid text key'), z.string().max(5000))
  .refine(o => Object.keys(o).length <= 3000, 'Too many website texts')
export const contactSchema = z.object({
  formTitle: s(200, 'Send Us a Message'), formSubtitle: s(300), buttonText: s(60, 'Send Us a Message'),
  successTitle: s(200, 'Message Sent Successfully!'), successMessage: s(1000),
  phones: z.array(z.object({ number: z.string().trim().max(30).regex(/^[\d\s+().-]*$/, 'Phone number: digits only, e.g. +91 92112 55393').default(''), whatsapp: z.string().trim().regex(/^\d{0,15}$/, 'WhatsApp number must be digits only').default('') })).max(10).default([]),
  // footer / contact details (empty = the website uses its built-in default)
  email: z.string().trim().max(120).regex(/^(\S+@\S+\.\S+)?$/, 'Enter a valid email address').default(''),
  instagram: z.string().trim().max(300).regex(/^(https:\/\/\S+)?$/, 'Instagram link must start with https://').default(''),
  footerBrand: s(80), copyright: s(200),
  // contact page: About Our Properties + cancellation policy (empty = built-in default text)
  aboutTitle: s(120), aboutText: s(3000), propertiesHeading: s(200), propertiesList: s(3000), unitSuffix: s(80),
  cancelTitle: s(120), cancelText: s(1000), cancelHeading: s(120), notesTitle: s(120), notesText: s(2000),
  codePrefix: z.string().trim().max(10).regex(/^[A-Za-z0-9-]*$/, 'Code prefix: letters, numbers or - only').transform(v => v.toUpperCase()).default(''), codeLabel: s(60),
})

const hex = d => z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must look like #1f6b3a').catch(d).default(d)
const stayKindFields = d => z.object({
  label: s(40, d.label), one: s(40, d.one), icon: s(16, d.icon), points: s(300, d.points),
  color: hex(d.color), soft: hex(d.soft), showTag: z.boolean().default(true),
  hidden: z.boolean().default(false), hid: z.array(z.string().max(40)).max(2000).default([]), // tag switched off, and the properties that were hidden with it
})
const stayKind = d => stayKindFields(d).prefault({})
export const STAY_DEFAULTS = {
  farm: { label: 'Farmhouses', one: 'Farmhouse', icon: '🏡', points: 'Whole villa just for you · Private pool & lawn · Groups, parties, weekends', color: '#1f6b3a', soft: '#e8f3ec' },
  hotel: { label: 'Airbnb', one: 'Airbnb', icon: '🏢', points: 'Whole private apartment · Kitchen & Wi-Fi · Couples, families, work trips', color: '#c02f4e', soft: '#fdecef' },
}
// Tags the admin added besides Farmhouse / Airbnb; a property joins one with propertyType = its id ("tag:villa")
const TAG_DEFAULTS = { label: 'Villas', one: 'Villa', icon: '🏠', points: '', color: '#6d3fa6', soft: '#f2ecfa' }
const extraTag = stayKindFields(TAG_DEFAULTS).extend({ id: z.string().trim().regex(/^tag:[a-z0-9-]{1,40}$/, 'Invalid tag id') })
const uniqueIds = a => new Set(a.map(e => e.id)).size === a.length
const extraTags = z.array(extraTag).max(22) // Villa and Hotel (always there) + 20 of the admin's own
  .refine(uniqueIds, 'Two tags have the same id')
// Deleted tags (Admin → Recovery): restorable together with the properties that were in them
const trashedTags = z.array(extraTag.extend({ deletedAt: z.string().max(40).optional() })).max(50)
  .refine(uniqueIds, 'Two deleted tags have the same id')
export const stayTypesSchema = z.object({
  farm: stayKind(STAY_DEFAULTS.farm), hotel: stayKind(STAY_DEFAULTS.hotel),
  splitSections: z.boolean().default(true),
  extra: extraTags.default([]),
  trash: trashedTags.default([]),
})

// PATCH: deep-partial. A field that is not sent is left alone (.partial() adds no defaults); a sent array replaces the stored one.
export const updateSettingsBody = z.object({
  hero: patchOf(heroSchema).optional(), trustedBy: patchOf(trustedBySchema).optional(), reviews: patchOf(reviewsSchema).optional(), contact: patchOf(contactSchema).optional(),
  stayTypes: z.object({
    farm: patchOf(stayKindFields(STAY_DEFAULTS.farm)).optional(), hotel: patchOf(stayKindFields(STAY_DEFAULTS.hotel)).optional(),
    splitSections: z.boolean().optional(),
    extra: extraTags.optional(),
    trash: trashedTags.optional(),
  }).optional(),
  texts: textsSchema.optional(),
}).strict()
