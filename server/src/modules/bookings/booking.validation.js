import { z, says, typedNumber } from '../../utils/zod.js'
import { isId } from '../../config/db.js'
import { checkStay, isStayDate, isValidDate } from '../../utils/dates.js'
import { REF_RE, cleanRef } from './booking.ref.js'
import { amountOf, extrasTotal, taken } from '../../utils/extras.js'
import { isName, isPhoneText, moreEmails, morePhones, NAME_WRONG, phoneField } from '../../utils/people.js'
import { upiField } from '../../utils/upi.js'
import { searchText } from '../../utils/url.js'
import { stayInfoField } from '../properties/property.validation.js'

export const MAX_GUESTS = 200
export const ID_TYPES = ['Aadhaar', 'Driving licence', 'Passport', 'Voter ID', 'Other government ID']
export const ID_LATER = 'Collect later'
/** What is wrong with the ID number of the main guest, or ''. Same check in lib/guestId.ts */
export const idProblem = (type, v) => type === ID_LATER ? ''
  : type === 'Aadhaar' ? (!/^\d{12}$/.test(v) ? 'Aadhaar number must have 12 digits' : /^(\d)\1+$/.test(v) ? 'Enter the real Aadhaar number, or choose “Collect later”' : '')
  : !/^[A-Z0-9/]{4,30}$/.test(v) || /^(.)\1+$/.test(v) ? `Enter the number of the ${type === 'Other government ID' ? 'ID' : type}, or choose “Collect later”` : ''
const text = max => z.string().trim().max(max).default('')
const needed = (what, max) => z.string({ error: says(`Enter the ${what}`) }).trim().min(1, `Enter the ${what}`).max(max)
const date = label => z.string({ error: says(`Enter the ${label} date`) }).trim().min(1, `Enter the ${label} date`).refine(isStayDate, `The ${label} date is not valid`)
const time = label => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, `Enter the ${label} time`)
// an empty box must not count as 0
const number = (label, rules) => z.preprocess(v => typedNumber(v),
  rules(z.number({ error: says(`Enter ${label}`, `${label}: enter a number`) }).int(`${label}: whole numbers only`)))
const people = (label, min) => number(label, n => n.min(min, `${label} must be at least ${min}`).max(MAX_GUESTS, `${label}: at most ${MAX_GUESTS}`))
const rupees = (label, min) => number(label, n => n.min(min, min ? `Enter ${label}` : `${label} cannot be negative`).max(100_000_000, `${label} is too large`))

const optionalTime = z.string().trim().max(60).optional().transform(v => v || undefined)
const status = z.enum(['confirmed', 'cancelled']).default('confirmed')
const allowOverlap = z.boolean().default(false)

export const PAY_MODES = ['UPI', 'Cash', 'Bank transfer', 'Card', 'Other']
const id = z.string().refine(isId, 'Invalid id')
const payment = { amount: rupees('Payment amount', 1), date: date('payment'), mode: z.enum(PAY_MODES, { error: 'Choose how the payment was made' }) }
export const paymentBody = z.object(payment).strict()
export const paymentParam = z.object({ id, paymentId: id })

const rules = z.array(z.string().trim().max(500)).max(100).transform(a => a.filter(Boolean))
const ruleChange = z.object({ was: rules, now: rules }).strict().optional()
/** may stay empty, else checked like `field` */
const maybe = field => z.string().trim().default('').transform((x, ctx) => { const r = x ? field.safeParse(x) : { success: true, data: '' }; if (!r.success) ctx.addIssue({ code: 'custom', message: r.error.issues[0].message }); return r.success ? r.data : z.NEVER })
const emailField = needed('email', 254).toLowerCase().email('Enter a valid email')
/** '' = the site did not say */
export const PAYMENT_STATUS = ['', 'Paid to the platform', 'Pay at the property', 'Partly paid']
// From another site: it often hides phone and email, and a calendar link gives only the dates
const site = {
  platform: z.string().trim().min(2, 'Choose the platform').max(40),
  reference: text(60), commission: rupees('Platform commission', 0).default(0), paymentStatus: z.enum(PAYMENT_STATUS).default(''), siteNotes: text(1000),
  phone: maybe(phoneField), email: maybe(emailField), visitors: people('People coming', 0), finalAmount: rupees('Final amount', 0),
}
// Everything is needed except the additional information
const bodyWith = more => z.object({
  ref: z.string().transform(cleanRef).refine(v => REF_RE.test(v) && !/-000$/.test(v), 'Booking ID: use a number from 1 to 9999, e.g. FM001-JAN-001').optional(), // left out = next free ID (new) / not changed (edit)
  propertyId: z.string().trim().min(1, 'Choose a property').max(20),
  bookingDate: date('booking'),
  guestName: z.string().trim().min(2, 'Enter the guest name').max(100).refine(isName, NAME_WRONG),
  phone: phoneField, morePhones, // more people who get the WhatsApp message
  email: emailField, // To
  moreEmails, // CC
  checkIn: date('check-in'), checkInTime: time('check-in'),
  checkOut: date('check-out'), checkOutTime: time('check-out'),
  visitors: people('People coming', 1), // people coming to the property
  staying: people('People staying', 0), // of those, people staying the night
  idType: z.enum([...ID_TYPES, ID_LATER], { error: 'Choose the ID type' }).default('Aadhaar'),
  aadhaar: z.string().trim().max(40).default('').transform(v => v.replace(/[\s-]/g, '').toUpperCase()), // number of the chosen ID (the name is from when it was always Aadhaar)
  finalAmount: rupees('Final amount', 1),
  tokenAmount: rupees('Token amount', 0),
  payments: z.array(z.object({ ...payment, id: id.optional(), by: z.string().max(200).optional() })).max(100).optional(), // money received after the token; left out = not changed
  extras: z.array(z.object({ name: needed('name of every extra amenity', 200), price: needed('charge of every extra amenity', 100), time: optionalTime,
    qty: z.number().int('Extra amenities: whole numbers only').min(0, 'Extra amenities: the number cannot be negative').max(99, 'Extra amenities: at most 99 of each').optional().transform(v => v || undefined) })).max(50),
  wifiName: needed('Wi-Fi name', 100), wifiPassword: needed('Wi-Fi password', 100),
  caretakerName: needed('caretaker name', 100), caretakerPhone: needed('caretaker number', 60).refine(isPhoneText, 'Enter a valid caretaker number'),
  upiId: upiField.optional(), upiName: z.string().trim().max(60).optional(), // where the guest pays; '' = no Make Payment link
  keepUpi: z.boolean().optional(), // the "Fixed" switch: also for the next bookings of this property
  rules, propertyRules: rules.default([]), // fixed rules (all farmhouses …) and this property's own; the PDF prints them as one list
  keepRules: z.object({ common: ruleChange, own: ruleChange }).strict().optional(), // "Fixed" ticks changed: the lists for the next bookings, before → after
  notes: text(3000),
  room: z.string().trim().max(200).optional(), rooms: z.number().int('Number of rooms: whole numbers only').min(1, 'At least 1 room').max(1000).optional(), // hotel: which room category, how many; left out = not changed
  status,
  seenAt: z.string().max(40).optional(), // "updatedAt" of the booking when the form was opened
  allowOverlap, // the admin saw the warning that the dates are already taken
  replacesBlock: z.boolean().default(false), // the dates were blocked by hand for this very booking (new booking only)
  ...more,
}).strict()
  .refine(b => b.rules.length + b.propertyRules.length, { message: 'Add at least one rule', path: ['rules'] })
  .refine(b => b.staying <= b.visitors, { message: 'People staying cannot be more than people coming', path: ['staying'] })
  .refine(b => b.bookingDate <= b.checkIn, { message: 'The booking date cannot be after the check-in date', path: ['bookingDate'] })
  .superRefine(checkStay)
  .superRefine((b, ctx) => { const message = idProblem(b.idType, b.aadhaar); if (message) ctx.addIssue({ code: 'custom', message, path: ['aadhaar'] }) })
  .superRefine((b, ctx) => {
    const bad = (path, message) => ctx.addIssue({ code: 'custom', message, path: [path] }), x = taken(b.extras).find(e => amountOf(e.price) === null)
    if (x) return bad('extras', `Write the charge of "${x.name}" as one amount, e.g. ₹500, to add it to the bill`)
    if (extrasTotal(b.extras) > 100_000_000) return bad('extras', 'The extra amenities cost too much. Check the charges')
    if (b.tokenAmount > b.finalAmount + extrasTotal(b.extras)) bad('tokenAmount', 'Token amount cannot be more than the total to pay')
  })
  .refine(b => !b.platform || b.commission <= b.finalAmount, { message: 'The commission cannot be more than the booking amount', path: ['commission'] })
  .transform(b => (b.idType === ID_LATER ? { ...b, aadhaar: '' } : b))
const ownBody = bodyWith({ platform: z.literal('').optional() }), siteBody = bodyWith(site)
/** platform filled = a booking from another site */
export const bookingBody = z.any().transform((x, ctx) => {
  const r = (x?.platform ? siteBody : ownBody).safeParse(x)
  if (!r.success) for (const { path, message } of r.error.issues) ctx.addIssue({ code: 'custom', path, message })
  return r.success ? r.data : z.NEVER
})

/** cancel / confirm again: works for older bookings with empty fields too */
export const statusBody = z.object({ status: z.enum(['confirmed', 'cancelled']), allowOverlap }).strict()
/** show nights of confirmed bookings as available on the website (open) or booked again */
export const openDatesBody = z.object({ propertyId: z.string().trim().min(1).max(20), dates: z.array(z.string().refine(isValidDate, 'Invalid date')).min(1).max(400), open: z.boolean() }).strict()

/** Bookings → Guest details of one property: only what was changed is sent */
const detail = max => z.string().trim().max(max).optional()
export const stayDetailsBody = z.object({ wifiName: detail(100), wifiPassword: detail(100), caretakerName: detail(100), caretakerPhone: detail(60).refine(v => !v || isPhoneText(v), 'Enter a valid caretaker number'), stayInfo: stayInfoField.optional() }).strict()
export const propertyParam = z.object({ property: z.string().min(1).max(20) })
export const fromQuery = z.object({ from: z.string().refine(isValidDate, 'Invalid date') })
export const idParam = z.object({ id })
export const messageParam = z.object({ id, kind: z.enum(['whatsapp', 'email']) })
export const reminderParam = z.object({ id, via: z.enum(['whatsapp', 'email']) })
export const guestIdParam = z.object({ id, guestId: id })
export const photoParam = z.object({ id, guestId: id, side: z.enum(['front', 'back']) })
export const tokenParam = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32}$/, 'This link is not valid') })
export const listQuery = z.object({
  search: searchText,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const guestIdBody = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(100),
  phone: z.string({ error: says('Enter your mobile number') }).trim().min(1, 'Enter your mobile number').pipe(phoneField),
  email: z.string().trim().toLowerCase().max(254).default('').refine(e => !e || z.string().email().safeParse(e).success, 'Enter a valid email, or leave it empty'),
  idType: z.enum(ID_TYPES, { error: 'Choose the ID type' }),
  consent: z.literal('yes', { error: 'Please tick the consent box' }),
})
/** Email to a guest of another site: the rules that were ticked and the admin's own words */
export const platformEmailBody = z.preprocess(b => b ?? {}, z.object({ rules: z.array(z.string().trim().min(1).max(1000)).max(200).default([]), note: z.string().trim().max(2000, 'The text is too long').default('') }))
