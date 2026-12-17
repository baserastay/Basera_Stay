// Renames property folders to match property names, then runs the S3 cleanup, in the background shortly after the site content changes (several saves in a row → one run).
import { s3Enabled, cleanupPropertyMedia, syncPropertyFolders } from './propertyStorage.js'

let timer = null, running = false, again = false
const DELAY_MS = 10_000

async function run() {
  if (running) { again = true; return }
  running = true
  try { await syncPropertyFolders() } catch (e) { console.error('S3 folder rename failed:', e?.message ?? e) }
  try {
    // imported here to avoid an import cycle (the services call scheduleMediaCleanup)
    const { legacyService } = await import('../modules/legacy/legacy.service.js')
    const { snapshotRepository } = await import('../modules/legacy/snapshot.model.js')
    const [content, backups] = await Promise.all([legacyService.getContent({ isAdmin: true }), snapshotRepository.allContentText()])
    await cleanupPropertyMedia(`${JSON.stringify(content)}\n${backups}`)
  } catch (e) { console.error('S3 cleanup failed:', e?.message ?? e) }
  finally { running = false; if (again) { again = false; scheduleMediaCleanup() } }
}

export function scheduleMediaCleanup() {
  if (!s3Enabled() || process.env.NODE_ENV === 'test') return
  clearTimeout(timer)
  timer = setTimeout(run, DELAY_MS)
  timer.unref?.()
}
