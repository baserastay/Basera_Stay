import { enqueue, queueOn } from './jobs.js'
// Renames property folders to match property names, then runs the S3 cleanup, in the background shortly after the site content changes (several saves in a row → one run).
import { s3Enabled, cleanupPropertyMedia, syncPropertyFolders } from './propertyStorage.js'

const DELAY_MS = 10_000

/** the job "media-cleanup" (background.js); one server at a time */
export async function runMediaCleanup() {
  try { await syncPropertyFolders() } catch (e) { console.error('S3 folder rename failed:', e?.message ?? e) }
  try {
    // imported here to avoid an import cycle (the services call scheduleMediaCleanup)
    const { legacyService } = await import('../modules/legacy/legacy.service.js')
    const { snapshotRepository } = await import('../modules/legacy/snapshot.model.js')
    const { draftsText } = await import('../modules/drafts/draft.routes.js')
    // drafts first: one that becomes a property meanwhile is then found in the content
    const drafts = await draftsText()
    const [content, backups] = await Promise.all([legacyService.getContent({ isAdmin: true }), snapshotRepository.allContentText()])
    await cleanupPropertyMedia(`${JSON.stringify(content)}\n${backups}\n${drafts}`)
  } catch (e) { console.error('S3 cleanup failed:', e?.message ?? e) }
  try { const { refreshLooks } = await import('./mediaLibrary.js'); await refreshLooks() } catch (e) { console.error('Looking at the photos in S3 failed:', e?.message ?? e) }
}

export function scheduleMediaCleanup() {
  if (!s3Enabled() || process.env.NODE_ENV === 'test') return
  if (queueOn()) enqueue('media-cleanup', {}, { unique: 'media-cleanup', delayMs: DELAY_MS }).catch(e => console.error('S3 cleanup:', e?.message ?? e))
}
