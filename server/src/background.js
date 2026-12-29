// Everything that runs beside the requests. Used by server.js (default) and worker.js (alone, with RUN_WORKER=false on the servers).
import { env } from './config/env.js'
import { alone } from './config/db.js'
import { enqueue, handle, removeOldJobs, startWorker, useQueue } from './utils/jobs.js'
import { removeOldKeys } from './middlewares/idempotent.js'
import { runMediaCleanup } from './utils/mediaCleanup.js'
import { s3Enabled } from './utils/propertyStorage.js'
import { sendOwnerAlert } from './utils/whatsapp.js'
import { enquiryRepository } from './modules/enquiries/enquiry.repository.js'
import { bookingService } from './modules/bookings/booking.service.js'
import { driveOn, driveSync, queueDrive, renewFarmPdfs } from './modules/bookings/drive.js'
import { leadService } from './modules/leads/lead.service.js'
import { check, checkBookings, plan, pullCalendar, pullChannex, push, PUSH_RETRY, READ_MINUTES, readCalendars } from './modules/channels/channel.sync.js'
import { removeOldLogs } from './modules/channels/channel.log.js'
import { dropCache } from './utils/redis.js'

// an email is never sent again by itself: if it is not known whether it went out, the admin decides
handle('booking-email', ({ bookingId }) => bookingService.sendEmail(bookingId), { retries: 0 })
handle('booking-reminder', ({ bookingId }) => bookingService.sendReminder(bookingId), { retries: 0 })
handle('owner-alert', async ({ enquiryId }) => { const e = await enquiryRepository.findById(enquiryId); if (e) await sendOwnerAlert(e) })
handle('drive', driveSync, { retries: 0 }) // what fails stays waiting in the tables; asked for again every 5 minutes
handle('media-cleanup', () => runMediaCleanup())
handle('daily-cleanup', async () => { await bookingService.purgeOldPhotos(); await removeOldKeys(); await removeOldJobs(); await removeOldLogs(); await leadService.removeOldVisits() })
// booking sites (Channel Manager): each connected property is a job of its own
handle('channel-plan', plan)
handle('channel-push', push, PUSH_RETRY)
handle('channel-pull', pullChannex, { retries: 2 }) // asked for again every 5 minutes anyway
handle('channel-ical', pullCalendar, { retries: 2, backoffMs: 60_000 })
handle('channel-check', check)
handle('channel-read', readCalendars)
handle('channel-bookings', checkBookings)

/** Work that must be done once after an update, by one server at a time */
async function dataFixes() {
  const step = (what, fn) => Promise.resolve().then(fn).catch(e => console.error(`${what} failed:`, e?.message ?? e))
  await step('Property code update', () => import('./utils/propertyCode.js').then(m => m.migratePropertyCodes()))
  const rules = await import('./utils/strictRules.js')
  await step('Strict rules update', () => rules.fillFirstStrictRules())
  await step('Paid extras update', () => rules.fillFarmExtras())
  await step('Bonfire / barbecue update', () => rules.updateFarmExtras())
  await step('Wi-Fi / caretaker update', () => bookingService.fillPropertiesOnce())
  await step('Booking ID update', () => import('./modules/bookings/booking.ref.js').then(m => m.giveOldRefs()))
  await step('Demo details update', () => rules.fillDemoDetails())
  // map links pasted before this was known: read once, so guests get directions
  await step('Reading map links', async () => { const [d, r] = await Promise.all([import('./utils/directions.js'), import('./modules/properties/property.repository.js')]); await d.learnPlaces((await r.propertyRepository.listLive()).map(p => p.mapUrl)) })
  await step('Blocked dates', () => import('./modules/bookings/platform.js').then(m => m.noteBlocks(''))) // dates blocked before names were kept: not known
  await step('Farm PDFs', () => renewFarmPdfs())
}

const repeat = (what, everyMs, options) => {
  const ask = () => enqueue(what, {}, { unique: what, ...options }).catch(e => console.error(`${what}:`, e?.message ?? e))
  ask()
  setInterval(ask, everyMs).unref()
}

export async function startBackground({ worker = env.RUN_WORKER } = {}) {
  await alone(424244, dataFixes)
  await dropCache()
  useQueue()
  if (!worker) return
  startWorker()
  repeat('daily-cleanup', 6 * 60 * 60_000)
  repeat('channel-check', 15 * 60_000)
  repeat('channel-read', READ_MINUTES * 60_000)
  repeat('channel-bookings', 5 * 60_000)
  if (driveOn()) { queueDrive(); setInterval(queueDrive, 5 * 60_000).unref() } // ID photos that did not reach Google Drive yet
  if (!s3Enabled()) return
  console.log(`🪣 Property photos are stored on S3 (${env.s3.mode === 'shared' ? `bucket ${env.s3.bucket}` : `one bucket per property: ${env.s3.bucketPrefix}-property-<id>`}, ${env.s3.region})`)
  repeat('media-cleanup', 24 * 60 * 60_000, { delayMs: 10_000 }) // removes photos uploaded but never saved
}
