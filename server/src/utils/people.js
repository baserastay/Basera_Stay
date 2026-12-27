// More people of one booking: emails after the first go in CC, every number gets its own WhatsApp button.
import { z } from './zod.js'
export const PHONE_RE = /^\+?[0-9\s-]{10,20}$/
/** enough digits, not more than any number in the world has (15), and not one digit repeated ("0000000000") */
export const realNumber = (v, min = 10) => { const d = v.replace(/\D/g, ''); return d.length >= min && d.length <= 15 && !/^(\d)\1+$/.test(d) }
export const phoneField = z.string().trim().regex(PHONE_RE, 'Enter a valid mobile number').refine(v => realNumber(v), 'Enter a valid mobile number')
/** Caretaker: one or more numbers ("98765 43210 / 91234 56789"), no letters. Same check in lib/phones.ts */
export const isPhoneText = v => /^[\d\s+(),./-]*$/.test(v) && v.replace(/\D/g, '').length >= 10
/** A name has at least one letter: not only spaces, numbers or signs. Same check in lib/phones.ts */
export const isName = v => v.trim().length >= 2 && /\p{L}/u.test(v)
export const NAME_WRONG = 'Enter the guest name in letters'
/** Most guests in a property's text: "10-15 Guests" → 15, null = not written. Same in lib/guestOptions.ts */
export const maxGuestsOf = text => { const n = (text ?? '').match(/\d+/g)?.map(Number).filter(x => x > 0) ?? []; return n.length ? Math.max(...n) : null }
const list = (one, max, what) => z.array(z.string().trim().max(254)).max(100).transform(a => a.filter(Boolean)).pipe(z.array(one).max(max, `At most ${max} more ${what}`)).optional()
export const moreEmails = list(z.string().toLowerCase().email('Enter a valid CC email'), 30, 'emails')
export const morePhones = list(phoneField, 30, 'numbers')
const phoneKey = p => p.replace(/\D/g, '').slice(-10)
const unique = (first, l, key) => { const seen = new Set([key(first)]); return l.filter(x => !seen.has(key(x)) && seen.add(key(x))) }
/** each person once, and never the first one again */
export const cleanPeople = b => ({ ...b, ...(b.moreEmails && { moreEmails: unique(b.email, b.moreEmails, e => e) }), ...(b.morePhones && { morePhones: unique(b.phone, b.morePhones, phoneKey) }) })
