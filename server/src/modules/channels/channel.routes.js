// Channel Manager in the admin panel (/api/v1/admin/channels) and the two addresses the outside services call (/api/v1/channels).
import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from '../../utils/zod.js'
import { env } from '../../config/env.js'
import { isDuplicate, isId, newId, query } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { hookLimiter } from '../../middlewares/rateLimit.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { queueOn } from '../../utils/jobs.js'
import { indiaToday, isValidDate } from '../../utils/dates.js'
import { open, seal } from '../../utils/secretBox.js'
import { propertyRepository } from '../properties/property.repository.js'
import { activeBookings, nightsOf, takenNights, wholePlace } from '../bookings/booking.dates.js'
import { CHANNELS, OWN, PROVIDERS, channelOf, listedOn, ownSite, platformName, sameSite, siteKeyOf, siteLabel } from './channel.catalog.js'
import { ChannelError, tellSites } from './channel.log.js'
import * as channex from './channel.channex.js'
import * as mytravaly from './channel.mytravaly.js'
import { calendarUrlProblem, fetchCalendar, nextDay, runsOf } from './channel.ical.js'
import { LONGEST, READ_MINUTES, account, askCalendar, askPull, conflicts, freeRooms, linkById, longClosed, pullChannex, refreshChannex, serveCalendar, syncNow, withoutRoom } from './channel.sync.js'

// a problem at the other side is told as it is
const said = fn => async (req, res) => { try { return await fn(req, res) } catch (e) { throw e instanceof ChannelError ? new ApiError(422, e.message) : e } }
const HOOK = '/api/v1/channels/channex/webhook'
/** can the booking sites reach this website? Not while it runs on this computer */
const online = () => env.siteUrl.startsWith('https://') && !/^https:\/\/(localhost|127\.|10\.|192\.168\.|\[::1\])/.test(env.siteUrl)

const service = {
  async overview() {
    const [accs, links, props, clashes, noRoom, failed, own, hidden, logos, closed] = await Promise.all([
      query('SELECT provider, config, state, error, "checkedAt", "pulledAt" FROM channel_accounts'),
      query(`SELECT id, provider, channel, account, "accountName", "propertyId", room, "remoteProperty", "remoteRoom", "remoteName", token, "sentAt", "readAt", "triedAt", error, "readError", "errorAt", secret IS NOT NULL AS "hasImport", ignored, "createdBy",
        (SELECT count(*)::int FROM sync_logs s WHERE s."linkId" = channel_links.id AND s.direction = 'out' AND s.status <> 'synced') AS waiting FROM channel_links ORDER BY "createdAt"`),
      propertyRepository.listLive(), conflicts(), withoutRoom(), openProblems(), ownNames(), query('SELECT "propertyId", channel FROM channel_hidden'), query(`SELECT name, logo FROM channel_sites WHERE logo <> ''`), longClosed(),
    ])
    const by = Object.fromEntries(accs.rows.map(a => [a.provider, a])), cx = by.channex, mt = by.mytravaly
    return {
      online: online(), readMinutes: READ_MINUTES,
      accounts: {
        channex: cx ? { environment: cx.config.environment, keyEnd: cx.config.keyEnd, error: cx.error, checkedAt: cx.checkedAt, pulledAt: cx.pulledAt, instant: !!cx.state.webhookId, channels: (cx.state.channels ?? []).map(c => ({ ...c, key: siteKeyOf(c, own) })) } : null,
        mytravaly: mt ? { managerId: mt.config.managerId, apiUrl: mt.config.apiUrl, keyEnd: mt.config.keyEnd, error: mt.error, checkedAt: mt.checkedAt } : null,
      },
      channels: [...CHANNELS, ...own.map(ownSite)].map(({ key, name, methods, note, api, own: mine }) => ({ key, name, methods, note, api, own: !!mine, logo: (mine && logos.rows.find(l => l.name === name)?.logo) || '' })),
      links: links.rows.map(({ token, ignored, ...l }) => ({ ...l, notCopied: runsOf(ignored).filter(r => nightsOf(r.from, r.to).length > LONGEST), ...(token && { exportUrl: `${env.siteUrl}/api/v1/channels/ical/${token}.ics` }) })),
      properties: props.map(p => ({ id: p.publicId, code: p.code, title: p.title, rooms: wholePlace(p) ? null : (p.roomTypes ?? []).map(r => ({ name: r.name, count: r.count })), listedOn: p.hidden ? [] : listedOn(p) })),
      hidden: hidden.rows, conflicts: clashes, withoutRoom: noRoom, failed, closedThere: closed,
    }
  },

  /** A booking site that is not in the list */
  async addSite({ name, propertyId, logo = '' }, by) {
    const known = [...CHANNELS.map(c => c.name), 'Goibibo', 'Offline', 'Website', ...(await ownNames())].find(n => sameSite(n, name)) ?? CHANNELS.find(c => sameSite(c.name, platformName(name)))?.name
    const back = propertyId && [...CHANNELS, ...(await ownNames()).map(ownSite)].find(c => c.name === known)
    if (back && (await query('DELETE FROM channel_hidden WHERE "propertyId" = $1 AND channel = $2', [propertyId, back.key])).rowCount) return { key: back.key, name: back.name } // it was only taken off the list here
    if (known) throw ApiError.conflict(['Offline', 'Website'].includes(known) ? 'Choose another name' : known === 'Goibibo' ? 'Goibibo is connected together with MakeMyTrip' : `${known} is already in the list`)
    await query('INSERT INTO channel_sites (name, "createdBy", logo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [name, by, logo])
    return { key: OWN + name, name }
  },
  async setLogo(name, logo) { if (!(await query('UPDATE channel_sites SET logo = $2 WHERE name = $1', [name, logo])).rowCount) throw ApiError.notFound('This site is not in the list any more') },
  async removeSite(name) {
    if ((await query('SELECT 1 FROM channel_links WHERE channel = $1', [OWN + name])).rowCount) throw ApiError.conflict(`${name} is still connected to a property. Remove those connections first.`)
    if (!(await query('DELETE FROM channel_sites WHERE name = $1', [name])).rowCount) throw ApiError.notFound('This site is not in the list any more')
    await query('DELETE FROM channel_hidden WHERE channel = $1', [OWN + name])
  },
  /** Takes a platform off the list of one property, together with its connections. Bookings stay */
  async hide({ propertyId, channel }, by) {
    await known(propertyId, channel)
    for (const l of (await query(`SELECT id FROM channel_links WHERE "propertyId" = $1 AND channel = $2 AND provider <> 'channex'`, [propertyId, channel])).rows) await service.removeLink(l.id)
    await query('INSERT INTO channel_hidden ("propertyId", channel, "createdBy") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [propertyId, channel, by])
  },
  /** Another name for one account of a site */
  async nameAccount({ propertyId, channel, account, name }) {
    freeName(await accountsOf(propertyId, channel), name, account)
    if (!(await query(`UPDATE channel_links SET "accountName" = $4 WHERE provider = 'ical' AND "propertyId" = $1 AND channel = $2 AND account = $3`, [propertyId, channel, account, name])).rowCount) throw ApiError.notFound('This account is not connected any more')
  },
  /** Disconnects one account; the other accounts of the site go on. Bookings stay */
  async removeAccount({ propertyId, channel, account }) {
    const rows = (await query(`SELECT id FROM channel_links WHERE provider = 'ical' AND "propertyId" = $1 AND channel = $2 AND account = $3`, [propertyId, channel, account])).rows
    if (!rows.length) throw ApiError.notFound('This account is not connected any more')
    for (const l of rows) await service.removeLink(l.id)
  },
  async show({ propertyId, channel }) { await query('DELETE FROM channel_hidden WHERE "propertyId" = $1 AND channel = $2', [propertyId, channel]) },

  async connectChannex({ apiKey, environment }, by) {
    const acc = { apiKey, environment }
    const props = await channex.remoteProperties(acc) // a wrong key stops here: nothing is saved that does not work
    const old = await account('channex').catch(() => null)
    await query(`INSERT INTO channel_accounts (provider, secret, config, state, "checkedAt", "createdBy") VALUES ('channex', $1, $2, '{}', now(), $3)
      ON CONFLICT (provider) DO UPDATE SET secret = EXCLUDED.secret, config = EXCLUDED.config, state = CASE WHEN $4 THEN channel_accounts.state ELSE '{}' END, error = '', "checkedAt" = now()`,
    [seal(JSON.stringify({ apiKey, hook: old?.hook ?? crypto.randomBytes(24).toString('base64url') })), JSON.stringify({ environment, keyEnd: apiKey.slice(-4) }), by, old?.environment === environment])
    await refreshChannex()
    if (queueOn()) await askPull()
    tellSites()
    return { properties: props.length }
  },
  /** Channex tells this website about every booking at once (without it: asked every 5 minutes) */
  async instant() {
    if (!online()) throw ApiError.badRequest('This works after the website is live on the internet (https). Until then bookings are asked for every 5 minutes.')
    const acc = await need('channex')
    const id = await channex.setWebhook(acc, acc.state.webhookId, env.siteUrl + HOOK, acc.hook)
    await query(`UPDATE channel_accounts SET state = state || $1::jsonb WHERE provider = 'channex'`, [JSON.stringify({ webhookId: id })])
    return { instant: true }
  },
  async connectMyTravaly({ managerId, key, apiUrl }, by) {
    const bad = mytravaly.apiUrlProblem(apiUrl)
    if (bad) throw ApiError.badRequest(bad)
    const old = await account('mytravaly').catch(() => null)
    if (!key && !old) throw ApiError.badRequest('Enter the key you got from MyTravaly')
    await query(`INSERT INTO channel_accounts (provider, secret, config, "createdBy") VALUES ('mytravaly', $1, $2, $3) ON CONFLICT (provider) DO UPDATE SET secret = EXCLUDED.secret, config = EXCLUDED.config, error = ''`,
      [seal(JSON.stringify({ key: key || old.key })), JSON.stringify({ managerId, apiUrl, keyEnd: (key || old.key).slice(-4) }), by])
    tellSites()
  },
  async disconnect(provider) {
    if (!(await query('DELETE FROM channel_accounts WHERE provider = $1', [provider])).rowCount) throw ApiError.notFound('This account is not connected')
  },
  async mytravalyRooms(hotel) { return mytravaly.hotelRooms(await need('mytravaly'), hotel) },

  async addLink(b, by) {
    const p = await propertyRepository.findByPublicId(b.propertyId)
    if (!p || p.deletedAt) throw ApiError.badRequest('This property does not exist any more')
    const room = wholePlace(p) ? null : (p.roomTypes ?? []).find(r => r.name === b.room)
    if (!wholePlace(p) && !room) throw ApiError.badRequest('Choose the room category')
    if (room && !(room.count > 0)) throw ApiError.badRequest(`Enter the number of rooms of “${room.name}” in the property first`)
    const v = { id: newId(), provider: b.provider, channel: b.provider, propertyId: p.publicId, room: room?.name ?? '', createdBy: by }
    if (b.provider === 'ical') {
      const c = channelOf(b.channel)
      if (c?.own && !(await ownNames()).includes(c.name)) throw ApiError.badRequest('This site is not in the list any more')
      if (!c?.methods.includes('ical')) throw ApiError.badRequest(`${c?.name ?? 'This site'} has no calendar link`)
      if (room?.count > 1 && c.key !== 'airbnb') throw ApiError.badRequest(c.own ? `A calendar link cannot say how many of the ${room.count} rooms are free.` : `${c.name} offers calendar links only for room types with one room, and “${room.name}” has ${room.count}. Close sold out dates there by hand.`)
      await oneWay(c, p.publicId)
      Object.assign(v, await accountFor(c, p.publicId, b), { channel: c.key, token: crypto.randomBytes(24).toString('base64url'), ...(b.importUrl && { secret: await calendar(c.key, b.importUrl, p.publicId) }) })
    } else {
      const acc = await need(b.provider)
      if (!b.remoteProperty || !b.remoteRoom) throw ApiError.badRequest('Choose the property and the room')
      Object.assign(v, { remoteProperty: b.remoteProperty, remoteRoom: b.remoteRoom })
      if (b.provider === 'channex') {
        const rp = (await channex.remoteProperties(acc)).find(x => x.id === b.remoteProperty), rr = rp?.rooms.find(x => x.id === b.remoteRoom)
        if (!rr) throw ApiError.badRequest('This room was not found at Channex. Reload the list and choose again.')
        const names = await ownNames(), twice = (await query(`SELECT channel FROM channel_links WHERE provider = 'ical' AND "propertyId" = $1`, [p.publicId])).rows.map(l => l.channel).find(k => (acc.state.channels ?? []).some(c => c.active && siteKeyOf(c, names) === k && c.properties.includes(rp.id)))
        if (twice) throw ApiError.conflict(`${channelOf(twice).name} is connected to this property by calendar link. Remove that link first (also on ${channelOf(twice).name}): both together would close dates wrongly.`)
        v.remoteName = `${rp.title}, ${rr.title}`
      } else {
        const d = await mytravaly.hotelRooms(acc, { hotelCode: b.remoteProperty, accessToken: b.accessToken }), rr = d.rooms.find(x => x.id === b.remoteRoom)
        if (!rr) throw ApiError.badRequest('This room was not found at MyTravaly. Load the rooms and choose again.')
        Object.assign(v, { remoteName: `${d.name || b.remoteProperty}, ${rr.title}`, secret: seal(b.accessToken) })
      }
    }
    const cols = Object.keys(v)
    try { await query(`INSERT INTO channel_links (${cols.map(k => `"${k}"`).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(v)) }
    catch (e) { throw isDuplicate(e) ? ApiError.conflict('This property (or that room) is already connected here. Remove the old connection first.') : e }
    await service.show({ propertyId: p.publicId, channel: v.channel })
    tellSites()
    if (v.provider === 'ical' && v.secret && queueOn()) await askCalendar(v.id)
    if (v.provider === 'channex' && queueOn()) await askPull() // bookings that could not be placed before
    return { id: v.id }
  },
  async changeLink(id, { importUrl }) {
    const l = await link(id)
    if (l.provider !== 'ical') throw ApiError.badRequest('Remove this connection and add it again to change it')
    await query('UPDATE channel_links SET secret = $2, "readAt" = NULL, "triedAt" = NULL, "readError" = \'\', "alertedAt" = NULL WHERE id = $1', [id, importUrl ? await calendar(l.channel, importUrl, l.propertyId, id) : null])
    if (importUrl && queueOn()) await askCalendar(id)
  },
  /** The site's own link, as the admin pasted it */
  async importUrl(id) {
    const l = await link(id)
    if (l.provider !== 'ical' || !l.secret) return { url: '' }
    try { return { url: open(l.secret).toString('utf8') } } catch { throw ApiError.badRequest('The saved link can no longer be read. Paste it again.') }
  },
  /** Another secret address for our calendar; the old one stops working at once */
  async newExport(id) {
    const l = await link(id)
    if (l.provider !== 'ical') throw ApiError.badRequest('This connection has no calendar link')
    await query('UPDATE channel_links SET token = $2, "sentAt" = NULL, error = \'\' WHERE id = $1', [id, crypto.randomBytes(24).toString('base64url')])
  },
  async removeLink(id) {
    await link(id)
    await query(`UPDATE sync_logs SET status = 'failed', error = 'The connection was removed before this was sent', "updatedAt" = now() WHERE "linkId" = $1 AND status <> 'synced'`, [id])
    await query('DELETE FROM channel_links WHERE id = $1', [id])
  },
  async sync(id) {
    const ids = id ? [(await link(id)).id] : (await query('SELECT id FROM channel_links')).rows.map(r => r.id)
    if (!ids.length) throw ApiError.badRequest('No property is connected yet')
    if (!id || (await link(id)).provider === 'channex') await refreshChannex().catch(() => {}) // the reason is shown with the account
    return syncNow(ids)
  },
  /** Asks the site now and says what it answered. Nothing is stored */
  async test(id) {
    const l = await link(id)
    if (l.provider === 'channex') { const rooms = (await channex.remoteProperties(await need('channex'))).find(p => p.id === l.remoteProperty)?.rooms ?? []; if (!rooms.some(r => r.id === l.remoteRoom)) throw ApiError.badRequest('Channex answers, but this room is no longer there'); return { nights: null } }
    if (l.provider === 'mytravaly') { await mytravaly.hotelRooms(await need('mytravaly'), { hotelCode: l.remoteProperty, accessToken: open(l.secret).toString('utf8') }); return { nights: null } }
    if (!l.secret) return { nights: null, noImport: true }
    const today = indiaToday(), events = await fetchCalendar(l.channel, open(l.secret).toString('utf8'))
    return { nights: new Set(events.flatMap(e => nightsOf(e.from, e.to)).filter(d => d >= today)).size }
  },
  /** Rooms per night: all, booked (and where), blocked by hand, free */
  async inventory(propertyId, { from, days }) {
    const p = await propertyRepository.findByPublicId(propertyId)
    if (!p || p.deletedAt) throw ApiError.notFound('This property does not exist any more')
    const whole = wholePlace(p), all = (await activeBookings()).filter(b => b.propertyId === p.publicId), hand = new Set(p.bookedDates ?? [])
    return { from, rooms: (whole ? [{ name: '', count: 1 }] : p.roomTypes ?? []).map(r => {
      if (!(r.count > 0)) return { name: r.name, total: null, days: [] }
      const free = freeRooms({ room: r.name }, p, all, from, days), here = all.filter(b => whole || b.room === r.name).map(b => ({ b, nights: new Set(takenNights(b)) }))
      return { name: r.name, total: r.count, days: Object.entries(free).map(([day, left]) => {
        const sold = here.filter(x => x.nights.has(day)), booked = sold.reduce((n, x) => n + (whole ? 1 : x.b.rooms), 0), sources = {}
        for (const x of sold) { const k = x.b.platform?.platform ?? 'Offline'; sources[k] = (sources[k] ?? 0) + (whole ? 1 : x.b.rooms) }
        return { day, booked, blocked: hand.has(day) || new Set(r.bookedDates ?? []).has(day) ? Math.max(0, r.count - booked) : 0, free: left, sources }
      }) }
    }) }
  },
  async logs({ status, property, page }) {
    const params = [], w = []
    if (status) { params.push(status); w.push(`status = $${params.length}`) }
    if (property) { params.push(property); w.push(`"propertyId" = $${params.length}`) }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : '', limit = 30
    const [rows, n] = await Promise.all([query(`SELECT id, "linkId", direction, "propertyCode", "propertyTitle", "bookingId", "bookingRef", source, target, action, status, attempts, error, "createdAt", "updatedAt" FROM sync_logs ${where} ORDER BY "createdAt" DESC, id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params), query(`SELECT count(*) FROM sync_logs ${where}`, params)])
    const total = Number(n.rows[0].count)
    return { rows: rows.rows, meta: { page, limit, total, pages: Math.ceil(total / limit) } }
  },
}
/** updates that failed for connections that still exist, and bookings that could not be stored */
const openProblems = async () => (await query(`SELECT count(*)::int AS n FROM sync_logs s WHERE status = 'failed' AND "updatedAt" > now() - interval '30 days' AND (("linkId" IS NULL AND direction = 'in') OR EXISTS (SELECT 1 FROM channel_links l WHERE l.id = s."linkId"))`)).rows[0].n
const ownNames = async () => (await query('SELECT name FROM channel_sites ORDER BY "createdAt"')).rows.map(r => r.name)
const need = async provider => { const a = await account(provider); if (!a) throw ApiError.badRequest(`Connect the ${PROVIDERS[provider]} account first`); return a }
const known = async (propertyId, channel) => { if (!(await propertyRepository.findByPublicId(propertyId))) throw ApiError.badRequest('This property does not exist any more'); const c = channelOf(channel); if (!c || (c.own && !(await ownNames()).includes(c.name))) throw ApiError.badRequest('This site is not in the list any more') }
const link = async id => { const l = await linkById(id); if (!l) throw ApiError.notFound('This connection does not exist any more'); return l }
const accountsOf = async (propertyId, channel) => (await query(`SELECT DISTINCT account, "accountName" FROM channel_links WHERE provider = 'ical' AND "propertyId" = $1 AND channel = $2`, [propertyId, channel])).rows
const freeName = (list, name, own) => { if (list.some(x => x.account !== own && x.accountName.toLowerCase() === name.toLowerCase())) throw ApiError.conflict(`There is already an account called “${name}”. Choose another name.`) }
/** Which account of the site a new link belongs to: one more, or one that is there (another room of it) */
async function accountFor(c, propertyId, { account, accountName, newAccount }) {
  const list = await accountsOf(propertyId, c.key)
  if (newAccount) {
    if (!accountName) throw ApiError.badRequest('Enter a name for this account')
    freeName(list, accountName)
    return { account: list.length ? newId().slice(-10) : '', accountName }
  }
  const mine = list.find(x => x.account === account)
  if (account && !mine) throw ApiError.badRequest('This account is not connected any more. Reload the page.')
  return { account, accountName: mine?.accountName ?? '' }
}
/** Not two ways for the same site at once: each would see the other's closed dates as bookings */
async function oneWay(c, propertyId) {
  const acc = await account('channex').catch(() => null)
  const mine = (await query(`SELECT "remoteProperty" FROM channel_links WHERE provider = 'channex' AND "propertyId" = $1`, [propertyId])).rows.map(l => l.remoteProperty)
  const own = await ownNames()
  if ((acc?.state.channels ?? []).some(x => x.active && siteKeyOf(x, own) === c.key && x.properties.some(p => mine.includes(p)))) throw ApiError.conflict(`${c.name} is already connected to this property through Channex. A calendar link beside it would close dates wrongly.`)
}
async function calendar(channel, url, propertyId, linkId = '') {
  const bad = calendarUrlProblem(channel, url)
  if (bad) throw ApiError.badRequest(bad)
  // the same link twice would store every booking twice and report a double booking each time
  for (const l of (await query(`SELECT * FROM channel_links WHERE provider = 'ical' AND "propertyId" = $1 AND channel = $2 AND id <> $3 AND secret IS NOT NULL`, [propertyId, channel, linkId])).rows) {
    let same = false
    try { same = new URL(open(l.secret).toString('utf8')).href === new URL(url).href } catch { /* a link that can no longer be read */ }
    if (same) throw ApiError.conflict(`This link is already used here for ${siteLabel(l)}${l.room ? `, ${l.room}` : ''}. Copy the link of the other account${l.room ? ' or room' : ''}: each has its own.`)
  }
  await fetchCalendar(channel, url) // a link that does not work is not saved
  return seal(url)
}

const NO_STORE = (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() }
const str = (max, what) => z.string().trim().min(1, `Enter the ${what}`).max(max)
const idParam = z.object({ id: z.string().refine(isId, 'Invalid id') })
export const adminChannelRouter = Router()
adminChannelRouter.use(authenticate, authorize('admin'), NO_STORE, idempotent)
adminChannelRouter.get('/', h(async (_req, res) => ok(res, await service.overview())))
adminChannelRouter.get('/alerts', h(async (_req, res) => ok(res, { count: (await conflicts()).length + (await withoutRoom()).length + (await longClosed()).length + (await openProblems()) })))
adminChannelRouter.put('/accounts/channex', validate({ body: z.object({ apiKey: str(300, 'API key'), environment: z.enum(['production', 'staging']).default('production') }).strict() }), h(said(async (req, res) => ok(res, await service.connectChannex(req.body, req.user.name)))))
adminChannelRouter.post('/accounts/channex/instant', h(said(async (_req, res) => ok(res, await service.instant()))))
adminChannelRouter.put('/accounts/mytravaly', validate({ body: z.object({ managerId: str(100, 'channel manager ID'), key: z.string().trim().max(300).default(''), apiUrl: str(300, 'API address') }).strict() }), h(said(async (req, res) => ok(res, (await service.connectMyTravaly(req.body, req.user.name)) ?? {}))))
adminChannelRouter.delete('/accounts/:provider', validate({ params: z.object({ provider: z.enum(['channex', 'mytravaly']) }) }), h(async (req, res) => { await service.disconnect(req.params.provider); res.status(204).end() }))
// only a small PNG, never a web address or SVG
const siteLogo = z.string().max(100_000, 'The logo is too large').default('').refine(v => !v || (/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v) && Buffer.from(v.slice(22), 'base64').subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))), 'Choose a picture (PNG, JPG, WebP or SVG) as logo')
adminChannelRouter.put('/sites/:name/logo', validate({ params: z.object({ name: z.string().max(40) }), body: z.object({ logo: siteLogo }).strict() }), h(async (req, res) => { await service.setLogo(req.params.name, req.body.logo); ok(res, {}) }))
adminChannelRouter.post('/sites', validate({ body: z.object({ name: z.string().trim().min(2, 'Enter the name of the site').max(40).regex(/^[\p{L}\p{N}][\p{L}\p{N} .&'-]+$/u, 'Use only letters, numbers and spaces in the name'), propertyId: z.string().max(20).default(''), logo: siteLogo }).strict() }), h(async (req, res) => ok(res, await service.addSite(req.body, req.user.name), 201)))
adminChannelRouter.delete('/sites/:name', validate({ params: z.object({ name: z.string().max(40) }) }), h(async (req, res) => { await service.removeSite(req.params.name); res.status(204).end() }))
adminChannelRouter.get('/remote/channex', h(said(async (_req, res) => ok(res, await channex.remoteProperties(await need('channex'))))))
adminChannelRouter.post('/remote/mytravaly', validate({ body: z.object({ hotelCode: str(20, 'hotel code'), accessToken: str(300, 'access token') }).strict() }), h(said(async (req, res) => ok(res, await service.mytravalyRooms(req.body)))))
const accountName = z.string().trim().max(40, 'Use at most 40 letters for the name')
adminChannelRouter.post('/links', validate({ body: z.object({ provider: z.enum(['channex', 'mytravaly', 'ical']), channel: z.string().max(60).default(''), propertyId: str(20, 'property'), room: z.string().trim().max(200).default(''), remoteProperty: z.string().trim().max(100).default(''), remoteRoom: z.string().trim().max(100).default(''), importUrl: z.string().trim().max(2000).default(''), accessToken: z.string().trim().max(300).default(''), account: z.string().max(20).default(''), accountName: accountName.default(''), newAccount: z.boolean().default(false) }).strict() }),
  h(said(async (req, res) => ok(res, await service.addLink(req.body, req.user.name), 201))))
adminChannelRouter.patch('/links/:id', validate({ params: idParam, body: z.object({ importUrl: z.string().trim().max(2000) }).strict() }), h(said(async (req, res) => ok(res, (await service.changeLink(req.params.id, req.body)) ?? {}))))
// admin only: a viewer sees that there is a link, not the link
adminChannelRouter.get('/links/:id/import', validate({ params: idParam }), h(async (req, res) => { if (req.user.role !== 'admin') throw ApiError.forbidden('Only an admin can see this link'); ok(res, await service.importUrl(req.params.id)) }))
adminChannelRouter.post('/links/:id/new-link', validate({ params: idParam }), h(async (req, res) => { await service.newExport(req.params.id); ok(res, {}) }))
const listed = validate({ body: z.object({ propertyId: str(20, 'property'), channel: str(60, 'platform') }).strict() })
adminChannelRouter.post('/platforms/remove', listed, h(async (req, res) => { await service.hide(req.body, req.user.name); ok(res, {}) }))
adminChannelRouter.post('/platforms/add', listed, h(async (req, res) => { await service.show(req.body); ok(res, {}) }))
const oneAccount = { propertyId: str(20, 'property'), channel: str(60, 'platform'), account: z.string().max(20) }
adminChannelRouter.post('/platforms/account/name', validate({ body: z.object({ ...oneAccount, name: accountName.min(1, 'Enter a name for this account') }).strict() }), h(async (req, res) => { await service.nameAccount(req.body); ok(res, {}) }))
adminChannelRouter.post('/platforms/account/remove', validate({ body: z.object(oneAccount).strict() }), h(async (req, res) => { await service.removeAccount(req.body); ok(res, {}) }))
adminChannelRouter.delete('/links/:id', validate({ params: idParam }), h(async (req, res) => { await service.removeLink(req.params.id); res.status(204).end() }))
adminChannelRouter.post('/links/:id/sync', validate({ params: idParam }), h(said(async (req, res) => ok(res, await service.sync(req.params.id)))))
adminChannelRouter.post('/links/:id/test', validate({ params: idParam }), h(said(async (req, res) => ok(res, await service.test(req.params.id)))))
adminChannelRouter.get('/inventory/:propertyId', validate({ params: z.object({ propertyId: z.string().max(20) }), query: z.object({ from: z.string().refine(isValidDate, 'Invalid date').optional(), days: z.coerce.number().int().min(1).max(62).default(14) }) }), h(async (req, res) => ok(res, await service.inventory(req.params.propertyId, { from: req.query.from ?? indiaToday(), days: req.query.days }))))
adminChannelRouter.post('/sync', h(said(async (_req, res) => ok(res, await service.sync()))))
adminChannelRouter.get('/logs', validate({ query: z.object({ status: z.enum(['', 'pending', 'synced', 'retrying', 'failed']).default(''), property: z.string().max(20).default(''), page: z.coerce.number().int().min(1).max(10_000).default(1) }) }), h(async (req, res) => { const { rows, meta } = await service.logs(req.query); ok(res, rows, 200, meta) }))

// ---- called from outside, without a login ----
export const publicChannelRouter = Router()
/** Channex says "something happened". Nothing in the message is believed or stored: the bookings are read from Channex with our key */
publicChannelRouter.post('/channex/webhook', hookLimiter, h(async (req, res) => {
  const acc = await account('channex').catch(() => null), sent = Buffer.from(req.get('x-basera-secret') ?? ''), want = Buffer.from(acc?.hook ?? '')
  if (!acc || !want.length || sent.length !== want.length || !crypto.timingSafeEqual(sent, want)) throw ApiError.unauthorized('Not allowed')
  const event = String(req.body?.event ?? '')
  if (/channel/.test(event)) { if (queueOn()) await refreshChannex().catch(() => {}) }
  else if (event === 'sync_error') await siteRefused(String(req.body?.property_id ?? ''))
  else if (queueOn()) await askPull(); else await pullChannex()
  ok(res, { received: true })
}))
/** Channex could not deliver to one of the sites: the row in the list must not say that all is well */
async function siteRefused(remoteProperty) {
  const text = 'Channex could not deliver an update to one of the booking sites. Open Channex → Live feed to see which one, and check that site.'
  await query(`UPDATE channel_links SET error = $2, "errorAt" = now(), pushed = '{}' WHERE provider = 'channex' AND "remoteProperty" = $1`, [remoteProperty, text])
  await query(`UPDATE sync_logs SET status = 'retrying', error = $2, "updatedAt" = now() WHERE id IN (SELECT s.id FROM sync_logs s JOIN channel_links l ON l.id = s."linkId" WHERE l.provider = 'channex' AND l."remoteProperty" = $1 AND s.direction = 'out' AND s."updatedAt" > now() - interval '1 hour')`, [remoteProperty, text])
}
/** Our calendar for one site. The address is secret; it holds closed dates only */
publicChannelRouter.get('/ical/:file', hookLimiter, h(async (req, res) => {
  const token = /^([\w-]{32})\.ics$/.exec(req.params.file)?.[1]
  // a browser says that somebody opened the address: looking at the link must not count as "the site has read it"
  const body = token && await serveCalendar(token, req.method === 'GET' && req.get('sec-fetch-mode') !== 'navigate')
  if (!body) throw ApiError.notFound('This calendar does not exist')
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Disposition': 'attachment; filename="basera-stays.ics"' }).send(body)
}))
