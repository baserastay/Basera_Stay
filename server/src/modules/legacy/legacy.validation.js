import { z, says, patchOf } from '../../utils/zod.js'
import { propertyFields, strictRulesList } from '../properties/property.validation.js'
import { heroSchema, trustedBySchema, reviewsSchema, contactSchema, stayTypesSchema, textsSchema } from '../settings/settings.validation.js'
import { isValidDate } from '../../utils/dates.js'

// Lenient on purpose (unknown keys are dropped, bad dates removed) so an old browser tab can't break a save.
const legacyProperty = propertyFields.extend({
  // a real id: text (or a number, turned into text). Objects, null, true/false are refused.
  id: z.preprocess(v => (typeof v === 'number' ? String(v) : v), z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, 'Property id may only contain letters, numbers, - and _ (max 20)').refine(v => !/^\d{10,}$/.test(v), 'Property id is too large')),
  title: z.string().trim().max(200).default(''),
  bookedDates: z.array(z.string()).default([]).transform(a => [...new Set(a.filter(isValidDate))].sort()),
  deletedAt: z.string().optional(),
})

// Empty slide images / video URLs (e.g. a field the admin cleared) are dropped, not an error
const dropEmpty = key => v => (v && typeof v === 'object' && Array.isArray(v[key]) ? { ...v, [key]: v[key].filter(x => x && String(x.image || x.videoUrl || '').trim()) } : v)

const contentFields = z.object({
  version: z.string().max(40).optional(), // last version the admin loaded → detects conflicting saves
  hero: z.preprocess(dropEmpty('slides'), heroSchema),
  trustedBy: z.preprocess(dropEmpty('reels'), trustedBySchema),
  reviews: reviewsSchema,
  // optional, no default: a section that is not sent is left as it is (never reset)
  contact: contactSchema.optional(),
  stayTypes: stayTypesSchema.optional(),
  texts: textsSchema.optional(),
  strictRules: patchOf(z.object({ FM: strictRulesList, AB: strictRulesList, HL: strictRulesList })).optional(), // admin only, common per type
  properties: z.array(legacyProperty).max(1000),
  trash: z.array(legacyProperty).max(1000).default([]),
})

// Two properties with one id would silently overwrite each other
const uniqueIds = (c, ctx) => {
  const seen = new Set()
  for (const key of ['properties', 'trash']) c[key].forEach((p, i) => {
    if (seen.has(p.id)) ctx.addIssue({ code: 'custom', path: [key, i, 'id'], message: `Two properties have the same id (${p.id}). Reload the admin page and try again.` })
    seen.add(p.id)
  })
  // two properties with one web address would hide one of them
  const slugs = new Map()
  for (const key of ['properties', 'trash']) c[key].forEach((p, i) => {
    if (!p.slug) return
    if (slugs.has(p.slug)) ctx.addIssue({ code: 'custom', path: [key, i, 'slug'], message: `Two properties have the same web address (${p.slug}). Change one of them.` })
    slugs.set(p.slug, p.id)
  })
}

// Seed script / restoring a backup
export const contentBody = contentFields.superRefine(uniqueIds)
// PUT /api/content: the version is required, otherwise the conflict check could be skipped by leaving it out
const STALE = 'Your admin page is out of date. Reload it and save again.'
export const contentSaveBody = contentFields.extend({ version: z.string({ error: says(STALE) }).max(40) }).superRefine(uniqueIds)

export const legacyLoginBody = z.object({
  username: z.string({ error: says('Please enter both email/username and password.') }).trim().min(1, 'Please enter both email/username and password.').max(254),
  password: z.string({ error: says('Please enter both email/username and password.') }).min(1, 'Please enter both email/username and password.').max(128),
})
