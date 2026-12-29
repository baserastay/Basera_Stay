import { z } from '../../utils/zod.js'
import { isId } from '../../config/db.js'
import { ENQUIRY_STATUSES } from './enquiry.model.js'
import { checkStay, isValidDate } from '../../utils/dates.js'
import { realNumber } from '../../utils/people.js'
import { searchText } from '../../utils/url.js'

const opt = max => z.string().trim().max(max).optional().or(z.literal('').transform(() => undefined))

// Stay dates must be realistic: not more than a day in the past (time zones), not more than 2 years ahead
const dayKey = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const stayDate = label => z.string().refine(isValidDate, `Invalid ${label} date`)
  .refine(d => d >= dayKey(-1), `The ${label} date is in the past`)
  .refine(d => d <= dayKey(731), `The ${label} date is too far in the future (max 2 years)`)
  .optional().or(z.literal('').transform(() => undefined))

export const createEnquiryBody = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(100),
  phone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid phone number').refine(v => realNumber(v, 7), 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').max(254).optional().or(z.literal('').transform(() => undefined)),
  propertyId: opt(20), propertyTitle: opt(200),
  checkIn: stayDate('check-in'), checkOut: stayDate('check-out'),
  guests: z.string().trim().regex(/^(?=.*[1-9])\d{1,4}(\s*-\s*\d{1,4}|\+)?$/, 'Choose the number of guests').optional().or(z.string().trim().length(0).transform(() => undefined)), message: opt(3000),
  source: z.enum(['property', 'contact', 'search', 'other']).default('other'),
  visit: z.string().optional().catch(undefined).transform(v => (isId(v) ? v : undefined)), // this visit to the website (lead_visits): tells which ad the guest came from
  website: z.unknown().optional(), // honeypot: real people leave it empty (handled in the route: bots get a fake "thank you")
})
  .refine(b => b.phone || b.email, { message: 'Please give a phone number or email', path: ['phone'] })
  .superRefine(checkStay)

export const listEnquiriesQuery = z.object({
  status: z.enum(ENQUIRY_STATUSES).optional(),
  read: z.enum(['yes', 'no']).optional(),
  property: z.string().max(20).optional(), // property id, or 'other' = no (live) property
  search: searchText,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const idParam = z.object({ id: z.string().refine(v => isId(v), 'Invalid id') })
export const updateEnquiryBody = z.object({ status: z.enum(ENQUIRY_STATUSES).optional(), adminNote: z.string().trim().max(2000).optional(), read: z.boolean().optional() }).strict()
