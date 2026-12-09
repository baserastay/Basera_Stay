import { z } from 'zod'
import { isId } from '../../config/db.js'
import { ENQUIRY_STATUSES } from './enquiry.model.js'
import { isValidDate } from '../../utils/dates.js'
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
  phone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid phone number').refine(v => v.replace(/\D/g, '').length >= 7, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').max(254).optional().or(z.literal('').transform(() => undefined)),
  propertyId: opt(20), propertyTitle: opt(200),
  checkIn: stayDate('check-in'), checkOut: stayDate('check-out'),
  guests: opt(30), message: opt(3000),
  source: z.enum(['property', 'contact', 'search', 'other']).default('other'),
  website: z.unknown().optional(), // honeypot: real people leave it empty (handled in the route: bots get a fake "thank you")
})
  .refine(b => b.phone || b.email, { message: 'Please give a phone number or email', path: ['phone'] })
  .refine(b => !b.checkIn || !b.checkOut || b.checkOut > b.checkIn, { message: 'Check-out must be after check-in', path: ['checkOut'] })

export const listEnquiriesQuery = z.object({
  status: z.enum(ENQUIRY_STATUSES).optional(),
  search: searchText,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const idParam = z.object({ id: z.string().refine(v => isId(v), 'Invalid id') })
export const updateEnquiryBody = z.object({ status: z.enum(ENQUIRY_STATUSES).optional(), adminNote: z.string().trim().max(2000).optional() }).strict()
