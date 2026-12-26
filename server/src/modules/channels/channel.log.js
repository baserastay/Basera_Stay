// What has to be told to the booking sites, and what became of it (table "sync_logs"). One row per change and per connection.
// The rows are written in the same transaction as the booking, so a change can never be saved without its update waiting to be sent.
import { newId, query } from '../../config/db.js'
import { enqueue, queueOn } from '../../utils/jobs.js'
import { channelOf } from './channel.catalog.js'

/** A connection problem to show as it is. final: trying again cannot help · waitMs: not before */
export class ChannelError extends Error { constructor(message, { final = false, waitMs = 0 } = {}) { super(message); Object.assign(this, { final, waitMs }) } }
const day = k => k.split('-').reverse().join('/')

/** Sends what is waiting, shortly and in the background. Call it after the transaction. Passes its argument on */
export function tellSites(x) {
  if (queueOn()) enqueue('channel-plan', {}, { unique: 'channel-plan', delayMs: 1000 }).catch(e => console.error('Channel update:', e?.message ?? e))
  return x
}

const accountsNow = async () => Object.fromEntries((await query('SELECT provider, state FROM channel_accounts')).rows.map(a => [a.provider, a]))
/** The sites one connection reaches */
export function targetOf(link, accounts) {
  if (link.provider !== 'channex') return channelOf(link.channel)?.name ?? link.channel
  const on = (accounts.channex?.state.channels ?? []).filter(c => c.active && c.properties.includes(link.remoteProperty)).map(c => c.name)
  return on.length ? [...new Set(on)].join(', ') : 'Channex (no booking site is active there)'
}

/** entry: { propertyId, room ('' = all), action, bookingId, ref, source, skip(link) } */
async function noteFor(entries) {
  const ids = [...new Set(entries.map(e => e.propertyId))]
  if (!ids.length) return
  const links = (await query(`SELECT l.id, l.provider, l.channel, l."propertyId", l.room, l."remoteProperty", p.code, p.title FROM channel_links l LEFT JOIN properties p ON p."publicId" = l."propertyId" WHERE l."propertyId" = ANY($1)`, [ids])).rows
  if (!links.length) return
  const accounts = await accountsNow()
  for (const e of entries) for (const l of links) {
    if (l.propertyId !== e.propertyId || (l.room && e.room && l.room !== e.room) || e.skip?.(l)) continue
    const off = l.provider !== 'ical' && !accounts[l.provider]
    await query(`INSERT INTO sync_logs (id, "linkId", direction, "propertyId", "propertyCode", "propertyTitle", "bookingId", "bookingRef", source, target, action, status, error)
      VALUES ($1, $2, 'out', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [newId(), l.id, l.propertyId, l.code ?? '', l.title ?? '', e.bookingId ?? '', e.ref ?? '', e.source ?? '', targetOf(l, accounts), e.action, off ? 'failed' : 'pending', off ? 'Not connected: the account was removed' : ''])
  }
}

const nights = b => {
  if (!b || (b.status ?? 'confirmed') !== 'confirmed' || b.noShowKept != null) return ''
  return JSON.stringify([b.propertyId, b.room || '', b.rooms || 1, b.checkIn, b.checkOut, b.openDates ?? []])
}
/** A booking was saved, changed (before → after) or removed (after = null). Nothing is noted when it takes the same nights as before. */
export async function noteBooking(what, before, after) {
  if (nights(before) === nights(after)) return
  const b = after ?? before, source = b.source ?? b.platform?.platform ?? 'Offline', ref = (b.kind === 'platform' ? b.platform?.reference : b.ref) || ''
  const stay = x => `${day(x.checkIn)} to ${day(x.checkOut)}`, moved = before && after && nights(before) && nights(after) && stay(before) !== stay(after)
  const action = `${what}, ${moved ? `${stay(before)} → ${stay(after)}` : stay(b)}`
  const ours = l => l.provider === 'ical' && b.extProvider === 'ical' && channelOf(l.channel)?.name === source // the site it came from
  const at = [...new Set([before, after].filter(Boolean).map(x => `${x.propertyId}\n${x.room || ''}`))].map(k => k.split('\n'))
  await noteFor(at.map(([propertyId, room]) => ({ propertyId, room, action, bookingId: b.id, ref, source, skip: ours })))
}
/** Dates blocked or opened by hand: rows { propertyId, room, day } */
export async function noteBlocked(blocked, opened) {
  const today = new Date().toLocaleDateString('en-CA'), by = new Map()
  for (const [rows, word] of [[blocked, 'blocked'], [opened, 'opened']]) for (const r of rows) if (r.day >= today) {
    const k = `${word}\n${r.propertyId}\n${r.room}`; by.set(k, [...(by.get(k) ?? []), r.day])
  }
  await noteFor([...by].map(([k, days]) => { const [word, propertyId, room] = k.split('\n'), d = days.sort(); return { propertyId, room, source: 'Calendar', action: `${d.length === 1 ? day(d[0]) : `${d.length} dates (${day(d[0])} to ${day(d.at(-1))})`} ${word} by hand` } }))
}

/** What came in from a site. key: one row for the same message, however often it is tried */
export async function noteIncoming(key, { linkId = null, property, bookingId = '', ref = '', source, target = 'Basera Stays', action, status, error = '' }) {
  await query(`INSERT INTO sync_logs (id, key, "linkId", direction, "propertyId", "propertyCode", "propertyTitle", "bookingId", "bookingRef", source, target, action, status, error, attempts)
    VALUES ($1, $2, $3, 'in', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1)
    ON CONFLICT (key) DO UPDATE SET status = EXCLUDED.status, error = EXCLUDED.error, action = EXCLUDED.action, "propertyId" = EXCLUDED."propertyId", "propertyCode" = EXCLUDED."propertyCode", "propertyTitle" = EXCLUDED."propertyTitle",
      "bookingId" = EXCLUDED."bookingId", attempts = sync_logs.attempts + 1, "updatedAt" = now()`,
  [newId(), key, linkId, property?.id ?? '', property?.code ?? '', property?.title ?? '', bookingId, ref, source, target, action, status, error.slice(0, 500)])
}

/** Unfinished rows of these connections. Read them BEFORE working out what to send: a change saved meanwhile then stays waiting */
export const waitingLogs = async linkIds => (await query(`SELECT id, "linkId" FROM sync_logs WHERE direction = 'out' AND status <> 'synced' AND "linkId" = ANY($1)`, [linkIds])).rows
export const markLogs = (ids, status, error = '') => (ids.length ? query(`UPDATE sync_logs SET status = $2, error = $3, attempts = attempts + 1, "updatedAt" = now() WHERE id = ANY($1)`, [ids, status, String(error).slice(0, 500)]) : null)
export const removeOldLogs = () => query(`DELETE FROM sync_logs WHERE "createdAt" < now() - interval '180 days'`)
