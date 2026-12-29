// Also saves website form submissions to the backend so admins see them in the admin panel.
// Never throws. Resolves true only when the backend stored the enquiry (2xx), so each form
// can show success when the backend save OR the email (web3forms) worked.
import { VIEWER_MESSAGE, viewerHere } from './viewer'
import { visitId } from './visit'
import { addDays, isDate, localToday } from './stayDates'

type EnquiryInput = {
  name?: string; phone?: string; email?: string
  propertyId?: string; propertyTitle?: string
  checkIn?: string; checkOut?: string; guests?: string; message?: string
  source: 'property' | 'contact' | 'search' | 'other'
}

/** Normalise a typed/pasted phone: drop spaces, dashes, dots and brackets, keep a leading + */
export function normalisePhone(raw: string): string {
  const t = (raw ?? '').trim()
  return (t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '')
}

/**
 * A phone number the guest can really be reached on, or null.
 * Accepts what people actually type or paste: "9876543210", "98765 43210", "+91 98765-43210", "09876543210".
 * Indian numbers come back as 10 digits; other countries (typed with +) as +digits.
 */
export function validPhone(raw: string): string | null {
  const n = normalisePhone(raw)
  const digits = n.replace('+', '')
  if (/^(\d)\1+$/.test(digits.slice(-10))) return null // "0000000000"
  if (/^\d{10}$/.test(n)) return n
  if (/^91\d{10}$/.test(digits)) return digits.slice(2)
  if (/^0\d{10}$/.test(n)) return n.slice(1)
  if (n.startsWith('+') && /^\d{8,15}$/.test(digits)) return n
  return null
}

/** Guests can ask for dates up to 2 years ahead (the server refuses later ones) */
export const latestDate = () => addDays(localToday(), 730)

export async function saveEnquiry(input: EnquiryInput): Promise<boolean> {
  try {
    const extra: string[] = []
    const phone = input.phone?.trim()
    const email = input.email?.trim()
    const okPhone = phone && /^\+?[0-9\s-]{7,20}$/.test(phone) ? phone : undefined
    const okEmail = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined
    if (phone && !okPhone) extra.push(`Phone: ${phone}`)
    if (email && !okEmail) extra.push(`Email: ${email}`)
    let checkIn = input.checkIn && isDate(input.checkIn) ? input.checkIn : undefined
    let checkOut = input.checkOut && isDate(input.checkOut) ? input.checkOut : undefined
    // the API rejects a check-in in the past: keep what the guest typed, as text
    if (checkIn && checkIn < localToday()) {
      extra.push(`Check-in: ${checkIn}`)
      if (checkOut) extra.push(`Check-out: ${checkOut}`)
      checkIn = undefined; checkOut = undefined
    }
    // …and dates more than 2 years ahead (kept as text for the same reason)
    const farKey = latestDate()
    if (checkIn && checkIn > farKey) { extra.push(`Check-in: ${checkIn}`); checkIn = undefined }
    if (checkOut && checkOut > farKey) { extra.push(`Check-out: ${checkOut}`); checkOut = undefined }
    if (checkIn && checkOut && checkOut <= checkIn) { extra.push(`Check-out: ${checkOut}`); checkOut = undefined }
    const message = [input.message?.trim(), ...extra].filter(Boolean).join('\n').slice(0, 3000) || undefined
    const name = (input.name?.trim() || 'Guest').slice(0, 100).padEnd(2, '.')
    const body = {
      name, phone: okPhone, email: okEmail, message, checkIn, checkOut, source: input.source,
      guests: input.guests?.slice(0, 30) || undefined,
      propertyId: input.propertyId?.slice(0, 20) || undefined,
      propertyTitle: input.propertyTitle?.slice(0, 200) || undefined,
      visit: visitId() || undefined, // so the lead shows which ad the guest came from
    }
    if (await viewerHere()) { window.alert(VIEWER_MESSAGE); return false } // a Viewer trying the website
    if (!body.phone && !body.email) return false // backend needs a way to contact the guest
    const res = await fetch('/api/v1/enquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
    return res.ok
  } catch { return false /* never break the form */ }
}

/** Email copy through web3forms. Resolves true only when it accepted the message; never throws. */
export async function sendEnquiryEmail(fields: Record<string, string>): Promise<boolean> {
  try {
    if (await viewerHere()) return false
    const fd = new FormData()
    fd.append('access_key', process.env.NEXT_PUBLIC_WEB3FORMS_KEY || '600f9d63-6b8e-4fac-bb80-d0be5be7d3e3')
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    const res = await fetch('https://api.web3forms.com/submit', { method: 'POST', body: fd })
    const data = await res.json()
    return !!data?.success
  } catch { return false }
}
