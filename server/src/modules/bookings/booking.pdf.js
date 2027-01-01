// The booking confirmation PDF sent to the guest. Farms (code FM…) get the "cards", Airbnb places (AB…) the "ticket", hotels the "bill".
// Font: Mukta (has ₹ and Hindi letters). Every part may grow (long names, many rules, Hindi): it moves to a new page when needed.
import { ruleKey } from '../../utils/strictRules.js'
import { extraCost, offered, taken } from '../../utils/extras.js'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'

const font = f => createRequire(import.meta.url).resolve(`@expo-google-fonts/mukta/${f}`)
const FONTS = { r: '400Regular/Mukta_400Regular.ttf', m: '600SemiBold/Mukta_600SemiBold.ttf', b: '700Bold/Mukta_700Bold.ttf', x: '800ExtraBold/Mukta_800ExtraBold.ttf' }
const LOGO = fileURLToPath(new URL('../../../assets/logo.png', import.meta.url))
const GREEN = '#1f3d2b', GOLD = '#a8812f', INK = '#262626', SOFT = '#5f5546', RED = '#a3352a', PAID = '#1f6b3b', BLACK = '#111'

/** Hotels (code HL…) have one number; other places tell day visitors from people staying the night */
export const peopleRows = b => (!b.visitors ? [] : b.propertyCode?.startsWith('HL') ? [['Number of people', b.visitors]] : [['People coming', b.visitors], ['People staying', b.staying || 'Day visit']])
export const rupees = n => `₹${Number(n || 0).toLocaleString('en-IN')}`
export const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const clock = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

/** fixed rules, then the property's own; a rule that is in both lists only once */
export const printedRules = b => [...b.rules, ...(b.propertyRules ?? [])].filter((r, i, a) => a.findIndex(x => ruleKey(x) === ruleKey(r)) === i)

const nightsText = b => { const n = Math.round((Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 86_400_000); return n > 0 ? `${n} night${n === 1 ? '' : 's'}` : 'Day visit' }
/** the logo already says whose unit it is */
export const shortTitle = t => t.replace(/\s*[–—-]\s*a unit of basera stay.?s\s*$/i, '') || t
const price = x => (/^\d+$/.test(x.price) ? rupees(x.price) : x.price || 'On request')
// only the last 4 digits: this file is forwarded around on WhatsApp
const idType = b => b.idType || 'Aadhaar' // older bookings always had Aadhaar
const idNumber = b => (!b.aadhaar ? '' : idType(b) === 'Aadhaar' ? `XXXX XXXX ${b.aadhaar.slice(-4)}` : `${'X'.repeat(Math.max(4, b.aadhaar.length - 4))}${b.aadhaar.slice(-Math.min(4, b.aadhaar.length >> 1))}`)
const telLink = p => (/^\+?[\d\s-]{10,17}$/.test(p ?? '') ? `tel:${p.replace(/[\s-]/g, '')}` : undefined)

/** Drawing tools. y is always the top of the letters. A "block" is { h, draw(x, y) }: measured first, drawn when its place is known */
function tools(doc, { margin: M, top, paint }) {
  const W = doc.page.width, H = doc.page.height, I = W - 2 * M, BOTTOM = H - 44
  const opt = o => ({ width: o.w, align: o.a, lineGap: (o.s ?? 11) * -0.28 + (o.g ?? 0), ...(o.w === undefined && { lineBreak: false }) })
  const high = (t, o = {}) => doc.font(o.f ?? 'r').fontSize(o.s ?? 11).heightOfString(t, opt(o)) - (o.s ?? 11) * 0.23
  const text = (t, x, y, o = {}) => {
    const h = high(t, o)
    doc.fillColor(o.c ?? INK).text(t, x, y - (o.s ?? 11) * 0.28, { ...opt(o), ...(o.link && { link: o.link }) })
    return y + h
  }
  const line = (x1, y1, x2, y2, c = '#ddd', w = 0.8) => doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(w).strokeColor(c).stroke()
  const box = (x, y, w, h, c, r = 0) => doc.roundedRect(x, y, w, h, r).fill(c)
  /** the largest size (s … min) at which the text fits in one line */
  const fit = (t, o, min) => { let s = o.s; while (s > min && doc.font(o.f).fontSize(s).widthOfString(t) > o.w) s -= 0.5; return { ...o, s } }
  const newPage = () => { doc.addPage(); paint?.(); return top }

  const para = (t, w, o = {}) => ({ h: high(t, { ...o, w }) + (o.gap ?? 6), draw: (x, y) => text(t, x, y, { ...o, w }) })
  const heading = (t, w, o) => ({ ...para(t, w, { f: 'b', s: 13, gap: 9, ...o }), head: true })
  const pair = (k, v, w, { kw = 74, right, link, c } = {}) => {
    const l = { w: right ? w - 96 : kw - 8, c: SOFT }, r = { f: 'm', c, link, w: right ? 88 : w - kw, a: right && 'right' }
    return { h: Math.max(high(k, l), high(v, r)) + 7, draw: (x, y) => { text(k, x, y, l); text(v, right ? x + w - 88 : x + kw, y, r) } }
  }
  const rule = (t, i, w, c) => ({ h: high(t, { w: w - 20, g: 1 }) + 6, draw: (x, y) => { text(`${i + 1}.`, x, y, { f: 'b', c }); text(t, x + 20, y, { w: w - 20, g: 1 }) } })
  const total = l => l.reduce((n, b) => n + b.h, 0)
  const stack = (l, x, y) => { for (const b of l) { b.draw(x, y); y += b.h } return y }
  /** draws block after block, on new pages when needed; a heading never stays alone at the end of a page */
  const flow = (l, x, y) => { l.forEach((b, i) => { if (y + b.h + (b.head && l[i + 1] ? Math.min(l[i + 1].h, 200) : 0) > BOTTOM) y = newPage(); b.draw(x, y); y += b.h }); return y }
  return { doc, W, H, M, I, BOTTOM, high, text, line, box, fit, newPage, para, heading, pair, rule, total, stack, flow }
}

/** the parts both designs have, as lists of blocks for a given width */
function parts(t, b, { place, headColor, ruleColor }) {
  const h = (s, w) => t.heading(s, w, { c: headColor }), list = (s, w, l) => (l.length ? [h(s, w), ...l] : [])
  return {
    rules: w => list('Property rules', w, printedRules(b).map((r, i) => t.rule(r, i, w, ruleColor))),
    // what the guest takes is in the bill; the rest is only a price list
    billed: w => (b.extrasAmount ? list('Your bill', w, [['Final amount', rupees(b.finalAmount)], ...taken(b.extras).map(x => [extraName(x), rupees(extraCost(x))]), ['Total', rupees(due(b))]].map(([k, v]) => t.pair(k, v, w, { right: true }))) : []),
    extras: w => list(b.extrasAmount ? 'Other extras (charged separately)' : 'Extra amenities (charged separately)', w, offered(b.extras).map(x => t.pair([x.name || 'Extra', x.time].filter(Boolean).join(', '), price(x), w, { right: true }))),
    place: w => list(place, w, [['Caretaker', b.caretakerName], ['Call', b.caretakerPhone, telLink(b.caretakerPhone)], ['Wi-Fi', b.wifiName], ['Password', b.wifiPassword]].filter(x => x[1]).map(([k, v, link]) => t.pair(k, v, w, { link }))),
    notes: w => (b.notes ? [h('Additional information', w), ...b.notes.split('\n').filter(x => x.trim()).map(n => t.para(n, w, { g: 1 }))] : []),
  }
}
const MAP = 'Open in Google Maps'
/** a button that opens a link */
const UPLOAD = 'Upload Guest IDs', DARKGOLD = '#8a6720', BLUE = '#1e4e8c', MAP_W = 142, MAP_H = 22 // the map button; blue as in the email
const button = (doc, t, label, link, x, y, w, h, bg, c = '#fff', s = 12.5) => { t.box(x, y, w, h, bg, 7); t.text(label, x, y + h / 2 - s * 0.48, { f: 'b', s, c, w, a: 'center' }); doc.link(x, y, w, h, link) }
const due = b => b.finalAmount + (b.extrasAmount ?? 0)
const received = b => due(b) - b.balance
/** the amount the guest still pays; a booking of another site says it as its guest knows it. Commission is never in the PDF */
const leftLabel = b => (b.platform ? 'Final amount to be paid' : 'Remaining balance')
const extraName = x => [x.name, x.time].filter(Boolean).join(', ') + (x.qty > 1 ? ` (${price(x)} × ${x.qty})` : '')

// ---- farms: a white card for each part, one detail in each row ----
function cards(doc, b, { idLink, place, mapUrl, pay, off, gone }) {
  const HEAD = 84, GAP = 8, P = 14, S = 10.5, PAD = 10, PALE = off ? '#f6dcd8' : '#d5e3d9', TINT = '#dcebe0', open = !off && !gone
  const paint = () => doc.rect(0, 0, doc.page.width, doc.page.height).fill('#eaf1ec')
  const t = tools(doc, { margin: 42, top: 30, paint }), { M, I, text, line, box, high } = t, w = I - 2 * P
  paint(); box(0, 0, t.W, HEAD, off ? RED : GREEN); box(M, 12, 74, 60, '#fff', 8); doc.image(LOGO, M + 6, 16, { height: 51 })
  text(off ? 'Booking cancelled' : gone ? 'Booking details' : 'Booking confirmed', M + 90, 24, { f: 'b', s: 21, c: '#fff' }); text(`Booked on ${day(b.bookingDate)}`, M + 90, 51, { c: PALE })
  text('Booking ID', M, 24, { w: I, a: 'right', c: PALE }); text(b.ref, M, 41, { w: I, a: 'right', f: 'b', s: 16, c: '#fff' })

  // rows: { h, draw(y), plain: no line above }
  /** name on the left, value on the right; vw = width of the value */
  const row = (k, v, { vw = 330, f = 'm', c, link, bold, big } = {}) => {
    const l = { s: S, w: w - vw - 12, f: bold ? 'b' : 'r', c: bold ? INK : SOFT }, o = { s: big ? 15 : S, w: vw, f, c, link, a: 'right' }, h = Math.max(high(k, l), high(v, o)) + PAD
    return { h, plain: big, draw: y => { if (big) box(M + 6, y + 1, I - 12, h - 1, TINT, 5); text(k, M + P, y + PAD / 2 + (big ? 3 : 0), l); text(v, M + P + w - vw, y + PAD / 2, o) } }
  }
  const money = (k, v, o) => row(k, v, { vw: 110, ...o }), para = (v, o) => ({ h: high(v, { s: S, w, ...o }) + PAD, plain: true, draw: y => text(v, M + P, y + PAD / 2, { s: S, w, ...o }) })
  const rule = (v, i) => ({ h: high(v, { s: S, w: w - 24 }) + PAD, plain: true, draw: y => { text(`${i + 1}.`, M + P, y + PAD / 2, { s: S, f: 'b', c: GREEN }); text(v, M + P + 24, y + PAD / 2, { s: S, w: w - 24 }) } })
  const filled = l => l.filter(x => x[1]).map(x => row(...x))

  let y = HEAD + GAP + 2; const TITLE = 26, END = 6, sum = l => l.reduce((n, x) => n + x.h, 0)
  /** a card stays in one piece; only one that is longer than a page goes on in another card on the next page */
  const card = (title, l) => {
    for (let more = false; l.length; more = true) {
      if (y > 30 && y + TITLE + sum(l) + END > t.BOTTOM && (TITLE + sum(l) + END <= t.BOTTOM - 30 || y + TITLE + l[0].h + END > t.BOTTOM)) y = t.newPage()
      let n = 1, h = l[0].h; while (n < l.length && y + TITLE + h + l[n].h + END <= t.BOTTOM) h += l[n++].h
      box(M, y, I, TITLE + h + END, '#fff', 9); text(more ? `${title} (continued)` : title, M + P, y + 10, { f: 'b', s: 12.5, c: GREEN, w }); let yy = y + TITLE
      l.slice(0, n).forEach((x, i) => { if (i && !x.plain) line(M + P, yy, M + P + w, yy, '#dfe8e1', 0.7); x.draw(yy); yy += x.h })
      y += TITLE + h + END + GAP; l = l.slice(n); if (l.length) y = t.newPage()
    }
  }
  const directions = { h: 36, draw: y => { text('Directions', M + P, y + 13, { s: S, c: SOFT }); button(doc, t, MAP, mapUrl, M + P + w - 170, y + 5, 170, 27, BLUE, '#fff', 11.5) } }
  card('Guest details', filled([['Guest name', b.guestName], ['Mobile number', b.phone], ['Email', b.email], [`${idType(b)} number`, idNumber(b)]]))
  card('Property', [...filled([['Property name', `${shortTitle(b.propertyTitle)}${b.propertyCode ? ` (${b.propertyCode})` : ''}`], ['Location', place]]), ...(mapUrl && open ? [directions] : [])])
  card('Stay', filled([['Check-in', `${day(b.checkIn)}, ${clock(b.checkInTime)}`], ['Check-out', `${day(b.checkOut)}, ${clock(b.checkOutTime)}`], ['Total stay', nightsText(b)], ...peopleRows(b).map(([k, v]) => [k, String(v)])]))
  card('Payment', [
    money(b.platform ? 'Final amount' : 'Booking amount', rupees(b.finalAmount)), ...(b.extrasAmount ? [...taken(b.extras).map(x => money(extraName(x), rupees(extraCost(x)))), money('Total amount', rupees(due(b)), { f: 'b', bold: true })] : []),
    ...(b.tokenAmount ? [money(b.platform ? `Paid on ${b.platform}` : `Token received, ${day(b.bookingDate)}`, `− ${rupees(b.tokenAmount)}`)] : []), ...(b.payments ?? []).map(p => money(`Payment received (${p.mode}), ${day(p.date)}`, `− ${rupees(p.amount)}`)),
    // a cancelled booking or a no-show: nothing is asked for any more
    (v => money(open ? (b.balance ? leftLabel(b) : 'Payment') : 'Total received', v, { bold: true, big: true, f: 'x', c: open && b.balance ? RED : PAID }))(open ? (b.balance ? rupees(b.balance) : 'Paid in full') : rupees(received(b))),
    ...(pay ? [{ h: 44, plain: true, draw: y => { text('UPI', M + P, y + 12, { s: S, c: SOFT }); text(pay.upi || 'Scan the QR code on the payment page', M + P, y + 26, { s: S, f: 'm', w: w - 190 }); button(doc, t, 'Make Payment', pay.link, M + P + w - 170, y + 9, 170, 30, '#0f6b45') } }] : []),
  ])
  card(b.extrasAmount ? 'Other extras (charged separately)' : 'Extra amenities (charged separately)', offered(b.extras).map(x => money([x.name || 'Extra', x.time].filter(Boolean).join(', '), price(x))))
  card('At the property', filled([['Caretaker', b.caretakerName], ['Caretaker number', b.caretakerPhone, { link: telLink(b.caretakerPhone) }], ['Wi-Fi name', b.wifiName], ['Wi-Fi password', b.wifiPassword]]))
  card('Property rules', printedRules(b).map(rule))
  card('Additional information', (b.notes ?? '').split('\n').filter(x => x.trim()).map(x => para(x)))
  if (open) card('ID verification for all guests', [para('Every guest must upload a government photo ID before check-in. Share this link with your group:'),
    { h: 38, plain: true, draw: y => button(doc, t, UPLOAD, idLink, M + P, y + 3, 200, 30, DARKGOLD) }, para(idLink, { f: 'm', s: 9.5, c: BLUE, link: idLink })])
  return SOFT
}

// ---- hotels: a clear bill ----
function bill(doc, b, { idLink, place, mapUrl, pay, off, gone }) {
  const t = tools(doc, { margin: 50, top: 50 }), { M, I, text, line, box, high } = t
  doc.image(LOGO, M, 34, { height: 66 })
  text(off ? 'Booking cancelled' : 'Booking confirmation', M, 44, { f: 'b', s: 21, c: off ? RED : BLACK, w: I, a: 'right' })
  text(b.ref, M, 72, { f: 'm', s: 13, w: I, a: 'right' }); text(`Booked on ${day(b.bookingDate)}`, M, 90, { c: SOFT, w: I, a: 'right' })
  line(M, 118, M + I, 118, BLACK, 1.6)

  let y = 134; const c = I / 3, cw = c - 16
  const col = (label, name, l, i) => {
    const x = M + i * c; text(label, x, y, { c: SOFT }); let e = text(name, x, y + 17, { f: 'b', s: 13, c: BLACK, w: cw }) + 6
    for (const v of l.filter(Boolean)) {
      if (v === MAP) { button(doc, t, MAP, mapUrl, x, e + 1, MAP_W, MAP_H, BLUE, '#fff', 11); e += MAP_H + 6 } else e = text(v, x, e, { w: cw }) + 5
    }
    return e
  }
  y = Math.max(col('Guest', b.guestName, [b.phone, b.email, idNumber(b) && `${idType(b)} ${idNumber(b)}`], 0), col('Property', `${shortTitle(b.propertyTitle)}${b.propertyCode ? ` (${b.propertyCode})` : ''}`, [place, mapUrl && !off && !gone && MAP], 1),
    col('Stay', nightsText(b), peopleRows(b).map(([k, v]) => `${k}: ${v}`), 2)) + 12

  doc.rect(M, y, I, 56).lineWidth(1).strokeColor('#bbb').stroke(); line(M + I / 2, y, M + I / 2, y + 56, '#bbb')
  ;[['Check-in', b.checkIn, b.checkInTime], ['Check-out', b.checkOut, b.checkOutTime]].forEach(([k, d, h], i) => { const x = M + 14 + i * I / 2, v = `${day(d)}, ${clock(h)}`; text(k, x, y + 11, { c: SOFT }); text(v, x, y + 29, t.fit(v, { f: 'b', s: 14, c: BLACK, w: I / 2 - 24 }, 10)) })
  y += 70

  const rows = [['Final amount', '', rupees(b.finalAmount)], ...(b.extrasAmount ? [...taken(b.extras).map(x => [extraName(x), '', `+ ${rupees(extraCost(x))}`]), ['Total to pay', '', rupees(due(b)), 'b']] : []), ...(b.platform && !b.tokenAmount ? [] : [[b.platform ? `Paid on ${b.platform}` : 'Token received', b.platform ? '' : day(b.bookingDate), `− ${rupees(b.tokenAmount)}`]]), ...(b.payments ?? []).map(p => [`Balance received (${p.mode})`, day(p.date), `− ${rupees(p.amount)}`])], tight = rows.length > 4, pad = tight ? 9 : 17 // many rows: closer together, so the bill stays on one page
  const head = () => { box(M, y, I, 24, '#ececec'); text('Payment', M + 12, y + 8, { f: 'b' }); text('Date', M + 270, y + 8, { f: 'b' }); text('Amount', M, y + 8, { f: 'b', w: I - 12, a: 'right' }); y += tight ? 31 : 34 }
  head()
  for (const [k, d, v, f = 'm'] of rows) {
    const ko = { w: d ? 250 : I - 130, ...(f === 'b' && { f }) }, h = Math.max(9, high(k, ko)) + pad // long names of extras take several lines
    if (y + h > t.BOTTOM) { y = t.newPage(); head() }
    text(k, M + 12, y, ko); text(d, M + 270, y); text(v, M, y, { f, w: I - 12, a: 'right' }); line(M, y + h - pad / 2, M + I, y + h - pad / 2); y += h
  }
  if (y + 50 > t.BOTTOM) y = t.newPage()
  const open = !off && !gone // a cancelled booking or a no-show: nothing is asked for any more
  text(open ? leftLabel(b) : 'Total received', M + 230, y + (b.platform ? 10 : 9), { f: 'b', s: b.platform ? 12 : 14, c: BLACK }); text(rupees(open ? b.balance : received(b)), M, y + 5, { f: 'x', s: 22, c: open && b.balance ? RED : PAID, w: I - 12, a: 'right' })
  if (pay) button(doc, t, 'Make Payment', pay.link, M, y + 2, 150, 28, '#0f6b45')
  y += 38; line(M + 230, y, M + I, y, BLACK, 1.6); y += tight ? 12 : 18

  // rules on the left, the rest on the right; when that does not fit: one below the other in full width
  const p = parts(t, b, { place: 'At the property', headColor: BLACK, ruleColor: BLACK }), left = I / 2 - 2, half = I - left - 18, gap = { h: 10, draw() {} }
  const right = w => [p.extras(w), p.place(w)].filter(l => l.length).flatMap((l, i) => (i ? [gap, ...l] : l))
  const short = b.notes && b.notes.length <= 200, L = p.rules(left), R = right(half)
  if (short) { const right = t.total(R) < t.total(L), l = right ? R : L; l.push(...(l.length ? [gap] : []), ...p.notes(right ? half : left)) } // below the shorter column
  let notes = p.notes(I)
  if (L.length && R.length && y + Math.max(t.total(L), t.total(R)) <= t.BOTTOM) { y = Math.max(t.stack(L, M, y), t.stack(R, M + left + 18, y)) + (tight ? 0 : 8); if (short) notes = [] }
  else for (const l of [right(I), p.rules(I)]) if (l.length) y = t.flow(l, M, y) + 10
  if (notes.length) y = t.flow(notes, M, y) + 8

  if (open) {
    const link = { f: 'm', s: 9.5, c: BLUE, link: idLink, w: I }, h = 71 + high(idLink, link), lead = tight ? 10 : 14
    if (y + lead + h > t.BOTTOM + 6) y = t.newPage(); else { line(M, y, M + I, y, '#bbb'); y += lead }
    text('ID verification for all guests', M, y, { f: 'b', s: 13, c: BLACK }); text('Every guest must upload a government photo ID before check-in. Share this link with your group:', M, y + 20, { w: I }); button(doc, t, UPLOAD, idLink, M, y + 38, 170, 26, DARKGOLD, '#fff', 12); text(idLink, M, y + 70, link)
  }
  return SOFT
}

// ---- Airbnb: a ticket ----
function ticket(doc, b, { idLink, place, mapUrl, pay, off, gone }) {
  const BG = '#dfe8df', paint = () => doc.rect(0, 0, doc.page.width, doc.page.height).fill(BG)
  const t = tools(doc, { margin: 34, top: 34, paint }), { M, I, text, line, box, fit } = t
  paint(); doc.image(LOGO, M, 22, { height: 56 })
  text(off ? 'This booking is cancelled' : 'Your stay is confirmed', M, 34, { f: 'x', s: 20, c: off ? RED : GREEN, w: I, a: 'right' }); text(`Booked on ${day(b.bookingDate)}`, M, 61, { c: SOFT, w: I, a: 'right' })

  const sw = 164, tear = M + I - sw, lx = M + 24, lw = I - sw - 48, title = shortTitle(b.propertyTitle), to = fit(title, { f: 'x', s: 24, c: GREEN, w: lw }, 16), name = { f: 'b', s: 14, w: 160 }
  // the map button beside the place when both fit in one line, else below it
  const map = mapUrl && !off && !gone, pw = place ? doc.font('r').fontSize(12).widthOfString(place) + 14 : 0, beside = pw + MAP_W <= lw, ph = place ? t.high(place, { s: 12, w: lw }) : 0
  const th1 = t.high(title, to), top = 88, py = top + 24 + th1 + (map && beside ? 11 : 8), mapY = beside ? py - 7 : py + ph + 8, dy = (place || map ? Math.max(py + ph, map ? mapY + MAP_H : 0) : py - 8) + 14, th = dy - top + 148 + Math.max(18, t.high(b.guestName, name)) + 10
  box(M, top, I, th, '#fff', 16); doc.save().roundedRect(M, top, I, th, 16).clip(); box(tear, top, sw, th, GREEN); doc.restore()
  for (const yy of [top, top + th]) doc.circle(tear, yy, 12).fill(BG)
  doc.moveTo(tear, top + 18).lineTo(tear, top + th - 18).dash(4, { space: 5 }).lineWidth(1.4).strokeColor('#fff').stroke().undash()
  text(title, lx, top + 24, to); if (place) text(place, lx, py, { c: SOFT, s: 12, w: lw }); if (map) button(doc, t, MAP, mapUrl, lx + (beside ? pw : 0), mapY, MAP_W, MAP_H, BLUE, '#fff', 11)
  const date = (k, d, time, x, a) => {
    const [wd, dd, my] = [new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }), String(Number(d.slice(8))), new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })]
    const o = { w: 130, a }; text(k, x, dy, { ...o, c: SOFT, s: 12 }); text(dd, x, dy + 18, { ...o, f: 'x', s: 50 }); text(`${wd}, ${my}`, x, dy + 65, { ...o, f: 'm', s: 12.5 }); text(clock(time), x, dy + 82, { ...o, f: 'b', s: 14, c: GOLD })
  }
  date('Check-in', b.checkIn, b.checkInTime, lx, 'left'); date('Check-out', b.checkOut, b.checkOutTime, lx + lw - 130, 'right')
  const ly = dy + 40; line(lx + 82, ly, lx + lw - 82, ly, GOLD, 1.6); for (const x of [lx + 82, lx + lw - 82]) doc.circle(x, ly, 4).fill(GOLD)
  text(nightsText(b), lx + 82, ly - 20, { f: 'b', s: 13, w: lw - 164, a: 'center' })
  line(lx, dy + 108, lx + lw, dy + 108); text('Guest', lx, dy + 120, { c: SOFT }); text(b.guestName, lx, dy + 137, name)
  peopleRows(b).forEach(([k, v], i) => { const x = lx + 176 + i * 72; text(k.replace('People ', '').replace(/^./, m => m.toUpperCase()), x, dy + 120, { c: SOFT }); text(String(v), x, dy + 137, { f: 'b', s: v === 'Day visit' ? 12 : 14 }) })

  const sx = tear + 20, w = sw - 36, open = !off && !gone, sum = (k, v, y, o) => { text(k, sx, y, { c: '#cfddd2' }); text(v, sx, y + 16, fit(v, { f: 'm', s: 14, c: '#fff', w, ...o }, 9)) }
  sum('Booking ID', b.ref, top + 24, { f: 'b' }); sum(b.extrasAmount ? 'Total with extras' : 'Final amount', rupees(due(b)), top + 70); sum('Received', rupees(received(b)), top + 114)
  if (open) { text(b.balance ? (b.platform ? leftLabel(b) : 'Left to pay') : 'Nothing left to pay', sx, top + th - (pay ? 91 : 68), { c: '#f0d79b', f: 'm', s: 12 }); const v = b.balance ? rupees(b.balance) : 'Paid in full'; text(v, sx, top + th - (pay ? 72 : 48), fit(v, { f: 'x', s: 26, c: '#fff', w }, 11)); if (pay) button(doc, t, 'Make Payment', pay.link, sx, top + th - 40, w, 26, '#f0d79b', GREEN) }

  // white cards; one that is too long goes on in a second card on the next page
  let y = top + th + 12; const P = 18, HEAD = 15, card = (l, x, yy, cw, h) => { box(x, yy, cw, h, '#fff', 12); t.stack(l, x + P, yy + HEAD) }, size = l => t.total(l) + HEAD + 7
  const long = l => {
    while (l.length) {
      let n = 0, h = 0; while (n < l.length && y + h + l[n].h + HEAD + 7 <= t.BOTTOM) h += l[n++].h
      if (n < l.length && n && l[n - 1].head) n-- // no heading alone
      if (!n) { if (y > 34) { y = t.newPage(); continue } n = 1 }
      const now = l.slice(0, n); card(now, M, y, I, size(now)); y += size(now) + 10; l = l.slice(n)
    }
  }
  const p = parts(t, b, { place: 'At the property', headColor: GREEN, ruleColor: GOLD }), cw = (I - 14) / 2, iw = cw - 2 * P, A = p.place(iw), both = w => [...p.billed(w), ...p.extras(w)], B = both(iw), h2 = Math.max(size(A), size(B))
  if (A.length && B.length && y + h2 <= t.BOTTOM) { card(A, M, y, cw, h2); card(B, M + cw + 14, y, cw, h2); y += h2 + 10 } else { long(p.place(I - 2 * P)); long(both(I - 2 * P)) }
  long(p.rules(I - 2 * P)); long(p.notes(I - 2 * P))
  if (open) {
    if (y + 66 > t.BOTTOM + 4) y = t.newPage()
    box(M, y, I, 38, GOLD, 10); doc.link(M, y, I, 38, idLink); text('Upload IDs of all guests', M, y + 13, { f: 'b', s: 15, c: '#fff', w: I, a: 'center' })
    text('Every guest must upload a government photo ID before check-in. Share this link with your group:', M, y + 45, { s: 10, w: I, a: 'center' }); text(idLink, M, y + 58, { s: 10, f: 'm', c: '#1e4e8c', link: idLink, w: I, a: 'center' })
  }
  return GREEN
}

export const designOf = b => ({ AB: 'ticket', FM: 'cards' }[b.propertyCode?.slice(0, 2)] ?? 'bill')
/** place: where the property is (its location on the website); mapUrl: opens it in Google Maps; pay: { link, upi } when the guest can still pay online */
export function bookingPdf(b, { idLink, place = '', mapUrl = '', pay = null, contact = {} }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `Booking ${b.ref}`, Author: "Basera Stay's" } })
    const chunks = []
    doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject)
    for (const k in FONTS) doc.registerFont(k, font(FONTS[k]))
    const color = ({ ticket, cards, bill })[designOf(b)](doc, b, { idLink, place, mapUrl, pay: b.balance > 0 && b.status !== 'cancelled' && b.noShowKept == null ? pay : null, off: b.status === 'cancelled', gone: b.noShowKept != null })

    // footer on every page
    const foot = ["Basera Stay's", contact.phone, contact.email, 'baserastay.in'].filter(Boolean).join('    ')
    const { count } = doc.bufferedPageRange()
    for (let i = 0; i < count; i++) { doc.switchToPage(i); doc.font('r').fontSize(9).fillColor(color).text(`${foot}${count > 1 ? `    Page ${i + 1} of ${count}` : ''}`, 0, doc.page.height - 32, { width: doc.page.width, align: 'center', lineBreak: false }) }
    doc.end()
  })
}
