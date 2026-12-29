import crypto from 'node:crypto'
import { enquiryRepository as repo } from './enquiry.repository.js'
import { ApiError } from '../../utils/ApiError.js'
import { propertyRepository } from '../properties/property.repository.js'
import { isDuplicate } from '../../config/db.js'
import { notifyWhatsApp } from '../../utils/whatsapp.js'
import { leadService } from '../leads/lead.service.js'
import { maxGuestsOf } from '../../utils/people.js'

const guestsLow = v => { const n = Number((v ?? '').match(/\d+/)?.[0]); return n > 0 ? n : null }

const DEDUPE_MS = 10 * 60_000
const DEDUPE_FIELDS = ['name', 'phone', 'email', 'propertyId', 'propertyTitle', 'checkIn', 'checkOut', 'guests', 'message', 'source']

export const enquiryService = {
  // The same form sent again within 10 minutes (double click, retry, page reload) returns the first enquiry.
  // A unique index on dedupeKey makes this hold even for requests arriving at the same moment.
  async create(data, user) {
    const { website, visit, ...rest } = data
    // never accept more people than the property allows (the website forms check this too; this stops anything that skips them)
    if (rest.propertyId && rest.guests) {
      const p = await propertyRepository.findByPublicId(rest.propertyId)
      const cap = maxGuestsOf(p?.guests)
      if (cap && (guestsLow(rest.guests) ?? 0) > cap) throw ApiError.badRequest(`This property allows maximum ${cap} guests`)
    }
    const dedupeKey = crypto.createHash('sha256').update(JSON.stringify(DEDUPE_FIELDS.map(f => rest[f] ?? null))).digest('hex')
    await repo.releaseDedupeKeys(dedupeKey, new Date(Date.now() - DEDUPE_MS))
    // looked up first, so this also holds if the unique index is ever missing (the index covers same-instant requests)
    const already = await repo.findByDedupeKey(dedupeKey)
    if (already) return already
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await repo.create({ ...rest, user: user?._id, dedupeKey })
        // also a lead (Admin → Leads). The enquiry itself is stored already: a problem here must not turn the guest away
        await leadService.fromEnquiry(created, { visit }).catch(e => console.error('Enquiry could not be added to the leads:', e?.message ?? e))
        notifyWhatsApp(created) // only for new enquiries, not repeats; runs in the background
        return created
      }
      catch (e) {
        if (!isDuplicate(e) || attempt >= 2) throw e
        const existing = await repo.findByDedupeKey(dedupeKey)
        if (existing) return existing
      }
    }
  },
  async list(q) { const { items, total } = await repo.list(q); return { items, meta: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) } } },
  counts: () => repo.counts(),
  // following up on an enquiry (status, note) also means it was read; an earlier read time is kept
  async update(id, { read, ...patch }) {
    const now = await repo.findById(id)
    const seen = read ?? ((patch.status && patch.status !== 'new') || patch.adminNote ? true : undefined)
    if (seen === false) patch.readAt = null
    else if (seen && !now?.readAt) patch.readAt = new Date()
    const e = await repo.update(id, patch); if (!e) throw ApiError.notFound('Enquiry not found'); return e
  },
  async remove(id) { if (!(await repo.delete(id))) throw ApiError.notFound('Enquiry not found') },
}
