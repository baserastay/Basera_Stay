// WhatsApp messages to guests. Bookings → Details holds their texts ("Messages") and what they say about each property ("Property details").
// A text has fields like {Guest name}: they are filled in per booking. A line whose field is empty is left out, and a
// paragraph that has nothing left to say goes with its heading.
import type { PropertyItem } from './types'
import { directionsTo } from './mapLink'
import { DEMO_DETAILS } from './strictRules'

export type GuestMessage = { id: string; name: string; text: string; own: boolean /* added by the admin */; changed: boolean /* not the original text any more */ }
/** What the server says about a booking */
export type MessageBooking = { propertyTitle?: string /* used when the property was deleted */; ref?: string; guestName: string; checkIn: string; checkOut: string; checkInTime?: string; checkOutTime?: string; people?: number; money?: { total: number; token: number; paid: number; balance: number; price: [string, string][]; link: string; upi: string; qr?: string /* the owner's QR picture */ } | null }

export const GROUPS: [string, string[]][] = [
  ['Guest and booking', ['Guest name', 'Booking ID', 'Check-in day', 'Check-in', 'Check-out', 'Guests']],
  ['Payment', ['Price details', 'Total', 'Token', 'Paid', 'Balance', 'Payment link', 'UPI ID']],
  ['Property', ['Property', 'Property short name', 'Caretaker', 'Caretaker name', 'Address', 'Map link', 'Wi-Fi name', 'Wi-Fi password', 'Speaker', 'Extra note']],
]
const FIELDS = GROUPS.flatMap(g => g[1]), FIELD = /\{([^{}\n]*)\}/g, keyOf = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const KNOWN = new Map(FIELDS.map(f => [keyOf(f), f]))
/** What is wrong with the fields of a text (a typing mistake, a bracket left open), or '' */
export const fieldProblem = (text: string) => {
  for (const m of Array.from(text.matchAll(FIELD))) if (!KNOWN.has(keyOf(m[1]))) return `${m[0]} is not a field. Use the buttons below the message to add one.`
  const line = text.replace(FIELD, '').split('\n').find(l => /[{}]/.test(l))
  return line === undefined ? '' : `A { or } has no partner in the line “${line.trim().slice(0, 40)}”. A field looks like {Guest name}.`
}

const ORIGINAL: { id: string; name: string; text: string }[] = [
  { id: 'checkin', name: 'Check-in details', text: `*Hello {Guest name}! 👋*

{Check-in day} at *{Property}!* 🌿

Here are a few important details to help make your stay comfortable and hassle-free:

📞 *Caretaker Contact:* {Caretaker}
{Caretaker name} will be assisting you throughout your stay at the property.

📍 *Property Location:*
{Address}

🗺️ *Google Maps Location:*
{Map link}

📶 *Wi-Fi Details:*
*Wi-Fi Name:* {Wi-Fi name}
*Password:* {Wi-Fi password}

🔊 *Bluetooth Speaker Details:*
*Speaker Name:* {Speaker}
Connect your phone via Bluetooth and enjoy your favourite music during your stay! 🎶

ℹ️ *Please Note:*
{Extra note}

We look forward to welcoming you and hope you have a wonderful, relaxing and memorable stay at *{Property short name}!* 😊

*Team Basera Stay* 🌿` },
  { id: 'payment', name: 'Payment reminder', text: `💳 *Payment Reminder – Basera Stay*

Hello {Guest name},

This is a friendly reminder that *{Balance}* is left to pay for your booking at *{Property}*.

📋 Booking ID: *{Booking ID}*
📅 Check-in: {Check-in}
📅 Check-out: {Check-out}
👥 Guests: {Guests}

💰 *Payment Details:*
{Price details}

💳 *Pay {Balance} here:*
👉 {Payment link}

🏦 *UPI ID:* {UPI ID}

After you pay, please send us the payment screenshot. If you have already paid, please share the screenshot and ignore this reminder. For any help, just reply to this message.

*Team Basera Stay* 🌿` },
]
/** Saved texts over the original ones, then the messages the admin added */
export function guestMessages(saved: { id: string; name: string; text: string }[]): GuestMessage[] {
  return [...ORIGINAL.map(o => { const s = saved.find(x => x.id === o.id); return { ...o, text: s?.text ?? o.text, own: false, changed: !!s && s.text !== o.text } }),
    ...saved.filter(s => !ORIGINAL.some(o => o.id === s.id)).map(s => ({ ...s, own: true, changed: false }))]
}

const real = (v: string | undefined, demo?: string) => { const s = (v ?? '').trim(); return s === demo ? '' : s }
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
const day = (d: string, month: 'short' | 'long' = 'short') => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month, year: 'numeric' })
const at = (d: string, t?: string) => day(d) + (t ? `, ${new Date(`2000-01-01T${t}`).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : '')
const dayAfter = (d: string) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + 1); return x.toLocaleDateString('en-CA') }

/** The demo details never go to a guest; no own address or link = the ones of the website */
function valuesOf(p: PropertyItem | undefined, b: MessageBooking, today: string): Record<string, string> {
  const phone = real(p?.caretakerPhone, DEMO_DETAILS.caretakerPhone), keeper = real(p?.caretakerName, DEMO_DETAILS.caretakerName), wifi = real(p?.wifiName, DEMO_DETAILS.wifiName), title = real(p?.title) || real(b.propertyTitle), m = b.money
  return {
    'Guest name': b.guestName.replace(/[*{}]/g, '').replace(/\s+/g, ' ').trim() || 'Guest', 'Booking ID': b.ref ?? '', 'Check-in': at(b.checkIn, b.checkInTime), 'Check-out': at(b.checkOut, b.checkOutTime), 'Guests': b.people ? String(b.people) : '',
    'Check-in day': b.checkIn === today ? 'Today is your check-in day' : b.checkIn === dayAfter(today) ? 'Tomorrow is your check-in day' : `Your check-in is on *${day(b.checkIn, 'long')}*`,
    'Price details': m ? m.price.map(([k, v], i) => `• ${k}: ${i === m.price.length - 1 ? `*${v}*` : v}`).join('\n') : '',
    'Total': m ? rupees(m.total) : '', 'Token': m?.token ? rupees(m.token) : '', 'Paid': m?.paid ? rupees(m.paid) : '', 'Balance': m && m.balance > 0 ? rupees(m.balance) : '', 'Payment link': m && m.balance > 0 ? m.link : '', 'UPI ID': m && m.balance > 0 ? m.upi : '',
    'Property': title, 'Property short name': title.split(/\s+[–—|-]\s+/)[0], 'Caretaker': phone && phone + (keeper ? ` (${keeper})` : ''), 'Caretaker name': phone && (keeper || 'Our caretaker'),
    'Address': real(p?.stayInfo?.address) || real(p?.mapQuery) || real(p?.location), 'Map link': real(p?.stayInfo?.mapUrl) || real(p?.mapUrl) || (p ? directionsTo(p) : ''),
    'Wi-Fi name': wifi, 'Wi-Fi password': wifi && real(p?.wifiPassword, DEMO_DETAILS.wifiPassword), 'Speaker': real(p?.stayInfo?.speaker), 'Extra note': real(p?.stayInfo?.note),
  }
}
export function fillMessage(text: string, p: PropertyItem | undefined, b: MessageBooking, today: string): string {
  const v = valuesOf(p, b, today)
  return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map(block => {
    let left = 0, gone = 0
    const lines = block.split('\n').filter(line => {
      const used = Array.from(line.matchAll(FIELD)).map(m => KNOWN.get(keyOf(m[1]))).filter(Boolean) as string[]
      if (used.some(f => !v[f])) { gone++; return false }
      if (used.length) left++
      return true
    })
    // “Pay here:” with nothing below it any more
    while (gone && lines.length && /:\s*\*?\s*$/.test(lines[lines.length - 1])) lines.pop()
    return gone && (!left || !lines.length) ? null : lines.map(l => l.replace(FIELD, (all, f) => { const k = KNOWN.get(keyOf(f)); return k ? v[k] : all })).join('\n')
  }).filter(b => b !== null).join('\n\n').trim()
}

const NEEDED = ['Caretaker', 'Address', 'Map link', 'Wi-Fi name', 'Wi-Fi password']
/** Details of the property that are not filled in. text: only those this message would say */
export function stayMissing(p: PropertyItem | undefined, text?: string): string[] {
  const v = valuesOf(p, { guestName: '', checkIn: '2030-01-01', checkOut: '2030-01-02' }, ''), used = text === undefined ? NEEDED : Array.from(text.matchAll(FIELD)).map(m => KNOWN.get(keyOf(m[1])))
  return NEEDED.filter(f => !v[f] && used.includes(f) && !(f === 'Wi-Fi password' && !v['Wi-Fi name'])).map(f => (f === 'Wi-Fi name' ? 'Wi-Fi' : f === 'Caretaker' ? 'Caretaker number' : f))
}

/** A made-up booking for the preview */
export const sampleBooking = (today: string): MessageBooking => ({ ref: 'FM001-JAN-001', guestName: 'Rahul Sharma', checkIn: today, checkOut: dayAfter(today), checkInTime: '13:00', checkOutTime: '11:00', people: 12,
  money: { total: 20000, token: 5000, paid: 5000, balance: 15000, price: [['Booking Amount', '₹20,000'], ['Token Amount Received', '₹5,000'], ['Remaining Balance', '₹15,000']], link: 'https://aravalifarm.com/pay/example', upi: 'example@upi' } })
