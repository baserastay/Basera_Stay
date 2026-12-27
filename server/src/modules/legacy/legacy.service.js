// Compatibility layer: the existing Next.js frontend reads/writes the whole site as ONE "content" object
// (GET/PUT /api/content). This service builds that object from PostgreSQL and saves it back,
// so the current admin panel and website work unchanged on top of the new backend.
import { stayTypesSchema } from '../settings/settings.validation.js'
import { tx } from '../../config/db.js'
import { propertyRepository } from '../properties/property.repository.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { ApiError } from '../../utils/ApiError.js'
import { duplicateCodeMessage, assignCodes, codeError, detailsError } from '../../utils/propertyCode.js'
import { directionsTo, learnPlaces } from '../../utils/directions.js'
import { commonStrictRules, publicProperty, ADMIN_ONLY_FIELDS } from '../../utils/strictRules.js'
import { withBookingDates } from '../bookings/booking.dates.js'
import { snapshotRepository } from './snapshot.model.js'
import { contentBody } from './legacy.validation.js'
import { scheduleMediaCleanup } from '../../utils/mediaCleanup.js'

// Everything in a full save happens in one PostgreSQL transaction: all of it is saved, or nothing is.
const inTransaction = fn => tx(() => fn(undefined))

const KEEP_BACKUPS = 20

// Keeps what the site looked like right before a full save, so any save can be undone
async function snapshot() {
  const content = JSON.parse(JSON.stringify(await legacyService.getContent({ isAdmin: true })))
  // Saving again without changing anything must not push older, different backups out of the list
  const same = ({ version, nextPropertyId, ...rest }) => JSON.stringify(rest)
  const last = await snapshotRepository.latest()
  if (last && same(last.content) === same(content)) return
  await snapshotRepository.create({ version: content.version, properties: content.properties.length, trash: content.trash.length, content })
  await snapshotRepository.prune(KEEP_BACKUPS)
}

// Deleted tags (in Recovery) are only for the admin panel
const stayTypesFor = (raw, isAdmin) => {
  const { trash, ...st } = stayTypesSchema.parse(raw ?? {})
  return isAdmin ? { ...st, trash } : st
}

export const legacyService = {
  async getContent({ isAdmin }) {
    const [settings, live, trash] = await Promise.all([
      settingsRepository.get(),
      isAdmin ? propertyRepository.listLive() : propertyRepository.listPublic(),
      isAdmin ? propertyRepository.listTrash() : [],
    ])
    const s = settings.toJSON()
    return {
      version: String(s.contentVersion ?? 0), hero: s.hero, trustedBy: s.trustedBy, reviews: s.reviews, contact: s.contact, stayTypes: stayTypesFor(s.stayTypes, isAdmin), texts: s.texts ?? {},
      // visitors: with the dates of confirmed bookings. The admin gets only the dates blocked by hand (they are saved back)
      properties: isAdmin ? live.map(p => ({ ...p.toJSON(), directionsUrl: directionsTo(p).url })) : await withBookingDates(live.map(publicProperty)), trash: trash.map(p => p.toJSON()),
      // id a new property must get: one that was never used, even by a permanently deleted property
      ...(isAdmin && { strictRules: commonStrictRules(settings.strictRules) }),
      ...(isAdmin && { nextPropertyId: String(Math.max(settings.propertySeq ?? 0, ...[...live, ...trash].map(p => propertyRepository.numericId(p.publicId))) + 1) }),
    }
  },

  async saveContent(c, { force = false, keepOtherTrash = false } = {}) {
    const docs = []
    const add = (p, extra) => { const { id, deletedAt, ...fields } = p; docs.push({ ...fields, publicId: id, ...extra }) }
    c.properties.forEach((p, i) => add(p, { order: i + 1, deletedAt: null }))
    c.trash.forEach(p => add(p, { order: 0, deletedAt: p.deletedAt && !Number.isNaN(Date.parse(p.deletedAt)) ? new Date(p.deletedAt) : new Date() }))
    if (new Set(docs.map(d => d.publicId)).size !== docs.length) throw ApiError.badRequest('Two properties have the same id')
    {
      const prefix = c.contact?.codePrefix ?? (await settingsRepository.get()).contact?.codePrefix
      const kept = keepOtherTrash ? [...docs, ...(await propertyRepository.listTrash()).filter(t => !docs.some(d => d.publicId === t.publicId))] : docs
      // FM / HL / AB codes. A typed code that does not fit is refused; a missing one (or any, in a backup restore) gets the next free one
      if (!force) { const bad = docs.map(codeError).find(Boolean); if (bad) throw ApiError.badRequest(bad) }
      if (!force) { const was = new Map((await propertyRepository.all()).map(p => [p.publicId, p])), wrong = docs.map(d => detailsError(d, was.get(d.publicId))).find(Boolean); if (wrong) throw ApiError.badRequest(wrong) }
      assignCodes(kept) // docs are changed in place
      const dup = duplicateCodeMessage(kept, prefix)
      if (dup) throw ApiError.badRequest(dup)
    }
    await learnPlaces(docs.filter(d => !d.deletedAt).map(d => d.mapUrl)) // new map links: the website shows directions at once
    // only the sections that were sent are written
    const sections = Object.fromEntries(['hero', 'trustedBy', 'reviews', 'contact', 'stayTypes', 'texts', 'strictRules'].filter(k => c[k] !== undefined).map(k => [k, c[k]]))
    const result = await inTransaction(async session => {
      // Optimistic lock: refuse to overwrite changes saved from another tab/device in the meantime
      const current = await settingsRepository.get()
      const cur = current.contentVersion ?? 0
      if (!force && c.version !== String(cur))
        throw new ApiError(409, 'The content was changed in another tab or by another admin. Copy your edits, click the Basera logo to refresh, then save again.')
      await snapshot(session)
      // admin-only fields that were not sent (a backup from before they existed) stay as they are
      if (docs.some(d => ADMIN_ONLY_FIELDS.some(k => d[k] === undefined))) {
        const stored = new Map((await propertyRepository.all()).map(p => [p.publicId, p]))
        for (const d of docs) for (const k of ADMIN_ONLY_FIELDS) d[k] ??= stored.get(d.publicId)?.[k] ?? undefined
      }
      // ids in this save and ids already in the database are "used" from now on, even if this save deletes them
      const maxId = Math.max(await propertyRepository.maxNumericId(session), ...docs.map(d => propertyRepository.numericId(d.publicId)))
      const version = await settingsRepository.saveSections(sections, maxId)
      await propertyRepository.replaceAll(docs, session, { keepOtherTrash })
      return { version: String(version) }
    })
    scheduleMediaCleanup() // photos removed by this save are deleted from S3 (unless a backup still uses them)
    return result
  },

  // Backups (admin): list without the heavy content, and restore one
  async listBackups() {
    const list = await snapshotRepository.listMeta()
    return list.map(b => ({ id: b.id, createdAt: b.createdAt, version: b.version, properties: b.properties, trash: b.trash }))
  },
  async restoreBackup(id) {
    const b = await snapshotRepository.findById(id)
    if (!b) throw ApiError.notFound('Backup not found')
    const parsed = contentBody.safeParse(b.content)
    if (!parsed.success) throw ApiError.badRequest(`This backup cannot be restored (${parsed.error.issues[0].path.join('.')}: ${parsed.error.issues[0].message})`)
    // force: the backup's own version is old by definition. The current state is backed up first, so a restore can be undone too.
    // Recovery items that are newer than the backup stay in Recovery (a restore never destroys anything)
    return this.saveContent(parsed.data, { force: true, keepOtherTrash: true })
  },
}
