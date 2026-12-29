// Leads: one table for all sections. Rules kept here, whoever changes a lead (form, follow-up, file, website):
//   · stage always follows the category · a closed lead has no next follow-up · a lost lead has a reason
//   · an open lead that was followed up always gets a next date, so nobody is forgotten
import { query, tx, newId, isDuplicate, q, setClause } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'
import { indiaToday, isStayDate } from '../../utils/dates.js'
import { CLOSED, PRIORITIES, SECTIONS, SOURCES, STAGES, VISITORS, stepFor, stepOf, tagProblem } from './lead.catalog.js'
import { cleanPhone, isEmail, VIEWS } from './lead.validation.js'

// written by the system: in the history, but the card shows what the customer wanted instead
const FROM_FORM = 'Sent the website form', FROM_FILE = 'Added from a file'
const JSON_COLS = new Set(['tags'])
const GONE = 'This lead was deleted. Refresh the page.'
const OPEN = `l.stage NOT IN (${CLOSED.map(x => `'${x}'`).join(', ')})`
const last10 = col => `right(regexp_replace(${col}, '\\D', '', 'g'), 10)`
const digits = v => String(v ?? '').replace(/\D/g, '').slice(-10)
const escapeLike = s => s.replace(/[\\%_]/g, '\\$&')
const rows = async (sql, params) => (await query(sql, params)).rows

async function insert(table, v) {
  const cols = Object.keys(v)
  return (await rows(`INSERT INTO ${table} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, cols.map(k => (JSON_COLS.has(k) ? JSON.stringify(v[k]) : v[k]))))[0]
}
const event = (lead, kind, by, more = {}) => insert('lead_events', { id: newId(), leadId: lead.id, kind, day: indiaToday(), by, assignedTo: lead.assignedTo, ...more })
async function save(id, patch) {
  const params = [], sets = setClause(patch, params, JSON_COLS)
  params.push(id)
  return (await rows(`UPDATE leads SET ${[...sets, '"updatedAt" = now()'].join(', ')} WHERE id = $${params.length} RETURNING *`, params))[0]
}
const locked = async id => { const l = (await rows('SELECT * FROM leads WHERE id = $1 FOR UPDATE', [id]))[0]; if (!l) throw ApiError.notFound(GONE); return l }

/** the lead as it will be stored, all rules applied. old = {} for a new one */
function settle(source, old, patch) {
  const v = { ...patch }, now = { ...old, ...patch }, step = stepOf(source, now.category)
  if (!step) throw ApiError.badRequest(`Choose a lead status of ${SECTIONS[source].label}`)
  const wrong = tagProblem(source, now.tags ?? [])
  if (wrong) throw ApiError.badRequest(wrong)
  const moved = now.category !== old.category
  v.stage = step.stage
  if (moved && step.hot && !CLOSED.includes(old.stage) && (patch.priority ?? 'warm') === (old.priority ?? 'warm')) v.priority = 'hot'
  if (CLOSED.includes(step.stage)) { v.nextFollowUp = ''; v.waitingFor = '' }
  if (step.stage === 'lost') {
    // a reason written for another category ("Budget Not Suitable") does not count for this one
    const reason = patch.lostReason || (moved ? '' : old.lostReason) || (step.reason ? step.label : '')
    if (!reason) throw ApiError.badRequest('Write the reason why this lead was lost')
    v.lostReason = reason
  } else if (step.stage !== 'not_interested') v.lostReason = ''
  v.convertedAt = step.stage === 'converted' ? old.convertedAt ?? new Date() : null
  if (step.stage === 'site_visit' && !old.visitAt) v.visitAt = new Date()
  return v
}

/** "satyam" is stored as "Satyam" when that name is known already, so reports do not split one person or campaign in two */
async function known(col, value) {
  if (!value) return ''
  if (col === 'assignedTo') { const u = (await rows(`SELECT name FROM users WHERE role = 'admin' AND lower(name) = lower($1) LIMIT 1`, [value]))[0]; if (u) return u.name }
  return (await rows(`SELECT ${q(col)} AS v FROM leads WHERE lower(${q(col)}) = lower($1) ORDER BY "createdAt" LIMIT 1`, [value]))[0]?.v ?? value
}
/** leads of the same person: same number (either field) or same email; open ones first */
async function samePerson({ phone, whatsapp, email }, not = '') {
  const nums = [phone, whatsapp].map(digits).filter(Boolean)
  if (!nums.length && !email) return []
  return rows(`SELECT * FROM leads l WHERE id <> $3 AND ((${last10('phone')} = ANY($1) AND phone <> '') OR (${last10('whatsapp')} = ANY($1) AND whatsapp <> '') OR (email = $2 AND email <> ''))
    ORDER BY (${OPEN}) DESC, "createdAt" DESC`, [nums, email ?? '', not])
}
const sameText = l => `${l.name} is already in ${SECTIONS[l.source].label} (${stepOf(l.source, l.category)?.label ?? l.category}).`

const VIEW_SQL = today => ({
  today: `${OPEN} AND l."nextFollowUp" = ${today}`, overdue: `${OPEN} AND l."nextFollowUp" <> '' AND l."nextFollowUp" < ${today}`, upcoming: `${OPEN} AND l."nextFollowUp" > ${today}`,
  none: `${OPEN} AND l."nextFollowUp" = ''`, hot: `${OPEN} AND l.priority = 'hot' AND l."nextFollowUp" <= ${today}`, // '' (no date) counts too
  waiting: `${OPEN} AND (l."waitingFor" = 'customer' OR l.stage = 'no_response')`, visit: `l.stage = 'site_visit'`, negotiation: `l.stage = 'negotiation'`, decision: `${OPEN} AND l."waitingFor" = 'decision'`,
})
/** SQL for one category of a section (step, tag or mix) */
function categorySql(source, key, params) {
  const add = v => { params.push(v); return `$${params.length}` }, S = SECTIONS[source]
  if (S.steps.some(x => x.key === key)) return `l.category = ${add(key)}`
  const mix = S.mixes.find(x => x.key === key)
  if (mix) return `l.tags ?| ${add(mix.tags)}${mix.stages ? ` AND l.stage = ANY(${add(mix.stages)})` : ''}`
  if (S.tags.some(x => x.key === key)) return `l.tags ? ${add(key)}`
  throw ApiError.badRequest('Unknown category')
}
const VISIT_SQL = {
  visited: '"leadAt" IS NULL', one_property: '"leadAt" IS NULL AND jsonb_array_length(pages) >= 1', many_properties: '"leadAt" IS NULL AND jsonb_array_length(pages) >= 2',
  clicked: `"leadAt" IS NULL AND clicked <> ''`, retarget: `"leadAt" IS NULL AND (clicked <> '' OR jsonb_array_length(pages) >= 2)`,
}
const counts = (sql, more = '') => Object.entries(sql).map(([k, w]) => `(count(*) FILTER (WHERE ${w}))::int AS ${q(k)}`).join(', ') + more

export const leadService = {
  async options() {
    const [team, used, campaigns, waiting] = await Promise.all([
      rows(`SELECT name FROM users WHERE role = 'admin' AND status = 'active' ORDER BY name`), rows(`SELECT DISTINCT "assignedTo" AS v FROM leads WHERE "assignedTo" <> ''`), rows(`SELECT DISTINCT campaign AS v FROM leads WHERE campaign <> '' ORDER BY 1`),
      rows(`SELECT count(*)::int AS n FROM enquiries WHERE status <> 'closed' AND "leadAt" IS NULL`),
    ])
    return { stages: STAGES, closed: CLOSED, sections: SECTIONS, visitors: VISITORS, executives: [...new Set([...team.map(x => x.name), ...used.map(x => x.v)])].sort((a, b) => a.localeCompare(b)), campaigns: campaigns.map(x => x.v), oldEnquiries: waiting[0].n }
  },

  async list({ source, category, view, priority, assignedTo, campaign, search, page, limit }) {
    const params = [], parts = [], add = v => { params.push(v); return `$${params.length}` }
    if (source) parts.push(`l.source = ${add(source)}`)
    if (category) { if (!source) throw ApiError.badRequest('Choose a section first'); parts.push(categorySql(source, category, params)) }
    if (view) parts.push(VIEW_SQL(['today', 'overdue', 'upcoming', 'hot'].includes(view) ? add(indiaToday()) : '')[view])
    if (priority) parts.push(`l.priority = ${add(priority)}`)
    if (assignedTo) parts.push(assignedTo === '-' ? `l."assignedTo" = ''` : `l."assignedTo" = ${add(assignedTo)}`)
    if (campaign) parts.push(`l.campaign = ${add(campaign)}`)
    if (search) {
      const n = add(`%${escapeLike(search)}%`), num = /^[+\d\s().-]+$/.test(search) && digits(search).length >= 4 ? add(`%${digits(search)}%`) : ''
      parts.push(`(${['name', 'phone', 'whatsapp', 'email', 'campaign', 'property', 'location', 'requirements'].map(c => `l.${c} ILIKE ${n}`).join(' OR ')}${num && ` OR l.phone LIKE ${num} OR l.whatsapp LIKE ${num}`})`)
    }
    const w = parts.length ? `WHERE ${parts.map(p => `(${p})`).join(' AND ')}` : ''
    // follow-up lists: the longest waiting first; sections: the newest first
    const order = view ? `(l."nextFollowUp" = ''), l."nextFollowUp", array_position(ARRAY['hot','warm','cold'], l.priority), l."createdAt"` : 'l."leadDate" DESC, l."createdAt" DESC'
    const [items, total] = await Promise.all([
      rows(`SELECT l.*, (SELECT note FROM lead_events e WHERE e."leadId" = l.id AND note NOT IN ('', '${FROM_FORM}', '${FROM_FILE}') ORDER BY at DESC LIMIT 1) AS "lastNote" FROM leads l ${w} ORDER BY ${order}, l.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, (page - 1) * limit]),
      rows(`SELECT count(*)::int AS n FROM leads l ${w}`, params),
    ])
    return { items, meta: { page, limit, total: total[0].n, pages: Math.ceil(total[0].n / limit) } }
  },
  async get(id) {
    const [l, events] = await Promise.all([rows('SELECT * FROM leads WHERE id = $1', [id]), rows('SELECT * FROM lead_events WHERE "leadId" = $1 ORDER BY at DESC, id', [id])])
    if (!l[0]) throw ApiError.notFound(GONE)
    return { ...l[0], events }
  },
  /** numbers on the category buttons of one section */
  async summary(source) {
    const S = SECTIONS[source], params = [source], sql = Object.fromEntries([...S.steps, ...S.tags, ...S.mixes].map(c => [c.key, categorySql(source, c.key, params)]))
    const [n, v] = await Promise.all([rows(`SELECT ${counts(sql, ', count(*)::int AS "all"')} FROM leads l WHERE l.source = $1`, params), source === 'google' ? rows(`SELECT ${counts(VISIT_SQL)} FROM lead_visits`) : [null]])
    return { counts: n[0], visitors: v[0] }
  },
  queues: async () => (await rows(`SELECT ${counts(VIEW_SQL('$1'))} FROM leads l`, [indiaToday()]))[0],

  async create({ note, allowTwice, ...data }, by) {
    if (!data.phone && !data.whatsapp && !data.email && data.source !== 'instagram') throw ApiError.badRequest('Enter a contact number, WhatsApp number or email')
    return tx(async () => {
      if (!allowTwice) { const same = (await samePerson(data))[0]; if (same) throw ApiError.conflict(sameText(same)) }
      const v = settle(data.source, {}, data), today = indiaToday()
      const l = await insert('leads', { id: newId(), ...v, leadDate: v.leadDate || today, nextFollowUp: CLOSED.includes(v.stage) ? '' : v.nextFollowUp || today /* a new lead is called today */, campaign: await known('campaign', v.campaign), assignedTo: await known('assignedTo', v.assignedTo), createdBy: by })
      await event(l, 'created', by, { note, to: l.category })
      return l
    })
  },
  async update(id, patch, by) {
    return tx(async () => {
      const old = await locked(id), v = settle(old.source, old, patch)
      for (const k of ['campaign', 'assignedTo']) if (v[k] !== undefined) v[k] = await known(k, v[k])
      if (v.leadDate === '') delete v.leadDate
      const l = await save(id, v)
      if (old.category !== l.category) await event(l, 'change', by, { from: old.category, to: l.category, note: l.lostReason })
      if (old.assignedTo !== l.assignedTo) await event(l, 'assigned', by, { from: old.assignedTo, to: l.assignedTo })
      return l
    })
  },
  async followUp(id, { channel, note, ...patch }, by) {
    return tx(async () => {
      const old = await locked(id), today = indiaToday(), v = settle(old.source, old, patch)
      if (!CLOSED.includes(v.stage)) {
        if (!v.nextFollowUp) throw ApiError.badRequest('Choose the next follow-up date, or close the lead (converted, not interested or lost)')
        if (v.nextFollowUp < today) throw ApiError.badRequest('The next follow-up date is in the past')
      }
      const l = await save(id, { ...v, lastFollowUp: today })
      await event(l, 'follow_up', by, { channel, note, ...(old.category !== l.category && { from: old.category, to: l.category }) })
      return l
    })
  },
  async remove(id) { if (!(await query('DELETE FROM leads WHERE id = $1', [id])).rowCount) throw ApiError.notFound('This lead is already deleted') },

  /** up to 200 rows of a file. Nobody is added twice; what cannot be read is told by row (0 = first) */
  async importRows({ source, category, tags, campaign, assignedTo, rows: list }, by) {
    if (!stepOf(source, category)) throw ApiError.badRequest('Choose the category of these leads')
    return tx(async () => {
      const today = indiaToday(), out = { added: 0, duplicates: 0, problems: [] }, names = new Map()
      const spelled = async (col, v) => { const k = `${col}:${v.toLowerCase()}`; if (!names.has(k)) names.set(k, await known(col, v)); return names.get(k) }
      for (const [i, r] of list.entries()) {
        const t = k => r[k].replace(/\u0000/g, '').trim(), extra = []
        const num = k => { const v = t(k).replace(/^p:/i, ''), c = cleanPhone(v); if (v && !c) extra.push(`${k === 'phone' ? 'Number' : 'WhatsApp'} in the file: ${v}`); return c }
        const phone = num('phone'), whatsapp = num('whatsapp'), mail = t('email').toLowerCase(), email = isEmail(mail) ? mail : ''
        if (mail && !email) extra.push(`Email in the file: ${mail}`)
        const reach = phone || whatsapp || email
        if (!reach && !(source === 'scraping' && (extra.length || t('name'))) && !(source === 'instagram' && t('name'))) { out.problems.push({ row: i, error: extra[0] ? `${extra[0]} (not valid)` : 'No phone number or email' }); continue }
        if (reach && (await samePerson({ phone, whatsapp, email })).length) { out.duplicates++; continue }
        const v = settle(source, {}, { category: !reach && source === 'scraping' ? 'invalid' : category, tags, priority: PRIORITIES.find(p => p === t('priority').toLowerCase()) ?? 'warm', lostReason: '' })
        if (v.stage === 'lost' && !v.lostReason) v.lostReason = 'Not given in the file'
        const l = await insert('leads', {
          id: newId(), source, category: v.category, tags: v.tags, stage: v.stage, priority: v.priority, lostReason: v.lostReason, convertedAt: v.convertedAt ?? null, visitAt: v.visitAt ?? null,
          name: (t('name') || phone || whatsapp || email).slice(0, 120), phone, whatsapp, email, campaign: await spelled('campaign', (t('campaign') || campaign).slice(0, 120)), assignedTo: await spelled('assignedTo', (t('assignedTo') || assignedTo).slice(0, 80)),
          property: t('property').slice(0, 200), budget: t('budget').slice(0, 80), location: t('location').slice(0, 150), requirements: [t('requirements'), ...extra].filter(Boolean).join('\n').slice(0, 3000),
          leadDate: isStayDate(t('leadDate')) ? t('leadDate') : today, nextFollowUp: !CLOSED.includes(v.stage) && isStayDate(t('nextFollowUp')) ? t('nextFollowUp') : '', createdBy: by,
        })
        await event(l, 'created', by, { note: FROM_FILE, to: l.category })
        out.added++
      }
      return out
    })
  },

  /**
   * A website enquiry becomes a lead. Someone who is an open lead already (from any ad) is not added again: the enquiry goes into
   * their history and they are due today. visit = the visit that sent the form: it knows which ad the person came from.
   */
  async fromEnquiry(e, { visit = null, old = false } = {}) {
    const today = indiaToday(), who = { phone: cleanPhone(e.phone), email: (e.email ?? '').toLowerCase() }
    const text = [e.message, e.checkIn && `Dates: ${e.checkIn}${e.checkOut ? ` to ${e.checkOut}` : ''}`, e.guests && `Guests: ${e.guests}`].filter(Boolean).join('\n').slice(0, 3000)
    return tx(async () => {
      await query('UPDATE enquiries SET "leadAt" = now() WHERE id = $1', [e.id])
      const v = visit && (await rows('UPDATE lead_visits SET "leadAt" = now() WHERE id = $1 RETURNING source, campaign', [visit]))[0]
      const same = (await samePerson(who)).find(l => !CLOSED.includes(l.stage))
      if (same) {
        await event(same, 'enquiry', 'Website', { note: text || 'Sent the website form again', to: e.id })
        return save(same.id, old ? {} : { nextFollowUp: today, waitingFor: '' })
      }
      const source = SOURCES.includes(v?.source) ? v.source : 'google', tags = []
      if (source === 'google') {
        tags.push('form_enquiry')
        if (e.source === 'property' || e.propertyTitle || e.checkIn) tags.push('form_property')
        if (e.propertyId) tags.push('form_specific')
        if (/\bcall\s*-?\s*(me\s+)?back\b|\bcall me\b|\bphone me\b/i.test(e.message ?? '')) tags.push('form_callback')
      }
      const step = stepFor(source, old && e.status === 'contacted' ? 'contacted' : 'new')
      const l = await insert('leads', {
        id: newId(), source, category: step.key, stage: step.stage, tags, name: e.name, phone: who.phone, email: isEmail(who.email) ? who.email : '', campaign: await known('campaign', v?.campaign ?? ''), property: e.propertyTitle ?? '',
        requirements: [text, e.phone && !who.phone && `Phone as typed: ${e.phone}`].filter(Boolean).join('\n'), leadDate: indiaToday(new Date(e.createdAt)), nextFollowUp: old ? '' : today, enquiryId: e.id, createdBy: 'Website',
      })
      await event(l, 'created', 'Website', { note: FROM_FORM, to: l.category })
      return l
    })
  },
  /** enquiries from before the leads existed (closed ones are done with) */
  async addOldEnquiries() {
    const list = await rows(`SELECT * FROM enquiries WHERE status <> 'closed' AND "leadAt" IS NULL ORDER BY "createdAt"`)
    for (const e of list) await this.fromEnquiry(e, { old: true }).catch(x => { if (!isDuplicate(x)) throw x }) // added by someone else at this moment
    return { added: list.length }
  },

  // ---- website visitors ----
  async visit({ visit, page, clicked, from = '', campaign = '' }) {
    const f = from.toLowerCase(), source = /instagram|^ig$|facebook|^fb$|meta/.test(f) ? 'instagram' : /whatsapp|^wa$/.test(f) ? 'whatsapp' : ''
    await query(`INSERT INTO lead_visits AS v (id, pages, clicked, source, campaign) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO UPDATE SET
      pages = CASE WHEN v.pages @> $2 OR jsonb_array_length(v.pages) >= 50 THEN v.pages ELSE v.pages || $2 END, clicked = CASE WHEN $3 IN ('', 'contact') AND v.clicked <> '' THEN v.clicked ELSE $3 END, "updatedAt" = now()`,
    [visit, JSON.stringify(page ? [page] : []), clicked ?? '', source, campaign.replace(/[\u0000-\u001f]/g, '')])
  },
  async visits({ category, page, limit }) {
    const w = VISIT_SQL[category]
    if (!w) throw ApiError.badRequest('Unknown category')
    const [items, n] = await Promise.all([rows(`SELECT id, pages, clicked, source, campaign, "createdAt", "updatedAt" FROM lead_visits WHERE ${w} ORDER BY "createdAt" DESC, id LIMIT $1 OFFSET $2`, [limit, (page - 1) * limit]), rows(`SELECT count(*)::int AS n FROM lead_visits WHERE ${w}`)])
    return { items, meta: { page, limit, total: n[0].n, pages: Math.ceil(n[0].n / limit) } }
  },
  removeOldVisits: () => query(`DELETE FROM lead_visits WHERE "createdAt" < now() - interval '90 days'`),

  /** Dashboard. Leads are counted by the day they came in; follow-ups by the day they were done; what is waiting: as of now */
  async report({ from, to }) {
    const p = [from || '0000', to || '9999'], IN = `l."leadDate" BETWEEN $1 AND $2`
    const num = `count(*)::int AS total, (count(*) FILTER (WHERE l.stage = 'new'))::int AS new, (count(*) FILTER (WHERE l.stage IN ('interested', 'site_visit', 'negotiation', 'converted')))::int AS interested,
      (count(*) FILTER (WHERE l.stage = 'not_interested'))::int AS "notInterested", (count(*) FILTER (WHERE l.priority = 'hot'))::int AS hot, (count(*) FILTER (WHERE l.priority = 'warm'))::int AS warm, (count(*) FILTER (WHERE l.priority = 'cold'))::int AS cold,
      (count(*) FILTER (WHERE l."visitAt" IS NOT NULL))::int AS visits, (count(*) FILTER (WHERE l.stage = 'converted'))::int AS converted, (count(*) FILTER (WHERE l.stage = 'lost'))::int AS lost, (count(*) FILTER (WHERE ${OPEN}))::int AS open`
    const [total, sources, people, campaigns, done, queues] = await Promise.all([
      rows(`SELECT ${num} FROM leads l WHERE ${IN}`, p), rows(`SELECT source, ${num} FROM leads l WHERE ${IN} GROUP BY source`, p),
      rows(`SELECT l."assignedTo" AS name, ${num} FROM leads l WHERE ${IN} GROUP BY 1`, p),
      rows(`SELECT l.campaign, l.source, ${num} FROM leads l WHERE ${IN} AND l.campaign <> '' GROUP BY 1, 2 ORDER BY converted DESC, total DESC, 1 LIMIT 50`, p),
      rows(`SELECT "assignedTo" AS name, count(*)::int AS n FROM lead_events WHERE kind = 'follow_up' AND day BETWEEN $1 AND $2 GROUP BY 1`, p), this.queues(),
    ])
    const none = Object.fromEntries(Object.keys(total[0]).map(k => [k, 0])), names = [...new Set([...people, ...done].map(x => x.name))]
    return {
      total: { ...total[0], followUps: done.reduce((t, x) => t + x.n, 0), pending: queues.today + queues.overdue }, queues,
      sources: SOURCES.map(source => ({ ...none, source, ...sources.find(x => x.source === source) })), campaigns,
      people: names.map(name => ({ ...none, name, ...people.find(x => x.name === name), followUps: done.find(x => x.name === name)?.n ?? 0 })).sort((a, b) => !a.name - !b.name || b.converted - a.converted || b.total - a.total || a.name.localeCompare(b.name)),
    }
  },
}
if (VIEWS.some(v => !VIEW_SQL('')[v]) || VISITORS.some(v => !VISIT_SQL[v.key])) throw new Error('A follow-up list has no rule')
