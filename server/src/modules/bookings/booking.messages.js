// The texts sent to the guest: WhatsApp message, email (subject, plain text, HTML) and the page where the admin sees them first.
// What is not true for a booking is left out: no ID link or balance for a cancelled booking or a no-show.
import fs from 'node:fs'
import { extraCost, extrasTotal, taken } from '../../utils/extras.js'
import { DEMO_DETAILS } from '../../utils/strictRules.js'
import { rupees, clock, shortTitle } from './booking.pdf.js'

const TEAM = "Basera Stay's"
export const LOGO = new URL('../../../assets/logo.png', import.meta.url)
const fmt = (d, o) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'UTC', ...o })
const short = d => fmt(d, { month: 'short', year: 'numeric' }), long = d => fmt(d, { month: 'long', year: 'numeric' })
/** "24–30 Dec 2026", "28 Nov – 2 Dec 2026", "30 Dec 2026 – 2 Jan 2027", one day: "24 Dec 2026" */
export const dateRange = (a, b) => (a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${short(b)}` : `${a.slice(0, 4) === b.slice(0, 4) ? fmt(a, { month: 'short' }) : short(a)} – ${short(b)}`)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** The money of a booking, line by line; the last line is what is left to pay */
export const priceLines = b => {
  if (b.platform && !b.total) return [] // a calendar link does not say the amount
  const x = taken(b.extras), later = b.payments ?? [], toPay = b.platform ? 'Final Amount to be Paid' : 'Remaining Balance'
  if (b.platform && b.balance > 0 && !x.length && !later.length && !b.tokenAmount) return [[toPay, rupees(b.balance)]] // all of it is paid at the property: one line says it
  return [
    [b.platform ? 'Final Amount' : 'Booking Amount', rupees(b.finalAmount)],
    ...x.map(e => [`Extra Amenities – ${e.name}${e.qty > 1 ? ` × ${e.qty}` : ''}`, rupees(extraCost(e))]),
    ...(x.length ? [['Total Amount', rupees(b.finalAmount + extrasTotal(b.extras))]] : []),
    ...(b.tokenAmount > 0 ? [[b.platform ? `Paid on ${b.platform}` : 'Token Amount Received', rupees(b.tokenAmount)]] : []),
    ...later.map(p => [`Payment Received (${short(p.date)}, ${p.mode})`, rupees(p.amount)]),
    b.balance > 0 ? [toPay, rupees(b.balance)] : ['Payment', 'Paid in full'],
  ]
}

// emails: tables and inline styles, the only layout every mail program understands
const P = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:#262626', H = 'margin:0 0 10px;font-size:17px;line-height:1.4;color:#1f3d2b'
const button = (href, label, bg) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 26px"><tr><td bgcolor="${bg}" style="border-radius:8px"><a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${label}</a></td></tr></table>`
const qrImage = (src, left) => (src ? `<p style="${P}">Scan this QR code with any UPI app and pay <b>${left}</b>:</p><p style="${P}"><img src="${esc(src)}" width="240" alt="QR code for payment" style="display:block;max-width:100%;height:auto;border:1px solid #e4dccf"></p>` : '')
const table = (l, width = 42) => `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 24px;border-top:1px solid #e4dccf">${l.map(([k, v]) => `<tr><td style="padding:11px 12px 11px 0;border-bottom:1px solid #e4dccf;font-size:15px;color:#5f5546;width:${width}%">${esc(k)}</td><td style="padding:11px 0;border-bottom:1px solid #e4dccf;font-size:16px;font-weight:bold;color:${k === 'Remaining Balance' || k === 'Final Amount to be Paid' ? '#a3352a' : '#262626'}">${esc(v)}</td></tr>`).join('')}</table>`

const real = (x, k) => { const s = String(x?.[k] ?? '').trim(); return s === DEMO_DETAILS[k] ? '' : s }
/** Caretaker, Wi-Fi and speaker for the WhatsApp message: what the booking says (as in its PDF), else its property. Empty and demo details are left out */
export function stayLines(b, p) {
  const keeper = [b, p].find(x => real(x, 'caretakerPhone')), wifi = [b, p].find(x => real(x, 'wifiName')), speaker = String(p?.stayInfo?.speaker ?? '').trim()
  return [
    ...(keeper ? [`📞 Caretaker: ${[real(keeper, 'caretakerName'), real(keeper, 'caretakerPhone')].filter(Boolean).join(' – ')}`] : []),
    ...(wifi ? [`📶 Wi-Fi Name: ${real(wifi, 'wifiName')}`, ...(real(wifi, 'wifiPassword') ? [`🔑 Wi-Fi Password: ${real(wifi, 'wifiPassword')}`] : [])] : []),
    ...(speaker ? [`🔊 Speaker Name: ${speaker}`] : []),
  ]
}

/** links: { pdf, ids, map, pay }; ids = '' when guests cannot upload any more, map = '' when the place is not known,
 *  pay = '' without a UPI ID; upi = that UPI ID; qr = address of the QR picture or ''; stay = stayLines() */
export function bookingMessages(b, links) {
  const off = b.status === 'cancelled', gone = b.noShowKept != null, open = !off && !gone, name = shortTitle(b.propertyTitle)
  const state = off ? 'Booking Cancelled' : gone ? 'Booking Details' : 'Booking Confirmed'
  const money = open ? priceLines(b) : [], ids = open && links.ids, map = open && links.map
  const pay = open && b.balance > 0 && links.pay // nothing left to pay: no button

  const whatsapp = [
    `${off ? '❌' : gone ? '📋' : '🎉'} *${state} – ${TEAM}*`, '', `Hello ${b.guestName},`, '',
    off ? `Your booking at *${b.propertyTitle}* has been cancelled.` : gone ? `Here are the details of your booking at *${b.propertyTitle}*.` : `Your booking at *${b.propertyTitle}* is confirmed!`, '',
    '📋 *Booking Details*', `• Booking ID: *${b.ref}*`, ...(b.platform && b.reference ? [`• ${b.platform} Booking: ${b.reference}`] : []), `• Check-in: ${short(b.checkIn)}, ${clock(b.checkInTime)}`, `• Check-out: ${short(b.checkOut)}, ${clock(b.checkOutTime)}`, '',
    ...(money.length ? ['💰 *Price Breakdown:*', ...money.map(([k, v], i) => `• ${k}: ${i === money.length - 1 ? `*${v}*` : v}`), ''] : []),
    ...(map ? ['📍 *Open in Google Maps*', map, ''] : []),
    ...(pay ? [`💳 *Make Payment – ${rupees(b.balance)}*`, pay, ...(links.upi ? [`UPI: ${links.upi}`] : []), ''] : []),
    '📄 *Booking PDF*', links.pdf, '',
    ...(ids ? ['🆔 *Upload Guest IDs (Mandatory)*', ids, 'Every guest must upload a valid photo ID before check-in. Please share this link with all group members.', ''] : []),
    ...(open && links.stay?.length ? ['🏡 *At the Property*', ...links.stay, ''] : []),
    ...(open ? ['We look forward to hosting you! 😊', ''] : []), `Team ${TEAM}`,
  ].join('\n')

  const subject = `${state} – ${name} | ${dateRange(b.checkIn, b.checkOut)} | ${b.ref}`
  const intro = off ? `Your booking at ${b.propertyTitle} has been cancelled.` : gone ? `Here are the details of your booking at ${b.propertyTitle}.` : `We are pleased to confirm your booking at ${b.propertyTitle}.`
  const rows = [['Booking ID', b.ref], ...(b.platform && b.reference ? [[`${b.platform} booking`, b.reference]] : []), ['Check-in', `${long(b.checkIn)}, ${clock(b.checkInTime)}`], ['Check-out', `${long(b.checkOut)}, ${clock(b.checkOutTime)}`]]
  const idText = 'All guests are required to upload a valid photo ID before check-in. Kindly share the link below with all members of your group and ensure everyone completes the submission process before arrival.'
  const bye = open ? `Thank you for choosing ${TEAM}. We look forward to welcoming you and making your stay a memorable one!` : `Thank you for choosing ${TEAM}.`
  const pdfName = `Booking ${open ? 'Confirmation' : 'Details'}`
  const text = [
    `Dear ${b.guestName},`, '', `Greetings from ${TEAM}!`, '', intro, '', 'Booking Details', ...rows.map(([k, v]) => `• ${k}: ${v}`), '', ...(money.length ? ['Price Breakdown', ...money.map(([k, v]) => `• ${k}: ${v}`), ''] : []), ...(map ? ['Location:', map, ''] : []), ...(pay ? ['Make Payment:', pay, ...(links.upi ? [`UPI: ${links.upi}`] : []), ''] : []), `${pdfName} (PDF):`, links.pdf, '',
    ...(ids ? ['Important – Guest ID Submission', idText, ids, ''] : []), bye, '', 'Warm regards,', `Team ${TEAM}`, name,
  ].join('\n')

  const body = `<p style="${P}">Dear ${esc(b.guestName)},</p>
<p style="${P}">Greetings from ${esc(TEAM)}!</p>
<p style="${P};margin-bottom:24px">${esc(intro).replace(esc(b.propertyTitle), () => `<b>${esc(b.propertyTitle)}</b>`)}</p>
<h2 style="${H}">Booking Details</h2>
${table(rows)}
${money.length ? `<h2 style="${H}">Price Breakdown</h2>${table(money, 60)}` : ''}
${map ? button(map, 'Open Location in Google Maps', '#1e4e8c') : ''}
${pay ? button(pay, 'Make Payment', '#0f6b45') : ''}
${pay ? qrImage(links.qr, rupees(b.balance)) : ''}
${button(links.pdf, `View / Download ${pdfName}`, '#1f3d2b')}
${ids ? `<h2 style="${H}">Important – Guest ID Submission</h2><p style="${P}">${idText}</p>${button(ids, 'Submit Guest IDs', '#8a6720')}` : ''}
<p style="${P}">${esc(bye)}</p>
<p style="${P};margin-bottom:0">Warm regards,<br><b>Team ${esc(TEAM)}</b><br>${esc(name)}</p>`
  return { whatsapp, email: { subject, text, body } }
}

/** Email that reminds to pay what is left (WhatsApp: lib/guestMessage.ts). to: { pay: link of the payment page ('' = it does not work any more), upiId, upiName, qr: full address of the owner's QR picture or '' } */
export function reminderMessages(b, to) {
  const left = rupees(b.balance), money = priceLines(b), upi = to.upiId ? `${to.upiId}${to.upiName ? ` (${to.upiName})` : ''}` : ''
  const stay = [['Booking ID', b.ref], ['Check-in', `${short(b.checkIn)}, ${clock(b.checkInTime)}`], ['Check-out', `${short(b.checkOut)}, ${clock(b.checkOutTime)}`]]
  const after = upi || to.qr ? 'After you pay, please send us the payment screenshot. If you have already paid, please share the screenshot and ignore this reminder.' : 'Please reply to this message and we will tell you how to pay. If you have already paid, please ignore this reminder.'
  const intro = `This is a friendly reminder that ${left} is left to pay for your booking at ${b.propertyTitle}.`
  const text = [`Dear ${b.guestName},`, '', intro, '', ...stay.map(([k, v]) => `• ${k}: ${v}`), '', 'Payment Details', ...money.map(([k, v]) => `• ${k}: ${v}`), '', ...(upi || to.pay ? ['Make Payment:', ...(to.pay ? [to.pay] : []), ...(upi ? [`UPI: ${upi}`] : []), ''] : []), after, '', 'Warm regards,', `Team ${TEAM}`].join('\n')
  const body = `<p style="${P}">Dear ${esc(b.guestName)},</p>
<p style="${P};margin-bottom:24px">${esc(intro)}</p>
<h2 style="${H}">Payment Details</h2>
${table([...stay, ...money], 50)}
${to.pay ? button(to.pay, `Pay ${left}`, '#0f6b45') : ''}
${qrImage(to.qr, left)}
${upi ? `<p style="${P}">UPI: <b>${esc(upi)}</b></p>` : ''}
<p style="${P}">${after}</p>
<p style="${P};margin-bottom:0">Warm regards,<br><b>Team ${esc(TEAM)}</b></p>`
  return { email: { subject: `Payment Reminder – ${left} left to pay | ${shortTitle(b.propertyTitle)} | ${b.ref}`, text, body } }
}

/** Email to a guest of another site (Airbnb…): the stay and how to get there. Nothing about money, and no check-in time: that is agreed on the site.
 *  add: { rules, note } the admin chose and wrote for this one email */
export function platformMessages(b, p, map, { rules = [], note: extra = '' } = {}) {
  const name = shortTitle(b.propertyTitle), info = p?.stayInfo ?? {}, phone = real(p, 'caretakerPhone'), wifi = real(p, 'wifiName')
  // a calendar link gives only the dates: the name is then one made here
  const guest = b.extProvider && (b.guestName === `${b.platform} guest` || b.guestName.startsWith(`${b.platform} (dates `)) ? 'Guest' : b.guestName
  const filled = l => l.filter(([, v]) => v)
  const stay = filled([['Property', b.propertyTitle], ['Room', b.room && `${b.room}${b.rooms > 1 ? ` × ${b.rooms}` : ''}`], ['Check-in', long(b.checkIn)], ['Check-out', long(b.checkOut)], ['Guests', b.guests ? String(b.guests) : ''], [`${b.platform} booking number`, b.reference]])
  const place = filled([['Address', (info.address || p?.mapQuery || p?.location || '').trim()], ['Caretaker', phone && [real(p, 'caretakerName'), phone].filter(Boolean).join(', ')], ['Wi-Fi name', wifi], ['Wi-Fi password', wifi && real(p, 'wifiPassword')], ['Bluetooth speaker', (info.speaker ?? '').trim()]])
  const note = [(info.note ?? '').trim(), extra.trim()].filter(Boolean).join('\n\n'), intro = `Here are the details for your stay at ${b.propertyTitle}, booked on ${b.platform}.`, times = `For check-in and check-out times, please see your booking on ${b.platform}.`
  const bye = 'We look forward to welcoming you. For any help during your stay, just reply to this email.'
  const text = [`Dear ${guest},`, '', intro, '', 'Your Stay', ...stay.map(([k, v]) => `• ${k}: ${v}`), times, '', ...(place.length ? ['At the Property', ...place.map(([k, v]) => `• ${k}: ${v}`), ''] : []), ...(map ? ['Location:', map, ''] : []), ...(rules.length ? ['Rules', ...rules.map(r => `• ${r}`), ''] : []), ...(note ? ['Please Note', note, ''] : []), bye, '', 'Warm regards,', `Team ${TEAM}`].join('\n')
  const body = `<p style="${P}">Dear ${esc(guest)},</p>
<p style="${P};margin-bottom:24px">${esc(intro)}</p>
<h2 style="${H}">Your Stay</h2>
${table(stay)}
<p style="${P}">${esc(times)}</p>
${place.length ? `<h2 style="${H}">At the Property</h2>${table(place)}` : ''}
${map ? button(map, 'Open Location in Google Maps', '#1e4e8c') : ''}
${rules.length ? `<h2 style="${H}">Rules</h2><ul style="margin:0 0 24px;padding:0 0 0 20px;font-size:16px;line-height:1.6;color:#262626">${rules.map(r => `<li style="margin:0 0 6px">${esc(r)}</li>`).join('')}</ul>` : ''}
${note ? `<h2 style="${H}">Please Note</h2><p style="${P}">${esc(note).replace(/\n/g, '<br>')}</p>` : ''}
<p style="${P}">${esc(bye)}</p>
<p style="${P};margin-bottom:0">Warm regards,<br><b>Team ${esc(TEAM)}</b></p>`
  return { email: { subject: `Your stay at ${name} | ${dateRange(b.checkIn, b.checkOut)}`, text, body } }
}

/** The whole email; logo: "cid:logo" in a real email (sent along), the picture itself on the preview page */
export const emailHtml = (body, logo = 'cid:logo') => `<div style="background:#f5f1ea;padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><table role="presentation" align="center" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px"><tr><td style="padding:26px 28px 0"><img src="${logo}" width="104" alt="${esc(TEAM)}" style="display:block;border:0"></td></tr><tr><td style="padding:22px 28px 30px">${body}</td></tr></table></div>`

const logoData = `data:image/png;base64,${fs.readFileSync(LOGO).toString('base64')}`
/** Page that shows the message the way the guest gets it. kind: "whatsapp" | "email"; base '' = there is only this email, without PDF */
export function previewPage(b, m, kind, base) {
  const wa = esc(m.whatsapp ?? '').replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noreferrer">${u}</a>`)
  const tab = (k, label, href) => `<a href="${href}"${k === kind ? ' aria-current="page"' : ''}>${label}</a>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${kind === 'email' ? 'Email' : 'WhatsApp message'} ${esc(b.ref)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#e9e4da;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#262626}
header{background:#1f3d2b;color:#fff;padding:14px 16px}header>div{max-width:680px;margin:auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 20px}h1{margin:0;font-size:17px}
nav{display:flex;gap:6px}nav a{color:#fff;text-decoration:none;font-size:15px;padding:9px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.4)}nav a[aria-current]{background:#fff;color:#1f3d2b;font-weight:700}a:focus-visible{outline:3px solid #e3b95b;outline-offset:2px}
main{max-width:680px;margin:0 auto;padding:22px 12px 40px}
.chat{max-width:440px;margin:auto;border-radius:16px;overflow:hidden;background:#efe7dc;border:1px solid #d3c9b8}.chat h2{margin:0;padding:14px 18px;background:#075e54;color:#fff;font-size:16px}.chat h2 small{display:block;font-weight:400;font-size:14px}
.msg{margin:18px 14px 22px 34px;padding:11px 13px;background:#d9fdd3;border-radius:12px 2px 12px 12px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15.5px}.msg a{color:#0b5cad}
.mail{background:#fff;border:1px solid #d3c9b8;border-radius:16px;overflow:hidden}.mail dl{margin:0;padding:16px 18px;display:grid;grid-template-columns:auto 1fr;gap:6px 16px;font-size:15px}dt{color:#5f5546}dd{margin:0;overflow-wrap:anywhere}dd.s{font-weight:700}
</style></head><body><header><div><h1>This is what ${esc(b.guestName)} gets</h1>${base ? `<nav aria-label="Choose">${tab('whatsapp', 'WhatsApp', `${base}/message/whatsapp`)}${tab('email', 'Email', `${base}/message/email`)}${tab('pdf', 'PDF', `${base}/pdf`)}</nav>` : ''}</div></header><main>${kind === 'email'
    ? `<div class="mail"><dl><dt>To</dt><dd>${esc(b.email || 'No email address in this booking')}</dd>${b.moreEmails?.length ? `<dt>Cc</dt><dd>${esc(b.moreEmails.join(', '))}</dd>` : ''}<dt>Subject</dt><dd class="s">${esc(m.email.subject)}</dd>${base ? `<dt>Attached</dt><dd>Basera-Booking-${esc(b.ref)}.pdf</dd>` : ''}</dl>${emailHtml(m.email.body.replace(/<a /g, '<a target="_blank" rel="noreferrer" '), logoData)}</div>`
    : `<div class="chat"><h2>${esc(b.guestName)}<small>${esc(b.phone)}</small></h2><div class="msg">${wa}</div></div>`}</main></body></html>`
}
