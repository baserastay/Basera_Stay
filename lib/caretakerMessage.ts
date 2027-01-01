// WhatsApp message to the caretaker of a property about one booking, in Hindi or English. Short lines and one thing per
// block: it must be easy for someone who reads little. Only what is true is said (nothing to pay = no UPI and no QR code).
import type { BookingExtra } from './extras'
import { nightsBetween } from './stayDates'

export type Lang = 'hi' | 'en'
export type CaretakerBooking = {
  propertyCode: string; propertyTitle: string; guestName: string; phone: string; checkIn: string; checkInTime: string; checkOut: string; checkOutTime: string
  balance: number; extras: BookingExtra[]; upiId: string; upiName: string; qr: string /* full address of the QR picture or '' */
}

const day = (d: string, lang: Lang) => {
  const x = new Date(d + 'T00:00:00'), f = (o: Intl.DateTimeFormatOptions) => x.toLocaleDateString(lang === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN', o)
  return `${f({ weekday: 'long' })}, ${x.getDate()} ${f({ month: 'long' })} ${x.getFullYear()}`
}
const part = (h: number) => (h < 4 || h >= 20 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : 'शाम')
const clock = (h: number, m: number, lang: Lang) => {
  const n = h % 12 || 12, mm = String(m).padStart(2, '0')
  return lang === 'hi' ? `${part(h)} ${n}${m ? `:${mm}` : ''} बजे` : `${n}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}
const at = (t: string, lang: Lang) => { const [h, m] = t.split(':').map(Number); return clock(h, m, lang) }

// Usual amenities in Hindi; any other name stays as the admin wrote it
const HINDI: [RegExp, string][] = [[/^bon ?fire$/i, 'बोनफ़ायर (आग जलाना)'], [/^(barbecue|barbeque|bbq)$/i, 'बारबेक्यू'], [/^card games?$/i, 'ताश के पत्ते'], [/^(dj|dj music)$/i, 'डीजे'], [/^music system$/i, 'म्यूज़िक सिस्टम'], [/^decorations?$/i, 'सजावट'], [/^extra (bed|mattress)$/i, 'अतिरिक्त गद्दा'], [/^(cook|chef)$/i, 'खाना बनाने वाला']]
const RANGE = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:to|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i
/** "7 PM to 12 AM" → "शाम 7 बजे से रात 12 बजे तक"; another text stays */
const when = (t: string, lang: Lang) => {
  const m = lang === 'hi' && RANGE.exec(t.trim())
  if (!m) return t.trim()
  const h = (n: string, half: string) => (Number(n) % 12) + (/pm/i.test(half) ? 12 : 0)
  return `${clock(h(m[1], m[3]), Number(m[2] ?? 0), 'hi')} से ${clock(h(m[4], m[6]), Number(m[5] ?? 0), 'hi')} तक`
}
const plain = (s: string) => s.replace(/[*\n]/g, ' ').replace(/\s+/g, ' ').trim()

/** only 'pay': nothing but the UPI ID and the QR code */
export function caretakerMessage(b: CaretakerBooking, lang: Lang, only?: 'pay'): string {
  const hi = lang === 'hi', nights = nightsBetween(b.checkIn, b.checkOut), taken = b.extras.filter(x => x.qty), pay = b.balance > 0
  const extra = (x: BookingExtra) => { const name = plain(x.name), t = when(x.time ?? '', lang); return `• ${(hi && HINDI.find(([r]) => r.test(name))?.[1]) || name}${x.qty! > 1 ? ` × ${x.qty}` : ''}${t && ` – ${t}`}` }
  return [
    ...(only ? [] : [
    [`🏡 *${[b.propertyCode, plain(b.propertyTitle)].filter(Boolean).join(' – ')}*`, `👤 ${hi ? 'मेहमान' : 'Guest'}: *${plain(b.guestName)}*`, ...(b.phone ? [`📞 ${hi ? 'मेहमान का नंबर' : 'Guest number'}: ${plain(b.phone)}`] : [])],
    [`🟢 *${hi ? 'चेक-इन (मेहमान आएँगे)' : 'Check-in (guest comes)'}*`, `📅 ${day(b.checkIn, lang)}`, `⏰ ${at(b.checkInTime, lang)}`],
    [`🔴 *${hi ? 'चेक-आउट (मेहमान जाएँगे)' : 'Check-out (guest leaves)'}*`, `📅 ${day(b.checkOut, lang)}`, `⏰ ${at(b.checkOutTime, lang)}`],
    [`🌙 *${hi ? 'कितने दिन रुकेंगे' : 'Stay'}*`, nights > 0 ? (hi ? `${nights} रात` : `${nights} night${nights === 1 ? '' : 's'}`) : hi ? 'सिर्फ़ दिन में, रात नहीं रुकेंगे' : 'Only the day, no night'],
    [`🎁 *${hi ? 'अलग से सुविधाएँ' : 'Extra amenities'}*`, ...(taken.length ? taken.map(extra) : [hi ? 'कुछ नहीं' : 'None'])],
    pay ? [`💰 *${hi ? 'मेहमान से पैसे लेने हैं' : 'Take this money from the guest'}*`, `👉 *₹${b.balance.toLocaleString('en-IN')}*`] : [`✅ *${hi ? 'पूरा पैसा मिल गया है' : 'Fully paid'}*`, hi ? 'मेहमान से कोई पैसा नहीं लेना है।' : 'Do not take any money from the guest.'],
    ]),
    pay && b.upiId ? [`📲 *${hi ? 'UPI से पैसे लेने के लिए' : 'UPI for payment'}*`, plain(b.upiId), ...(b.upiName ? [`${hi ? 'नाम' : 'Name'}: ${plain(b.upiName)}`] : [])] : null,
    pay && b.qr ? [`📷 *${hi ? 'QR कोड – खोलकर मेहमान को दिखाएँ' : 'QR code – open it and show the guest'}*`, b.qr] : null,
  ].filter(x => x !== null).map(x => x.join('\n')).join('\n\n')
}
