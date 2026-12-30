import { z, says, patchOf } from '../../utils/zod.js'
import { isId } from '../../config/db.js'
import { isStayDate } from '../../utils/dates.js'
import { realNumber } from '../../utils/people.js'
import { searchText } from '../../utils/url.js'
import { CHANNELS, PRIORITIES, SOURCES } from './lead.catalog.js'

/** "+91 98765-43210", "098765 43210" → "9876543210"; other countries (typed with +) → "+digits"; '' = not a number */
export function cleanPhone(raw) {
  const t = String(raw ?? '').trim(), d = t.replace(/\D/g, '')
  if (!/^[+\d\s().-]+$/.test(t) || !realNumber(d, 8)) return ''
  if (d.length === 10) return t.startsWith('+') ? `+${d}` : d
  if (d.length === 12 && d.startsWith('91')) return d.slice(2)
  if (d.length === 11 && d.startsWith('0')) return d.slice(1)
  return t.startsWith('+') ? `+${d}` : ''
}
export const isEmail = v => z.string().max(254).email().safeParse(v).success

const text = (max, label) => z.string().trim().max(max, `The ${label} is too long (at most ${max} characters)`).default('')
const phone = label => z.string().trim().max(30).default('').transform((v, ctx) => {
  const c = v && cleanPhone(v)
  if (v && !c) { ctx.addIssue({ code: 'custom', message: `Enter a valid ${label} (10 digits, or + and the country code)` }); return z.NEVER }
  return c
})
const dayText = label => z.string().trim().refine(v => v === '' || isStayDate(v), `The ${label} is not valid`)
const day = label => dayText(label).default('')
const key = z.string().trim().max(40)
const waitingFor = z.enum(['', 'customer', 'decision'])

const lead = z.object({
  category: key.min(1, 'Choose the lead status'),
  tags: z.array(key).max(20).default([]).transform(a => [...new Set(a)]),
  name: z.string({ error: says('Enter the lead name') }).trim().min(1, 'Enter the lead name').max(120, 'The name is too long (at most 120 characters)'),
  phone: phone('contact number'), whatsapp: phone('WhatsApp number'),
  email: z.string().trim().toLowerCase().max(254).default('').refine(v => v === '' || isEmail(v), 'Enter a valid email address'),
  campaign: text(120, 'campaign name'), property: text(200, 'property'), budget: text(80, 'budget'), location: text(150, 'location'), requirements: text(3000, 'requirements'),
  priority: z.enum(PRIORITIES), assignedTo: text(80, 'name of the sales executive'),
  leadDate: day('date of the lead'), nextFollowUp: day('next follow-up date'), visitDate: day('site visit date'),
  waitingFor: waitingFor.default(''), lostReason: text(300, 'reason'),
})
export const createBody = lead.extend({ source: z.enum(SOURCES), priority: z.enum(PRIORITIES).default('warm'), note: text(3000, 'note'), allowTwice: z.boolean().default(false) }).strict()
export const patchBody = patchOf(lead).strict()
export const followUpBody = z.object({
  channel: z.enum(CHANNELS), note: z.string({ error: says('Write what was said') }).trim().min(1, 'Write what was said').max(3000, 'The note is too long (at most 3000 characters)'),
  category: key.optional(), priority: z.enum(PRIORITIES).optional(), nextFollowUp: day('next follow-up date'), visitDate: dayText('site visit date').optional(), // not day(): its default '' would erase the saved date
  waitingFor: waitingFor.default(''), lostReason: text(300, 'reason'),
}).strict()

// a row of a file: read as it is, what is wrong with it is told row by row (lead.service.js)
const cell = z.preprocess(v => (typeof v === 'number' ? String(v) : v), z.string().max(5000).default(''))
export const importBody = z.object({
  source: z.enum(SOURCES), category: key, tags: z.array(key).max(20).default([]), campaign: text(120, 'campaign name'), assignedTo: text(80, 'name'),
  rows: z.array(z.object({ name: cell, phone: cell, whatsapp: cell, email: cell, campaign: cell, property: cell, budget: cell, location: cell, requirements: cell, priority: cell, assignedTo: cell, leadDate: cell, nextFollowUp: cell }).strict()).min(1, 'The file has no rows').max(200),
}).strict()

export const VIEWS = ['today', 'overdue', 'upcoming', 'none', 'hot', 'waiting', 'visit', 'negotiation', 'decision']
const page = { page: z.coerce.number().int().min(1).max(10_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }
export const listQuery = z.object({
  source: z.enum(SOURCES).optional(), category: key.optional(), view: z.enum(VIEWS).optional(), priority: z.enum(PRIORITIES).optional(),
  assignedTo: z.string().max(80).optional(), campaign: z.string().max(120).optional(), search: searchText, ...page,
})
export const summaryQuery = z.object({ source: z.enum(SOURCES) })
export const reportQuery = z.object({ from: day('start date'), to: day('end date') }).refine(q => !q.from || !q.to || q.from <= q.to, 'The end date is before the start date')
export const visitsQuery = z.object({ category: key.default('visited'), ...page })
export const idParam = z.object({ id: z.string().refine(isId, 'Invalid id') })

export const visitBody = z.object({
  visit: z.string().refine(isId, 'Invalid visit'),
  page: z.string().max(120).regex(/^\/(farmhouse|hotel|airbnb)\/[a-z0-9-]+$/, 'Invalid page').optional(),
  clicked: z.enum(['call', 'whatsapp', 'contact']).optional(),
  from: z.string().trim().max(60).optional(), campaign: z.string().trim().max(120).optional(),
}).strict()
