import { z } from 'zod'
import { mediaUrl, requiredMediaUrl, linkUrl } from '../../utils/url.js'

const s = (max, d = '') => z.string().trim().max(max).default(d)

export const heroSchema = z.object({
  title: s(200), buttonText: s(60, 'Explore Farmhouse'), buttonLink: linkUrl('/Gallery'),
  slides: z.array(z.object({ image: requiredMediaUrl, alt: s(300) })).max(50).default([]),
  // small texts around the site (empty = the website's built-in default)
  scrollText: s(80), galleryTitle: s(120), tagline: s(120), taglineNote: s(120),
})
export const trustedBySchema = z.object({
  title: s(200),
  reels: z.array(z.object({ id: z.coerce.number(), title: s(200), subtitle: s(200), videoUrl: requiredMediaUrl })).max(50).default([]),
})
export const reviewsSchema = z.object({
  title: s(200, 'What Our Guests Say'),
  items: z.array(z.object({
    id: z.coerce.number(), source: s(60), reviewer: s(100), reviewText: s(3000), image: mediaUrl.default(''),
    rating: z.coerce.number().int().min(1).max(5).catch(5), photos: z.array(mediaUrl).max(30).default([]),
  })).max(100).default([]),
})
export const contactSchema = z.object({
  formTitle: s(200, 'Send Us a Message'), formSubtitle: s(300), buttonText: s(60, 'Send Us a Message'),
  successTitle: s(200, 'Message Sent Successfully!'), successMessage: s(1000),
  phones: z.array(z.object({ number: s(30), whatsapp: z.string().trim().regex(/^\d{0,15}$/, 'WhatsApp number must be digits only').default('') })).max(10).default([]),
  // footer / contact details (empty = the website uses its built-in default)
  email: z.string().trim().max(120).regex(/^(\S+@\S+\.\S+)?$/, 'Enter a valid email address').default(''),
  instagram: z.string().trim().max(300).regex(/^(https:\/\/\S+)?$/, 'Instagram link must start with https://').default(''),
  footerBrand: s(80), copyright: s(200),
})

const hex = d => z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must look like #1f6b3a').catch(d).default(d)
const stayKindFields = d => z.object({
  label: s(40, d.label), one: s(40, d.one), icon: s(16, d.icon), points: s(300, d.points),
  color: hex(d.color), soft: hex(d.soft), showTag: z.boolean().default(true),
})
const stayKind = d => stayKindFields(d).default({})
export const STAY_DEFAULTS = {
  farm: { label: 'Farmhouses', one: 'Farmhouse', icon: '🏡', points: 'Whole villa just for you · Private pool & lawn · Groups, parties, weekends', color: '#1f6b3a', soft: '#e8f3ec' },
  hotel: { label: 'Hotels', one: 'Hotel', icon: '🏨', points: 'Book a single room · Daily housekeeping · Couples, families, work trips', color: '#a16207', soft: '#fbf3e2' },
}
export const stayTypesSchema = z.object({
  farm: stayKind(STAY_DEFAULTS.farm), hotel: stayKind(STAY_DEFAULTS.hotel),
  splitSections: z.boolean().default(true),
})

// PATCH: deep-partial. A field that is not sent is left alone (.partial() adds no defaults); a sent array replaces the stored one.
export const updateSettingsBody = z.object({
  hero: heroSchema.partial().optional(), trustedBy: trustedBySchema.partial().optional(), reviews: reviewsSchema.partial().optional(), contact: contactSchema.partial().optional(),
  stayTypes: z.object({
    farm: stayKindFields(STAY_DEFAULTS.farm).partial().optional(), hotel: stayKindFields(STAY_DEFAULTS.hotel).partial().optional(),
    splitSections: z.boolean().optional(),
  }).optional(),
}).strict()
