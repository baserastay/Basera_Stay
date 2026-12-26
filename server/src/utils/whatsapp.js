// WhatsApp alert to the owner for each new enquiry, through CallMeBot (free).
// Set WHATSAPP_NOTIFY_PHONE (e.g. +919876543210) and CALLMEBOT_APIKEY in server/.env; without them it does nothing.
import { breaker } from './breaker.js'
import { enqueue, queueOn } from './jobs.js'

const callMeBot = breaker('CallMeBot')
const isOn = () => !!(process.env.WHATSAPP_NOTIFY_PHONE && process.env.CALLMEBOT_APIKEY)
/** Never throws and is not waited for: a failed alert must not break the enquiry. The worker sends it (tried 4 times). */
export function notifyWhatsApp(enq) {
  if (!isOn()) return
  const p = queueOn() ? enqueue('owner-alert', { enquiryId: enq.id }) : sendOwnerAlert(enq)
  p.catch(e => console.warn('WhatsApp alert failed:', e.message))
}
export async function sendOwnerAlert(enq) {
  await sendOwnerText([
    '*New enquiry - Basera Stays*',
    `Name: ${enq.name ?? '-'}`,
    enq.phone && `Phone: ${enq.phone}`,
    enq.email && `Email: ${enq.email}`,
    enq.propertyTitle && `Property: ${enq.propertyTitle}`,
    enq.guests && `Guests: ${enq.guests}`,
    enq.checkIn && `Check-in: ${String(enq.checkIn).slice(0, 10)}`,
    enq.checkOut && `Check-out: ${String(enq.checkOut).slice(0, 10)}`,
    enq.message && `Message: ${enq.message}`,
    `Source: ${enq.source ?? '-'}`,
  ].filter(Boolean).join('\n'))
}
export async function sendOwnerText(text) {
  const phone = process.env.WHATSAPP_NOTIFY_PHONE
  const apikey = process.env.CALLMEBOT_APIKEY
  if (!phone || !apikey) return
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`
  await callMeBot(async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw Object.assign(new Error(`CallMeBot answered ${r.status}`), { status: r.status })
  })
}
