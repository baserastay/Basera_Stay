import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'
import sharp from 'sharp'
import { ID_LATER } from './booking.validation.js'
import { bookingRepository as repo } from './booking.repository.js'
import { lockDates, newId, tx } from '../../config/db.js'
import { propertyRepository } from '../properties/property.repository.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { ApiError } from '../../utils/ApiError.js'
import { env } from '../../config/env.js'
import { indiaToday } from '../../utils/dates.js'
import { activeBookings, bookable, nightsOf, setNoShow, takenMessage, wholePlace } from './booking.dates.js'
import { commonStrictRules, DEMO_DETAILS, mergeRules, ruleKey } from '../../utils/strictRules.js'
import { directionsTo } from '../../utils/directions.js'
import { cleanPeople } from '../../utils/people.js'
import { upiLink } from '../../utils/upi.js'
import { extrasTotal } from '../../utils/extras.js'
import { mailReady, sendMail } from '../../utils/mailer.js'
import { KEEP_DAYS, driveOn, driveProblem, fileUrl, folderNameOf, folderUrl, queueDrive, syncDrive } from './drive.js'
import { enqueue, queueOn, waitFor } from '../../utils/jobs.js'
import { noteBooking, tellSites } from '../channels/channel.log.js'
import { bookingPdf, rupees } from './booking.pdf.js'
import { markPlatformEmailed, noteBlocks, platformArrivals, platformBooking, platformService } from './platform.js'
import { bookingMessages, priceLines, reminderMessages, emailHtml, platformMessages, previewPage, LOGO, stayLines } from './booking.messages.js'

const MAX_IDS = 200 // per booking, whatever number of guests was entered
// The group's links stop working 7 days after check-out, and at once when the booking is cancelled (the PDF still opens, marked cancelled)
const EMAIL_WAIT_MS = 25_000
const LINK_DAYS = 7
const PHOTO_DAYS = KEEP_DAYS // ID photos are deleted this long after check-out; also told to guests in app/guest-id
const photosDeleteOn = b => new Date(Date.parse(`${b.checkOut}T00:00:00Z`) + PHOTO_DAYS * 86_400_000).toISOString().slice(0, 10)
const ended = b => Date.now() > new Date(`${b.checkOut}T23:59:59+05:30`).getTime() + LINK_DAYS * 86_400_000

const links = b => ({ pdf: `${env.siteUrl}/api/v1/bookings/pdf/${b.pdfToken}`, ids: `${env.siteUrl}/guest-id/${b.idToken}`, pay: `${env.siteUrl}/pay/${b.pdfToken}` })
// where this guest pays; a booking from before there was a UPI field uses the one of its property
// qr: the owner's own QR picture of the property, only while the booking is paid to the property's own UPI (a picture of another account must never show)
const payTo = (b, p) => ({ ...(b.upiId === undefined ? { upiId: p?.upiId ?? '', upiName: p?.upiName ?? '' } : { upiId: b.upiId, upiName: b.upiName ?? '' }), qr: b.upiId === undefined || b.upiId === (p?.upiId ?? '') ? p?.upiQr ?? '' : '' })
const canPay = to => !!(to.upiId || to.qr)
// the QR to pay with: the owner's own picture, else one made from the UPI ID with the amount left. '' = none (a UPI number, nothing left to pay, link closed)
const qrOf = (b, p) => { const to = payTo(b, p); return b.status === 'cancelled' || b.noShowKept != null || b.balance <= 0 || ended(b) ? '' : to.qr || (to.upiId.includes('@') ? `/api/v1/bookings/pay/${b.pdfToken}/qr.png` : '') }
const fullUrl = u => (u.startsWith('/') ? env.siteUrl + u : u)
// the property as it is now: a map link added later also reaches old bookings
const messagesOf = async b => { const l = links(b), p = await propertyRepository.findByPublicId(b.propertyId), map = directionsTo(p), to = payTo(b, p); return { ...bookingMessages(b, { pdf: l.pdf, ids: ended(b) ? '' : l.ids, map: map.url, pay: canPay(to) && !ended(b) ? l.pay : '', upi: to.upiId, qr: qrOf(b, p) && fullUrl(qrOf(b, p)), stay: stayLines(b, p) }), map, payTo: { ...to, qr: qrOf(b, p) } } }
/** Money of a booking for the WhatsApp messages (texts: lib/guestMessage.ts) */
const moneyOf = (b, p) => { const to = payTo(b, p); return { total: b.total, token: b.tokenAmount, paid: b.paid, balance: Math.max(0, b.balance), price: priceLines(b), qr: qrOf(b, p), link: canPay(to) && !ended(b) ? links(b).pay : '', upi: to.upiId ? `${to.upiId}${to.upiName ? ` (${to.upiName})` : ''}` : '' } }
const reminderOf = (b, p) => { const to = payTo(b, p); return reminderMessages(b, { ...to, qr: qrOf(b, p) && fullUrl(qrOf(b, p)), pay: canPay(to) && !ended(b) ? links(b).pay : '' }) }
// tokens are only sent as ready links
const forAdmin = ({ pdfToken, idToken, driveFolderId: _f, driveFolderName: _n, drivePdfFor: _p, ...b }) => ({ ...b, links: links({ pdfToken, idToken }) })
// hasPhotos: can be shown from here (photos from before Dec 2026 are only in Drive); front / back: links to the photos in Drive
async function idsOf(b) {
  const guestIds = (await repo.listIds(b.id)).map(({ driveFront, driveBack, ...g }) => ({ ...g, front: fileUrl(driveFront), back: fileUrl(driveBack) }))
  return { guestIds, drive: driveOn() ? { folder: folderUrl(b.driveFolderId), name: b.driveFolderName ?? folderNameOf(b), problem: await driveProblem() } : null }
}
async function get(id) { const b = await repo.findById(id); if (!b) throw ApiError.notFound('Booking not found'); return b }
async function openForIds(token) {
  const b = await repo.findByIdToken(token)
  if (!b || b.status === 'cancelled' || b.noShowKept != null || ended(b)) throw ApiError.notFound('This link is not valid any more. Please ask the person who booked for a new one.')
  return b
}
async function pdfOf(b) {
  const [{ contact }, p] = await Promise.all([settingsRepository.get(), propertyRepository.findByPublicId(b.propertyId)])
  return { name: `Basera-Booking-${b.ref}.pdf`, data: await bookingPdf(b, { idLink: links(b).ids, place: p?.location ?? '', mapUrl: directionsTo(p).url, pay: canPay(payTo(b, p)) && !ended(b) ? { link: links(b).pay, upi: payTo(b, p).upiId } : null, contact: { phone: contact.phones?.[0]?.number, email: contact.email } }) }
}
// property name + code are copied into the booking, so an old booking never changes when the property does
async function withProperty(data, old) {
  const p = await propertyRepository.findByPublicId(data.propertyId)
  bookable(p, data, old)
  if (p) return { ...data, propertyCode: p.code, propertyTitle: p.title }
  if (old && old.propertyId === data.propertyId) return { ...data, propertyCode: old.propertyCode, propertyTitle: old.propertyTitle } // property deleted since
  throw ApiError.badRequest('This property does not exist any more. Reload the page and choose again.')
}

// Taken dates: refused with 409 until the admin confirms (allowOverlap), e.g. a day visit before a night stay
async function checkFree(b, ownId, allowOverlap, ignoreHand = false) {
  if (allowOverlap || b.status === 'cancelled') return
  const p = await propertyRepository.findByPublicId(b.propertyId)
  const message = p && await takenMessage(p, b, ownId, { ignoreHand })
  if (message) throw ApiError.conflict(message)
}

// Later payments: a new one gets the name of the admin; together with the token never more than the final amount + the extra amenities taken
const more = left => ApiError.badRequest(left > 0 ? `Only ${rupees(left)} is left to pay` : 'This booking is already paid in full')
const notYet = d => { if (d > indiaToday()) throw ApiError.badRequest('The payment date is in the future. Enter the day the money was received.') }
function withPayments(data, old, by) {
  const had = old?.payments ?? []
  for (const p of data.payments ?? []) if (had.find(x => x.id === p.id)?.date !== p.date) notYet(p.date)
  const payments = data.payments ? data.payments.map(({ id, amount, date, mode }) => { const o = had.find(x => x.id === id); return { id: o?.id ?? newId(), amount, date, mode, by: o ? o.by : by } }) : had
  if (payments.reduce((n, p) => n + p.amount, data.tokenAmount) > data.finalAmount + extrasTotal(data.extras)) throw ApiError.badRequest('The money received cannot be more than the total to pay (final amount + extra amenities)')
  return { ...data, payments }
}

// ---- bookings from other sites: the row of platform.js takes the dates and counts in the reports, this booking belongs to it ----
// usual timing per kind of property, same as in app/admin/BookingsPanel.tsx
const USUAL = { AB: ['14:00', '11:00'], HL: ['12:00', '11:00'] }, FARM = ['13:00', '11:00']
/** What the guest paid on the site. Not known = counted as paid: nobody is asked to pay twice */
const paidThere = b => (b.paymentStatus === 'Pay at the property' ? 0 : b.paymentStatus === 'Partly paid' ? b.tokenAmount : b.finalAmount)
const siteRow = b => ({ propertyId: b.propertyId, room: b.room ?? '', rooms: b.rooms ?? 1, paymentStatus: b.paymentStatus, platform: b.platform, reference: b.reference, guestName: b.guestName, phone: b.phone, email: b.email, guests: Math.max(b.visitors, b.staying), checkIn: b.checkIn, checkOut: b.checkOut, amount: b.finalAmount, commission: b.commission, notes: b.siteNotes })

// Wi-Fi, caretaker and extra amenities: the last details entered are kept in the property too, so the next booking starts with them.
// When a booking is edited only what was changed counts: an old booking never brings its old Wi-Fi back.
// → { id, fields, version, from } for the open admin page, or null when nothing changed
const KEPT = ['wifiName', 'wifiPassword', 'caretakerName', 'caretakerPhone']
const extrasKey = l => JSON.stringify((l ?? []).map(x => [x.name, x.price, x.time || '']))
async function rememberInProperty(b, old, keep = {}) {
  const p = await propertyRepository.findByPublicId(b.propertyId)
  if (!p || p.deletedAt) return null
  const before = old && old.propertyId === b.propertyId ? old : null
  const off = b.status === 'cancelled' // its Wi-Fi etc. says nothing about the next booking; a "Fixed" tick is a clear wish
  const patch = off ? {} : Object.fromEntries(KEPT.filter(k => b[k] && b[k] !== p[k] && (!before || b[k] !== before[k])).map(k => [k, b[k]]))
  const key = extrasKey(b.extras)
  if (!off && key !== extrasKey(p.paidExtras) && (!before || key !== extrasKey(before.extras))) patch.paidExtras = b.extras.map(({ qty: _onlyThisBooking, ...x }) => x)
  // UPI: only as the "Fixed" switch says. Off + the property's own UPI = the next bookings start without it
  if (keep.upi && b.upiId !== undefined) for (const k of ['upiId', 'upiName']) { if ((b[k] ?? '') !== (p[k] ?? '')) patch[k] = b[k] ?? '' }
  if (patch.upiId !== undefined && p.upiId && p.upiQr) patch.upiQr = '' // the picture was of the account before
  if (keep.upi === false && b.upiId && b.upiId === p.upiId) Object.assign(patch, { upiId: '', upiName: '', ...(p.upiQr && { upiQr: '' }) })
  // rules: only what the admin changed with the "Fixed" ticks
  if (keep.own) patch.strictRules = mergeRules(p.strictRules ?? [], keep.own)
  // blocked by hand for this booking: it takes the nights itself now, so cancelling it frees them. Sent apart from "fields":
  // the open admin page may have more dates that are not saved yet
  const nights = keep.replacesBlock && !off && wholePlace(p) ? nightsOf(b.checkIn, b.checkOut) : [], unblocked = (p.bookedDates ?? []).filter(d => nights.includes(d))
  const L = (p.code || b.propertyCode || '').slice(0, 2).toUpperCase() // FM / AB / HL
  const strictRules = keep.common && ['FM', 'AB', 'HL'].includes(L) ? { [L]: mergeRules(commonStrictRules((await settingsRepository.get()).strictRules)[L], keep.common) } : undefined
  if (!Object.keys(patch).length && !strictRules && !unblocked.length) return null
  if (Object.keys(patch).length || unblocked.length) await propertyRepository.update(b.propertyId, { ...patch, ...(unblocked.length && { bookedDates: p.bookedDates.filter(d => !unblocked.includes(d)) }) })
  const version = strictRules ? (await settingsRepository.update({ strictRules })).contentVersion : await settingsRepository.bumpVersion()
  return { id: b.propertyId, fields: patch, ...(unblocked.length && { unblocked }), ...(strictRules && { strictRules }), version: String(version), from: String(version - 1) }
}
// the booking itself is saved already: a problem here must not look like a failed booking
const remember = (b, old, keep) => rememberInProperty(b, old, keep).catch(e => { console.error('Saving Wi-Fi / caretaker in the property failed:', e?.message ?? e); return null })

// Phone photo → upright JPEG of readable size, without location / camera data. Anything that is not a real photo is refused.
async function cleanPhoto(file) {
  try {
    const img = sharp(file.buffer, { limitInputPixels: 80_000_000 })
    if (!['jpeg', 'png', 'webp'].includes((await img.metadata()).format)) throw new Error('type')
    return await img.rotate().resize(1800, 1800, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 80 }).toBuffer()
  } catch { throw ApiError.badRequest('This photo could not be read. Please upload a JPG or PNG photo of the ID.') }
}

export const bookingService = {
  async list(f) {
    const { items, total } = await repo.list(f)
    return { items: items.map(({ aadhaar: _private, ...b }) => forAdmin(b)), meta: { page: f.page, limit: f.limit, total, pages: Math.ceil(total / f.limit) } }
  },
  async detail(id) { const b = await get(id); const m = await messagesOf(b); return { ...forAdmin(b), map: m.map, payTo: m.payTo, messages: { whatsapp: m.whatsapp, subject: m.email.subject, emailText: m.email.text, emailHtml: m.email.body }, photosDeleteOn: photosDeleteOn(b), ...(await idsOf(b)) } },
  async create({ allowOverlap, replacesBlock, keepRules, keepUpi, seenAt: _new, ...data }, by) {
    if (data.platform) data.tokenAmount = paidThere(data)
    const full = cleanPeople(withPayments(await withProperty(data), null, by))
    // one after the other for the same property: two people saving at the same moment cannot take the same night
    const b = await tx(async () => {
      if (full.platform) return repo.create({ ...full, status: 'confirmed', platformId: (await platformService.create({ ...siteRow(full), allowOverlap, replacesBlock }, by)).id }, by)
      await lockDates(full.propertyId); await checkFree(full, null, allowOverlap, replacesBlock); const x = await repo.create(full, by); await noteBooking('New booking', null, x); return x
    })
    tellSites()
    queueDrive() // its folder with the PDF
    const propertyUpdate = await remember(full, null, { ...keepRules, upi: keepUpi, replacesBlock })
    if (propertyUpdate?.unblocked) await noteBlocks(by)
    // nothing goes to the guest by itself: the admin sends the email and WhatsApp message with the buttons
    return { booking: await this.detail(b.id), propertyUpdate }
  },
  async update(id, { allowOverlap, replacesBlock: _new, keepRules, keepUpi, seenAt, ...data }, by) {
    const old = await get(id)
    // the form holds the whole booking: saving an old copy would e.g. remove a payment somebody else has added since
    const sameAsSeen = at => { if (seenAt && (!at || seenAt !== new Date(at).toISOString())) throw ApiError.badRequest('This booking was changed by someone else after you opened it. Nothing was saved. Go back, open it again and repeat your change.') }
    sameAsSeen(old.updatedAt)
    if (!!data.platform !== !!old.platformId) throw ApiError.badRequest('A saved booking cannot be changed from offline to a platform or back. Delete it and add it again.')
    if (old.platformId) Object.assign(data, { tokenAmount: paidThere(data), status: old.status })
    if (data.upiId === undefined) Object.assign(data, { upiId: old.upiId, upiName: old.upiName }) // left out = not changed
    for (const k of ['moreEmails', 'morePhones', 'room', 'rooms']) data[k] ??= old[k]
    const full = cleanPeople(withPayments(await withProperty(data, old), old, by))
    // correcting a phone number must not ask about dates again
    await tx(async () => {
      if (old.platformId) {
        await lockDates(full.propertyId)
        sameAsSeen(await repo.lock(id))
        await platformService.update(old.platformId, { ...siteRow(full), allowOverlap }) // checks the dates, and what only the site may change
        return repo.update(id, full)
      }
      if (['propertyId', 'checkIn', 'checkOut', 'status', 'room', 'rooms'].some(k => old[k] !== full[k])) { await lockDates(full.propertyId); await checkFree(full, id, allowOverlap) }
      sameAsSeen(await repo.lock(id)) // once more, now that nobody else can write: a payment added in this very moment is not lost
      await noteBooking('Booking changed', old, await repo.update(id, full))
    })
    tellSites()
    queueDrive() // new PDF, folder name
    const propertyUpdate = await remember(full, old, { ...keepRules, upi: keepUpi })
    return { ...(await this.detail(id)), propertyUpdate }
  },
  async setStatus(id, { status, allowOverlap }) {
    const old = await get(id)
    if (old.platformId) { await platformService.setStatus(old.platformId, { status, allowOverlap }); queueDrive(); return this.detail(id) }
    if (old.status !== status) { await tx(async () => { await lockDates(old.propertyId); const now = await get(id) /* its dates may just have been changed */; await checkFree({ ...now, status }, id, allowOverlap); await repo.setStatus(id, status); await noteBooking(status === 'cancelled' ? 'Booking cancelled' : 'Booking confirmed again', now, await get(id)) }); queueDrive(); tellSites() }
    return this.detail(id)
  },
  async addPayment(id, p, by) {
    const b = await get(id)
    if (b.status === 'cancelled' || b.noShowKept != null) throw ApiError.badRequest('This booking is closed (cancelled or no-show), so no payment can be added')
    notYet(p.date)
    if (!(await repo.addPayment(id, { id: newId(), ...p, by }))) throw more(b.balance)
    queueDrive()
    return this.detail(id)
  },
  async removePayment(id, pid) { if (!(await repo.removePayment(id, pid))) throw ApiError.notFound('Payment not found'); queueDrive(); return this.detail(id) },
  async noShow(id, body) {
    const { platformId } = await get(id)
    if (platformId) { await platformService.noShow(platformId, body); queueDrive(); return this.detail(id) }
    // locked like a new booking: undoing takes the nights again, and nobody may book them at that moment
    await tx(async () => {
      await lockDates((await get(id)).propertyId)
      const b = await get(id)
      if (b.status === 'cancelled') throw ApiError.badRequest('This booking is cancelled')
      await setNoShow('bookings', b, b.total, body); await noteBooking(body.kept === null ? 'No-show undone' : 'Guest did not come', b, await get(id))
    })
    queueDrive(); tellSites()
    return this.detail(id)
  },
  /** Opens (or closes again) nights of confirmed bookings on the website; the bookings themselves stay */
  async openDates({ propertyId, dates, open }) {
    const pick = new Set(dates)
    for (const b of (await activeBookings()).filter(x => x.propertyId === propertyId)) {
      const nights = nightsOf(b.checkIn, b.checkOut)
      const next = nights.filter(d => (pick.has(d) ? open : b.openDates.includes(d)))
      if (next.join() !== b.openDates.join()) await tx(async () => { await repo.setOpenDates(b.id, next, b.kind); await noteBooking(open ? 'Dates opened by hand' : 'Dates closed again', b, { ...b, openDates: next }) })
    }
    tellSites()
    return activeBookings()
  },
  async remove(id) {
    const { platformId } = await get(id)
    if (platformId) { await platformService.remove(platformId); queueDrive(); return }
    await tx(async () => { const b = await get(id); await lockDates(b.propertyId); if (!(await repo.remove(id))) throw ApiError.notFound('Booking not found'); await noteBooking('Booking deleted', b, null) })
    queueDrive(); tellSites()
  },
  async pdf(id) { return pdfOf(await get(id)) },
  async publicPdf(token) {
    const b = await repo.findByPdfToken(token)
    if (!b || ended(b)) throw ApiError.notFound('This link is not valid any more.')
    return pdfOf(b)
  },

  /** The page behind "Make Payment": always what is left to pay now */
  async payPage(token) {
    const b = await repo.findByPdfToken(token)
    if (!b || ended(b)) throw ApiError.notFound('This link is not valid any more.')
    const [{ contact }, p] = await Promise.all([settingsRepository.get(), propertyRepository.findByPublicId(b.propertyId)]), to = payTo(b, p)
    const state = b.status === 'cancelled' || b.noShowKept != null ? 'closed' : b.balance <= 0 ? 'paid' : canPay(to) ? 'due' : 'none'
    const link = state === 'due' && to.upiId ? upiLink({ ...to, amount: b.balance, note: b.ref }) : ''
    return {
      state, ref: b.ref, property: b.propertyTitle, whatsapp: contact.phones?.find(x => x.whatsapp)?.whatsapp ?? '',
      ...(state === 'due' && { total: b.total, received: b.paid, amount: b.balance, ...to, link, ownQr: !!to.qr, qr: to.qr || (link && `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(link, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })).toString('base64')}`) }),
    }
  },
  /** The QR of that page as a picture, for emails, the chat and link previews: { url } of the owner's own picture or { png } */
  async payQr(token) {
    const b = await repo.findByPdfToken(token), p = b && await propertyRepository.findByPublicId(b.propertyId)
    if (!b || !qrOf(b, p)) throw ApiError.notFound('There is no QR code for this booking.')
    const to = payTo(b, p)
    return to.qr ? { url: fullUrl(to.qr) } : { png: await QRCode.toBuffer(upiLink({ ...to, amount: b.balance, note: b.ref }), { width: 600, margin: 3, errorCorrectionLevel: 'M' }) }
  },
  /** the message as the guest gets it, to look at before sending */
  async preview(id, kind) { const b = await get(id); return previewPage(b, await messagesOf(b), kind, `/api/v1/admin/bookings/${id}`) },
  /** Sent by the background worker; answers with what became of it (or that it is still on its way) */
  async email(id) {
    const b = await get(id)
    return this.mail(b, 'booking-email', () => this.sendEmail(id))
  },
  /** more: what the worker needs besides the booking */
  async mail(b, what, now, more = {}) {
    const { id } = b
    if (!b.email) throw ApiError.badRequest('This booking has no email address')
    if (!mailReady()) return { sent: false, reason: 'Email sending is not set up yet (SMTP settings in server/.env).' }
    if (!queueOn()) return now()
    const job = await waitFor(await enqueue(what, { ...more, bookingId: id }, { unique: `${what}:${id}`, join: true }), EMAIL_WAIT_MS)
    if (job.status === 'done') return job.result
    if (job.status === 'failed') return { sent: false, reason: job.error === 'interrupted' ? 'The server was restarted while sending. Ask the guest whether the email arrived before you send it again.' : 'The email could not be sent. Please try again.' }
    return { sent: false, pending: true, reason: 'It is still being sent. Reload the page in a minute before you send it again.' }
  },
  async sendEmail(id) {
    const b = await get(id)
    const pdf = await pdfOf(b)
    const r = await this.deliver(b, (await messagesOf(b)).email, [{ filename: pdf.name, content: pdf.data }])
    if (r.sent) await repo.markEmailed(id)
    return r
  },
  /** to the guest, the others in CC; files: attached beside the logo */
  async deliver(b, m, files = []) {
    const cc = b.moreEmails ?? []
    let refused = []
    try { refused = (await sendMail({ to: b.email, ...(cc.length && { cc }), subject: m.subject, text: m.text, html: emailHtml(m.body), attachments: [...files, { filename: 'logo.png', path: fileURLToPath(LOGO), cid: 'logo', contentDisposition: 'inline' }] })).rejected ?? [] }
    catch (e) { console.error('Booking email failed:', e?.message ?? e); return { sent: false, reason: 'The email could not be sent. Check the SMTP settings and the address, then try again.' } }
    return { sent: true, to: b.email, cc, refused: refused.map(String) }
  },

  /** The full booking of a booking from another site → its id. Opened for the first time: made from what the site and the property say */
  async openPlatform(platformId) {
    const made = await tx(async () => {
      const s = await platformBooking(platformId)
      if (!s) throw ApiError.notFound('Booking not found')
      await lockDates(s.propertyId) // two clicks at once make one booking
      const there = await repo.ofPlatform(platformId)
      if (there) return { id: there }
      const p = await propertyRepository.findByPublicId(s.propertyId), L = (p?.code || s.propertyCode || '').slice(0, 2).toUpperCase(), [checkInTime, checkOutTime] = USUAL[L] ?? FARM
      const day = new Date(s.bookedAt ?? s.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      const b = await repo.create({
        ...Object.fromEntries(['propertyId', 'propertyCode', 'propertyTitle', 'guestName', 'phone', 'email', 'checkIn', 'checkOut', 'room', 'rooms'].map(k => [k, s[k]])), platformId, status: s.status, checkInTime, checkOutTime, bookingDate: day < s.checkIn ? day : s.checkIn,
        visitors: s.guests, staying: s.guests, idType: ID_LATER, aadhaar: '', finalAmount: s.amount, tokenAmount: paidThere({ paymentStatus: s.paymentStatus, finalAmount: s.amount, tokenAmount: 0 }), payments: [],
        extras: (p?.paidExtras ?? []).map(({ qty: _q, ...x }) => x), ...Object.fromEntries(KEPT.map(k => [k, p?.[k] || DEMO_DETAILS[k]])), upiId: p?.upiId ?? '', upiName: p?.upiName ?? '', moreEmails: [], morePhones: [],
        rules: commonStrictRules((await settingsRepository.get()).strictRules)[L] ?? [], propertyRules: p?.strictRules ?? [], notes: '',
      }, s.createdBy)
      await repo.takeState(b.id)
      return { id: b.id, first: true }
    })
    if (made.first) queueDrive()
    return { id: made.id }
  },

  // ---- guests of other sites: the short email, only the details of the stay ----
  /** add: { rules, note } for this one email */
  async platformStay(id, add) {
    const b = await platformBooking(id)
    if (!b) throw ApiError.notFound('Booking not found')
    const p = await propertyRepository.findByPublicId(b.propertyId)
    if (!p || p.deletedAt) throw ApiError.badRequest('The property of this booking does not exist any more, so there are no details to send')
    const own = (p.stayInfo?.mapUrl ?? '').trim()
    return { b, p, m: platformMessages(b, p, own || directionsTo(p).url, add) }
  },
  /** The rules the admin can tick: the property's own and the fixed ones. on = ticked to start with; what is owed is settled on the other site */
  async platformRules(id) {
    const { p } = await this.platformStay(id), fixed = commonStrictRules((await settingsRepository.get()).strictRules)[(p.code ?? '').slice(0, 2).toUpperCase()] ?? []
    const all = [...(p.houseRules ?? []), ...(p.strictRules ?? []), ...fixed].map(r => String(r).trim()).filter(Boolean)
    return { rules: all.filter((r, i) => all.findIndex(x => ruleKey(x) === ruleKey(r)) === i).map(text => ({ text, on: !/\b(final amount|balance|payment|advance|token|refund)/i.test(text) })) }
  },
  async previewPlatform(id, add) { const { b, m } = await this.platformStay(id, add); return { html: previewPage({ ...b, ref: b.reference }, m, 'email', '') } },
  platformOpen(b) {
    if (b.status === 'cancelled' || b.noShowKept != null) throw ApiError.badRequest('This booking is closed (cancelled or no-show), so no details are sent')
    if (b.checkOut < indiaToday()) throw ApiError.badRequest('This stay is over, so no details are sent')
  },
  async platformEmail(id, add) {
    const { b } = await this.platformStay(id)
    this.platformOpen(b)
    return this.mail(b, 'platform-email', () => this.sendPlatformEmail(id, add), { add })
  },
  async sendPlatformEmail(id, add) {
    const { b, m } = await this.platformStay(id, add)
    this.platformOpen(b)
    const r = await this.deliver(b, m.email)
    if (r.sent && !r.refused.length) await markPlatformEmailed(b)
    return r
  },

  // ---- reminders to pay what is left ----
  /** Everybody who still has to pay, each with what the WhatsApp reminder says */
  async due() {
    const rows = await repo.due(), props = new Map()
    for (const pid of new Set(rows.map(b => b.propertyId))) props.set(pid, await propertyRepository.findByPublicId(pid))
    return rows.map(b => ({
      ...Object.fromEntries(['id', 'ref', 'propertyId', 'propertyCode', 'propertyTitle', 'guestName', 'phone', 'email', 'checkIn', 'checkOut', 'total', 'paid', 'balance', 'remindedAt', 'remindedVia', 'remindedDoneAt'].map(k => [k, b[k]])),
      morePhones: b.morePhones ?? [], upi: canPay(payTo(b, props.get(b.propertyId))), checkInTime: b.checkInTime ?? '', checkOutTime: b.checkOutTime ?? '', people: Math.max(b.visitors ?? 0, b.staying ?? 0), money: moneyOf(b, props.get(b.propertyId)),
    }))
  },
  /** Who checks in from this day on, own bookings and other sites, with their money for the WhatsApp messages */
  async arrivals(from) {
    const [own, sites] = await Promise.all([repo.arriving(from), platformArrivals(from)]), props = new Map()
    for (const pid of new Set(own.map(b => b.propertyId))) props.set(pid, await propertyRepository.findByPublicId(pid))
    const base = b => Object.fromEntries(['id', 'propertyId', 'propertyCode', 'propertyTitle', 'guestName', 'phone', 'checkIn', 'checkOut', 'status', 'createdBy'].map(k => [k, b[k]]).concat(['detailsSentAt', 'detailsDoneAt'].map(k => [k, b.detailsFor === `${b.propertyId} ${b.checkIn}` ? b[k] : null])))
    return [
      ...own.map(b => ({ ...base(b), kind: 'direct', ref: b.ref, source: 'Offline', room: b.room ?? '', amount: b.total, commission: 0, received: b.paid, paid: b.paid, balance: Math.max(0, b.balance), morePhones: b.morePhones ?? [], people: Math.max(b.visitors ?? 0, b.staying ?? 0),
        checkInTime: b.checkInTime ?? '', remindedAt: b.remindedAt, remindedVia: b.remindedVia, remindedDoneAt: b.remindedDoneAt, checkOutTime: b.checkOutTime ?? '', money: moneyOf(b, props.get(b.propertyId)) })),
      ...sites.map(b => ({ ...base(b), kind: 'platform', ref: b.reference, source: b.platform, room: b.room, amount: b.amount, commission: b.commission, received: b.amount - b.commission, paid: 0, balance: 0, morePhones: [], people: b.guests, checkInTime: '', checkOutTime: '', remindedAt: null, remindedVia: '', remindedDoneAt: null, money: null,
        details: { phone: b.phone, email: b.email, guests: b.guests, notes: b.notes, rooms: b.rooms, paymentStatus: b.paymentStatus, bookedAt: b.bookedAt, emailedAt: b.emailedFor === `${b.propertyId} ${b.checkIn}` ? b.emailedAt : null, synced: b.extProvider } })),
    ].sort((a, b) => a.checkIn.localeCompare(b.checkIn))
  },
  /** → { id, fields, version, from } for the open admin page, like after a booking */
  async saveStayDetails(propertyId, fields) {
    const p = await propertyRepository.findByPublicId(propertyId)
    if (!p || p.deletedAt) throw ApiError.notFound('This property is not saved on the website yet, or does not exist any more. Save changes, then try again.')
    const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    await propertyRepository.update(propertyId, patch)
    const version = await settingsRepository.bumpVersion()
    return { id: propertyId, fields: patch, version: String(version), from: String(version - 1) }
  },
  async toRemind(id) {
    const b = await get(id)
    if (b.status === 'cancelled' || b.noShowKept != null) throw ApiError.badRequest('This booking is closed (cancelled or no-show), so there is nothing to remind of')
    if (b.balance <= 0) throw ApiError.badRequest('This booking is already paid in full')
    return b
  },
  /** email: sent from here. whatsapp: the admin's own WhatsApp sends it, here it is only noted */
  async remind(id, via) {
    const b = await this.toRemind(id)
    if (via === 'email') return this.mail(b, 'booking-reminder', () => this.sendReminder(id))
    await repo.markReminded(id, via)
    return { noted: true }
  },
  async sendReminder(id) {
    const b = await this.toRemind(id)
    const r = await this.deliver(b, reminderOf(b, await propertyRepository.findByPublicId(b.propertyId)).email)
    if (r.sent) await repo.markReminded(id, 'email')
    return r
  },

  // ---- guests' IDs ----
  // The page a whole group opens: nothing about the guest who booked, prices or other people's IDs
  async guestPage(token) {
    const b = await openForIds(token)
    return { property: b.propertyTitle, checkIn: b.checkIn, checkOut: b.checkOut, expected: Math.max(b.visitors, b.staying), received: b.idCount }
  },
  async addGuestId(token, data, files) {
    const b = await openForIds(token)
    if (!files.front?.[0]) throw ApiError.badRequest('Add a photo of the front of the ID')
    const [front, back] = [await cleanPhoto(files.front[0]), files.back?.[0] ? await cleanPhoto(files.back[0]) : null]
    if (!(await repo.addId(b.id, { ...data, front, back }, MAX_IDS))) throw ApiError.badRequest('All IDs for this booking have been received.')
    queueDrive() // not waited for: the guest is done
  },
  async photo(id, guestId, side) { const p = await repo.photo(id, guestId, side); if (!p) throw ApiError.notFound('Photo not found'); return p },
  async fillPropertiesOnce() { if (await repo.fillPropertiesOnce()) await settingsRepository.bumpVersion() },
  /** Run by server.js at start and every 6 hours */
  async purgeOldPhotos() {
    const n = await repo.purgePhotos(PHOTO_DAYS)
    if (n) console.log(`🗑️ ID photos of ${n} guest(s) deleted: ${PHOTO_DAYS} days since check-out`)
    await (queueOn() ? queueDrive() : syncDrive()) // their folders in Drive
    return n
  },
  async removeGuestId(id, guestId) { if (!(await repo.removeId(id, guestId))) throw ApiError.notFound('ID not found'); queueDrive() },
}
