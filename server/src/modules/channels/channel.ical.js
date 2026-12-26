// Calendar links (.ics, RFC 5545) for Airbnb, Booking.com and Agoda: writing ours, reading theirs. Dates only, no guest data.
import crypto from 'node:crypto'
import dns from 'node:dns'
import https from 'node:https'
import net from 'node:net'
import { isValidDate } from '../../utils/dates.js'
import { channelOf } from './channel.catalog.js'
import { ChannelError } from './channel.log.js'

export const nextDay = (d, n = 1) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** [nights] → [{ from, to }], to = the day it is free again */
export function runsOf(nights) {
  const out = []
  for (const d of [...new Set(nights)].sort()) { const last = out.at(-1); if (last?.to === d) last.to = nextDay(d); else out.push({ from: d, to: nextDay(d) }) }
  return out
}

/** Our calendar for one site: closed nights, nothing about guests */
export function writeCalendar(nights, seed, now = new Date()) {
  const plain = d => d.replaceAll('-', ''), stamp = now.toISOString().replace(/[-:]|\.\d+/g, '')
  const uid = r => `${crypto.createHash('sha256').update(`${seed}|${r.from}|${r.to}`).digest('hex').slice(0, 24)}@baserastay.in`
  return ['BEGIN:VCALENDAR', 'PRODID:-//Basera Stays//Availability//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...runsOf(nights).flatMap(r => ['BEGIN:VEVENT', `UID:${uid(r)}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${plain(r.from)}`, `DTEND;VALUE=DATE:${plain(r.to)}`, 'SUMMARY:Not available', 'TRANSP:OPAQUE', 'END:VEVENT']),
    'END:VCALENDAR', ''].join('\r\n')
}

const text = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
/** Events with dates: [{ uid, from, to, summary, description }]. Anything that is not a complete calendar is an error, never "no bookings" */
export function readCalendar(raw) {
  const lines = String(raw).replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/).map(l => l.trimEnd())
  if (!lines.some(l => /^BEGIN:VCALENDAR$/i.test(l)) || !lines.some(l => /^END:VCALENDAR$/i.test(l))) throw new ChannelError('The link did not answer with a complete calendar')
  const out = []
  let e = null
  for (const l of lines) {
    if (/^BEGIN:VEVENT$/i.test(l)) { e = {}; continue }
    if (/^END:VEVENT$/i.test(l)) {
      const from = e?.DTSTART, to = e?.DTEND ?? (from && nextDay(from))
      if (from && to && e.STATUS?.toUpperCase() !== 'CANCELLED') out.push({ uid: (e.UID || `${from}-${to}`).slice(0, 200), from, to: to > from ? to : nextDay(from), summary: text(e.SUMMARY ?? '').slice(0, 300), description: text(e.DESCRIPTION ?? '').slice(0, 2000) })
      e = null; continue
    }
    const m = e && /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(l)
    if (!m) continue
    const k = m[1].toUpperCase()
    if (k === 'DTSTART' || k === 'DTEND') { const d = /^(\d{4})(\d\d)(\d\d)/.exec(m[3]), day = d && `${d[1]}-${d[2]}-${d[3]}`; if (day && isValidDate(day)) e[k] = day }
    else if (['UID', 'SUMMARY', 'DESCRIPTION', 'STATUS'].includes(k)) e[k] ??= m[3]
  }
  return out
}

const testing = () => process.env.NODE_ENV === 'test'
/** The site's own calendar address, or an error text */
export function calendarUrlProblem(channel, url) {
  const c = channelOf(channel)
  if (!c?.methods.includes('ical')) return `${c?.name ?? 'This site'} has no calendar link`
  let u
  try { u = new URL(url) } catch { return 'Paste the whole link, starting with https://' }
  if (testing() && u.hostname === '127.0.0.1') return ''
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return 'The link must start with https://'
  if (c.own) return net.isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.') ? 'The link must be a web address of the booking site' : ''
  return c.hosts.test(u.hostname.toLowerCase()) ? '' : `This is not a calendar link of ${c.name}. Copy it from ${c.name}'s calendar settings.`
}
// A site the admin added can have any address, so the address it really leads to is checked at the moment of connecting: never this machine or an inner network
const inner = new net.BlockList()
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) inner.addSubnet(a, n, 'ipv4')
export const isPublicIp = ip => (net.isIPv4(ip) ? !inner.check(ip, 'ipv4') : /^[23]/.test(ip) && !/^(2001:0?0?0?0?:|2002:)/i.test(ip)) // IPv6: only real internet addresses, no tunnels
const publicLookup = (host, o, done) => dns.lookup(host, { ...o, all: true }, (e, list) => {
  if (e) return done(e)
  if (!list.length || !list.every(x => isPublicIp(x.address))) return done(Object.assign(new Error('inner address'), { code: 'NOT_PUBLIC' }))
  if (o.all) done(null, list); else done(null, list[0].address, list[0].family)
})
const HEADERS = { Accept: 'text/calendar', 'User-Agent': 'Basera-Stays-Calendar/1.0' }
const openPublic = url => new Promise((yes, no) => {
  const signal = AbortSignal.timeout(20_000)
  https.get(url, { lookup: publicLookup, signal, headers: HEADERS, agent: false }, r => yes({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, headers: { get: k => r.headers[k] ?? null }, body: r })).on('error', no)
})
const MAX = 2_000_000
/** Reads a site's calendar. Every address it leads to must be the same site's, so the server can never be sent elsewhere */
export async function fetchCalendar(channel, url) {
  for (let i = 0; i < 4; i++) {
    const bad = calendarUrlProblem(channel, url)
    if (bad) throw new ChannelError(bad, { final: true })
    const r = await (channelOf(channel).own && new URL(url).protocol === 'https:' ? openPublic(url) : fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: HEADERS })).catch(e => { throw new ChannelError(`${channelOf(channel).name} could not be reached (${e.cause?.code ?? e.name})`) })
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url).href; continue }
    if (!r.ok) throw new ChannelError(`${channelOf(channel).name} answered ${r.status}${[401, 403, 404, 410].includes(r.status) ? '. The calendar link may have been changed: copy it again' : ''}`)
    let size = 0; const parts = []
    for await (const c of r.body ?? []) { size += c.length; if (size > MAX) throw new ChannelError('The calendar is too large'); parts.push(c) }
    return readCalendar(Buffer.concat(parts).toString('utf8'))
  }
  throw new ChannelError('The calendar link leads in circles')
}

/** Airbnb: a reservation, not "Airbnb (Not available)" = closed there by hand, by its settings, or by our calendar */
export const isReservation = e => /^reserved/i.test(e.summary)
export const airbnbCode = e => /reservations\/details\/([A-Z0-9]{6,15})/.exec(e.description)?.[1] ?? ''
