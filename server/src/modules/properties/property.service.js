import { learnPlaces } from '../../utils/directions.js'
import { propertyRepository as repo, MAX_PROPERTIES, MAX_BOOKED_DATES } from './property.repository.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { ApiError } from '../../utils/ApiError.js'
import { isDuplicate } from '../../config/db.js'
import { duplicateCodeMessage, assignCodes, codeError, codeFits, detailsError, codeLetters } from '../../utils/propertyCode.js'
import { FARM_EXTRAS } from '../../utils/strictRules.js'
import { scheduleMediaCleanup } from '../../utils/mediaCleanup.js'

const uniqSorted = a => [...new Set(a)].sort()

// Keep the card in sync with the page when the admin leaves card fields empty
function withDefaults(p) {
  const out = { ...p }
  if (out.bookedDates) out.bookedDates = uniqSorted(out.bookedDates)
  if ('title' in out && !out.cardTitle) out.cardTitle = out.title
  if ('location' in out && !out.cardLocation) out.cardLocation = out.location
  if ('price' in out && !out.cardPrice && out.price) out.cardPrice = `${out.price} / night`
  if ('images' in out && !out.coverImage) out.coverImage = out.images[0] ?? ''
  return out
}

// Every change here is a content change: bump the version so an admin panel that loaded the site BEFORE it
// gets "changed elsewhere" (409) on Save instead of silently putting the old data back.
const changed = async result => { await settingsRepository.bumpVersion(); scheduleMediaCleanup(); return result }
// the property as it would be saved must not share its code with another one (live or in Recovery)
// p's code is fixed first: a missing / badly formed / wrong-type code (FM on a hotel…) becomes the next free one of its type
async function checkCode(p) {
  { const err = codeError(p); if (err) throw ApiError.badRequest(err) }
  const [live, trash, s] = await Promise.all([repo.listLive(), repo.listTrash(), settingsRepository.get()])
  { const others = [...live, ...trash].filter(x => x.publicId !== p.publicId).map(x => ({ ...x })), me = { ...p }; assignCodes([...others, me]); p.code = me.code }
  const dup = duplicateCodeMessage([...live, ...trash].filter(x => x.publicId !== p.publicId).concat(p), s.contact?.codePrefix)
  if (dup) throw ApiError.badRequest(dup)
}
const checkDetails = (p, old) => { const err = detailsError(p, old); if (err) throw ApiError.badRequest(err) }
const tooMany = () => ApiError.badRequest(`You can have at most ${MAX_PROPERTIES} properties. Delete some first.`)

async function getLive(id) {
  const p = await repo.findByPublicId(id)
  if (!p || p.deletedAt) throw ApiError.notFound('Property not found')
  return p
}

export const propertyService = {
  listPublic: () => repo.listPublic(),
  async getPublic(id) {
    const p = await repo.findPublicByPublicId(id)
    if (!p) throw ApiError.notFound('Property not found')
    return p
  },
  async listAdmin({ includeTrash }) {
    const [live, trash] = await Promise.all([repo.listLive(), includeTrash ? repo.listTrash() : []])
    return includeTrash ? { properties: live, trash } : live
  },
  async create(data) {
    checkDetails(data)
    await learnPlaces([data.mapUrl])
    if ((await repo.count({ deletedAt: null })) >= MAX_PROPERTIES) throw tooMany()
    for (let attempt = 0; ; attempt++) {
      const [publicId, order] = await Promise.all([repo.nextPublicId(), repo.maxOrder()])
      const probe = { ...data, publicId }
      await checkCode(probe)
      const extras = data.paidExtras ?? (codeLetters(data) === 'FM' ? FARM_EXTRAS : [])
      try { return await changed(await repo.create({ ...withDefaults(data), paidExtras: extras, code: probe.code, publicId, order: order + 1 })) }
      catch (e) { if (!isDuplicate(e) || attempt >= 3) throw e } // two admins created at the same moment → try the next id
    }
  },
  async update(id, patch) {
    const cur = await getLive(id)
    checkDetails({ ...cur, ...patch }, cur)
    await learnPlaces([patch.mapUrl])
    if (['code', 'title', 'propertyType', 'roomTypes'].some(k => k in patch)) {
      const probe = { ...cur, ...patch, publicId: cur.publicId }
      if (!('code' in patch) && !codeFits(probe)) probe.code = '' // type changed, code not sent → next free code of the new type
      await checkCode(probe)
      if (probe.code !== cur.code) patch = { ...patch, code: probe.code }
    }
    return changed(await repo.update(id, withDefaults(patch)))
  },
  async setHidden(id, hidden) { await getLive(id); return changed(await repo.update(id, { hidden })) },
  async softDelete(id) { await getLive(id); return changed(await repo.update(id, { deletedAt: new Date() })) },
  async restore(id) {
    const p = await repo.findByPublicId(id)
    if (!p || !p.deletedAt) throw ApiError.notFound('Property is not in Recovery')
    if ((await repo.count({ deletedAt: null })) >= MAX_PROPERTIES) throw tooMany()
    return changed(await repo.update(id, { deletedAt: null, order: (await repo.maxOrder()) + 1 }))
  },
  async purge(id) {
    await settingsRepository.raisePropertySeq(repo.numericId(id)) // its id must never be given to another property
    const r = await repo.purge(id)
    if (!r.deletedCount) throw ApiError.badRequest('Only properties in Recovery can be deleted permanently')
    await changed()
  },
  async availability(id, dates) {
    await getLive(id)
    const p = await repo.changeBookedDates(id, dates)
    if (!p) { await getLive(id); throw ApiError.badRequest(`A property can have at most ${MAX_BOOKED_DATES} blocked dates`) }
    return changed(p)
  },
  async reorder(ids) {
    const live = await repo.listLive()
    const known = new Set(live.map(p => p.publicId))
    if (ids.length !== known.size || !ids.every(i => known.has(i))) throw ApiError.badRequest('Order must list every property exactly once')
    await repo.setOrder(ids)
    return changed(await repo.listLive())
  },
}
