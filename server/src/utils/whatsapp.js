// WhatsApp alert to the owner for each new enquiry, through CallMeBot (free).
// Set WHATSAPP_NOTIFY_PHONE (e.g. +919876543210) and CALLMEBOT_APIKEY in server/.env; without them it does nothing.
// Never throws: a failed alert must not break the enquiry.
export async function notifyWhatsApp(enq) {
  const phone = process.env.WHATSAPP_NOTIFY_PHONE
  const apikey = process.env.CALLMEBOT_APIKEY
  if (!phone || !apikey) return
  const text = [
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
  ].filter(Boolean).join('\n')
  try {
    const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) console.warn('WhatsApp alert failed:', res.status)
  } catch (e) { console.warn('WhatsApp alert failed:', e.message) }
}
