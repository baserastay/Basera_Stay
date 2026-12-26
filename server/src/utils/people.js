// More people of one booking: emails after the first go in CC, every number gets its own WhatsApp button.
import { z } from './zod.js'
export const PHONE_RE = /^\+?[0-9\s-]{10,20}$/
export const phoneField = z.string().trim().regex(PHONE_RE, 'Enter a valid mobile number').refine(v => v.replace(/\D/g, '').length >= 10, 'Enter a valid mobile number')
const list = (one, max, what) => z.array(z.string().trim().max(254)).max(100).transform(a => a.filter(Boolean)).pipe(z.array(one).max(max, `At most ${max} more ${what}`)).optional()
export const moreEmails = list(z.string().toLowerCase().email('Enter a valid CC email'), 30, 'emails')
export const morePhones = list(phoneField, 30, 'numbers')
const phoneKey = p => p.replace(/\D/g, '').slice(-10)
const unique = (first, l, key) => { const seen = new Set([key(first)]); return l.filter(x => !seen.has(key(x)) && seen.add(key(x))) }
/** each person once, and never the first one again */
export const cleanPeople = b => ({ ...b, ...(b.moreEmails && { moreEmails: unique(b.email, b.moreEmails, e => e) }), ...(b.morePhones && { morePhones: unique(b.phone, b.morePhones, phoneKey) }) })
