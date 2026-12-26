// Moves guests' ID photos, and copies the booking PDF, to the owner's Google Drive: one folder per booking ("FM001-DEC-001 _Satyam"),
// through the small Google script in server/google-drive/Code.gs.
// A photo is first saved (encrypted) in the database, so a guest's upload never depends on Google; that copy stays for the admin panel
// and is deleted together with the one in Drive (purgePhotos).
import { query } from '../../config/db.js'
import { env } from '../../config/env.js'
import { open } from '../../utils/secretBox.js'
import { REF } from './booking.ref.js'
import { breaker, CircuitOpenError } from '../../utils/breaker.js'
import { enqueue, lastResult, queueOn } from '../../utils/jobs.js'

const URL_ = env.GOOGLE_DRIVE_SCRIPT_URL, KEY = env.GOOGLE_DRIVE_SCRIPT_KEY
/** The folder is deleted this long after check-out (same as the ID photos) */
export const KEEP_DAYS = 30
export const driveOn = () => !!(URL_ && KEY)
const clean = s => String(s).replace(/[\u0000-\u001f\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
export const folderNameOf = b => `${b.ref} _${clean(b.guestName)}`
export const folderUrl = id => (id ? `https://drive.google.com/drive/folders/${encodeURIComponent(id)}` : '')
export const fileUrl = id => (id ? `https://drive.google.com/file/d/${encodeURIComponent(id)}/view` : '')

const WHY = {
  public: 'The Google Drive folder is open to anyone with the link. Open it, choose Share, and set General access to Restricted.',
  key: 'The key in the Google script is not the same as GOOGLE_DRIVE_SCRIPT_KEY.',
}
const OLD_SCRIPT = 'The Google script is an older version. Paste the new code, then Deploy → Manage deployments → Edit → New version.'
let problem = ''
/** '' while all is well, else what the admin has to do (the work may run on another server: its last result) */
export const driveProblem = async () => (queueOn() ? (await lastResult('drive'))?.problem ?? '' : problem)
const google = breaker('Google Drive', { coolMs: 60_000 })

async function ask(action, data) {
  const r = await google(() => fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: KEY, action, ...data }), signal: AbortSignal.timeout(90_000) }))
  let out
  try { out = JSON.parse(await r.text()) } catch { throw new Error('Google Drive did not answer correctly. Deploy the Google script again with access "Anyone".') }
  if (!out.ok) throw new Error(/is not a function/.test(out.error) ? OLD_SCRIPT : WHY[out.error] ?? `Google Drive: ${String(out.error).slice(0, 200)}`)
  return out
}

const later = (kind, id) => query('INSERT INTO drive_deletes (id, kind) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, kind])

// one bad item must not hold back the others; after 3 failures the rest waits for the next time
async function each(rows, work) {
  const errors = []
  for (const x of rows) { try { await work(x) } catch (e) { if (errors.push(e) === 3) break } }
  if (errors.length) throw errors[0]
}

async function sendPhotos() {
  const ids = (await query('SELECT id FROM booking_guest_ids WHERE front IS NOT NULL AND "driveFront" IS NULL ORDER BY "createdAt"')).rows // one photo in memory at a time
  await each(ids, async ({ id }) => {
    const g = (await query(`SELECT g.*, b."driveFolderId", b."guestName", ${REF} AS ref FROM booking_guest_ids g JOIN bookings b ON b.id = g."bookingId" WHERE g.id = $1 AND g.front IS NOT NULL AND g."driveFront" IS NULL`, [id])).rows[0]
    if (!g) return
    const folderName = folderNameOf(g)
    const photos = ['front', 'back'].filter(s => g[s]).map(side => ({ side, name: `${clean(g.name)} - ${g.idType} - ${side}.jpg`, data: open(g[side]).toString('base64') }))
    const out = await ask('save', { bookingId: g.bookingId, folderId: g.driveFolderId, folderName, guestId: g.id, photos })
    // deleted in the admin while it was being sent: goes out of Drive again
    if (!(await query('UPDATE bookings SET "driveFolderId" = $2, "driveFolderName" = $3 WHERE id = $1', [g.bookingId, out.folderId, folderName])).rowCount) { await later('folder', out.folderId); return }
    if (!(await query('UPDATE booking_guest_ids SET "driveFront" = $2, "driveBack" = $3 WHERE id = $1 AND front IS NOT NULL', [id, out.front, out.back ?? null])).rowCount) for (const f of [out.front, out.back].filter(Boolean)) await later('file', f)
  })
}
// The PDF as it is now, for every booking whose folder is not due to be deleted. Cancelled: only when it has a folder already.
async function sendPdfs(days) {
  const rows = (await query(`SELECT id FROM bookings WHERE (status = 'confirmed' OR "driveFolderId" IS NOT NULL) AND "drivePdfFor" IS DISTINCT FROM "updatedAt"
    AND "checkOut" > to_char((now() AT TIME ZONE 'Asia/Kolkata') - make_interval(days => $1), 'YYYY-MM-DD') ORDER BY "createdAt"`, [days])).rows
  if (!rows.length) return
  const { bookingService } = await import('./booking.service.js')
  await each(rows, async ({ id }) => {
    // read before the PDF is made: a change in between makes it again
    const b = (await query(`SELECT b.id, b."guestName", b."driveFolderId", b."updatedAt"::text AS stamp, ${REF} AS ref FROM bookings b WHERE id = $1`, [id])).rows[0]
    if (!b) return
    const folderName = folderNameOf(b), pdf = await bookingService.pdf(id)
    const out = await ask('put', { bookingId: id, folderId: b.driveFolderId, folderName, mark: 'pdf', name: pdf.name, mime: 'application/pdf', data: Buffer.from(pdf.data).toString('base64') })
    if (!(await query('UPDATE bookings SET "driveFolderId" = $2, "driveFolderName" = $3, "drivePdfFor" = $4::timestamptz WHERE id = $1', [id, out.folderId, folderName, b.stamp])).rowCount) await later('folder', out.folderId)
  })
}
// guest name or booking ID corrected later
async function renameFolders() {
  await each((await query(`SELECT b.id, b."guestName", b."driveFolderId", b."driveFolderName", ${REF} AS ref FROM bookings b WHERE b."driveFolderId" IS NOT NULL`)).rows, async b => {
    const name = folderNameOf(b)
    if (name === b.driveFolderName) return
    await ask('rename', { id: b.driveFolderId, name })
    await query('UPDATE bookings SET "driveFolderName" = $2 WHERE id = $1', [b.id, name])
  })
}
async function removeOld() {
  await each((await query('SELECT id, kind FROM drive_deletes ORDER BY at')).rows, async d => {
    await ask('remove', d)
    await query('DELETE FROM drive_deletes WHERE id = $1', [d.id])
  })
}

/** At start, once ever: farm PDFs in Drive are made again in the new design */
export async function renewFarmPdfs() {
  await query(`WITH once AS (INSERT INTO data_fixes (name) VALUES ('farm-pdf-cards') ON CONFLICT DO NOTHING RETURNING name)
    UPDATE bookings SET "drivePdfFor" = NULL WHERE "propertyCode" LIKE 'FM%' AND "drivePdfFor" IS NOT NULL AND EXISTS (SELECT 1 FROM once)`)
}

let running = null, again = false
/** Does all that is waiting. Never throws; what fails stays waiting and is tried again (server.js: every 5 minutes). */
export function syncDrive() {
  if (!driveOn()) return Promise.resolve()
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      let bad = ''
      // each on its own: a folder that is not private must not stop deleting
      for (const step of [removeOld, sendPhotos, () => sendPdfs(KEEP_DAYS), renameFolders]) await step().catch(e => { bad ||= e?.name === 'TimeoutError' || e?.message === 'fetch failed' || e instanceof CircuitOpenError ? 'Google Drive could not be reached.' : String(e?.message ?? e) })
      if (bad && bad !== problem) console.error('Guest IDs → Google Drive:', bad)
      problem = bad
    } while (again)
  })().finally(() => { running = null })
  return running
}
/** the job: one server at a time, see background.js */
export const driveSync = async () => { await syncDrive(); return { problem } }
/** Something is waiting for Google Drive. Never throws, not waited for */
export function queueDrive() {
  if (!driveOn()) return
  if (queueOn()) enqueue('drive', {}, { unique: 'drive' }).catch(e => console.error('Google Drive:', e?.message ?? e)); else syncDrive()
}
