// "Open in Google Maps" opens directions to the property, not a map or a search page.
// Google only makes directions to a place (name, address or lat,lng), so the link the admin pasted (Share → Copy link) is followed once
// to see which place it is; the answer is kept in the table "map_places". Until it is known, or when it cannot be read, the pasted link itself is used.
import { query } from '../config/db.js'
import { breaker } from './breaker.js'

const google = breaker('Google Maps')

const known = new Map() // link → { place, nameOnly }
const failed = new Map() // link → when; asked again after 10 minutes
/** fetch is replaced in tests; null = never ask Google */
export const maps = { fetch: process.env.NODE_ENV === 'test' || process.env.MAP_LOOKUP === 'off' ? null : (u, o) => fetch(u, o) }

const HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google|(www\.|maps\.)?google\.(com|co\.in))$/ // only Google is ever asked
const parse = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x : null } catch { return null } }
const isMaps = u => HOSTS.test(u.hostname) && (u.pathname.startsWith('/maps') || u.hostname.startsWith('maps.google.'))
const named = s => ({ place: s, nameOnly: !s.includes(',') }) // "Aravali Farm" needs the address beside it, "Aravali Farm, Plot 7A, …" does not

/** The place a full Google link is about, or null (short links do not say it) */
export function placeOf(link) {
  const u = parse(link)
  if (!u || !HOSTS.test(u.hostname)) return null
  const q = (u.searchParams.get('q') || u.searchParams.get('query') || '').trim()
  if (!isMaps(u)) return u.pathname === '/search' && q ? { place: q, nameOnly: true } : null
  const pin = link.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
  if (pin) return { place: `${pin[1]},${pin[2]}`, nameOnly: false }
  if (q && !q.startsWith('place_id:')) return named(q)
  try {
    const m = u.pathname.match(/\/(?:place|search)\/([^/@][^/]*)/), name = m && decodeURIComponent(m[1].replace(/\+/g, ' ')).trim()
    if (name) return named(name)
  } catch { /* odd characters: see below */ }
  const at = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
  return at ? { place: `${at[1]},${at[2]}`, nameOnly: false } : null
}
const isDirections = link => { const u = parse(link); return !!u && isMaps(u) && (u.pathname.startsWith('/maps/dir') || u.searchParams.has('destination') || u.searchParams.has('daddr')) }

async function follow(link) {
  const signal = AbortSignal.timeout(4000)
  for (let url = link, i = 0; i < 6; i++) {
    const got = i && placeOf(url); if (got) return got
    const u = parse(url); if (!u || !HOSTS.test(u.hostname)) return null
    const r = await google(() => maps.fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' } }))
    const to = r.headers.get('location')
    if (to) { url = new URL(to, url).href; continue }
    // share.google ends on a page that sends the browser on to a Google search for the place
    const s = u.pathname === '/share.google' && r.ok && (await r.text()).match(/href="(\/search\?q=[^"]+)"/)
    return s ? placeOf(new URL(s[1].replace(/&amp;/g, '&'), url).href) : null
  }
  return null
}

const busy = new Map()
/** Finds out which places these links are about (saved answers first). Never throws; at most about 4 seconds. */
export const learnPlaces = links => Promise.all([...new Set(links.map(l => (l ?? '').trim()))]
  .filter(l => l && !known.has(l) && parse(l) && HOSTS.test(parse(l).hostname) && !placeOf(l) && !isDirections(l) && !(Date.now() - failed.get(l) < 600_000))
  .map(l => {
    if (!busy.has(l)) busy.set(l, (async () => {
      try {
        const saved = (await query('SELECT place, "nameOnly" FROM map_places WHERE url = $1', [l])).rows[0]
        const got = saved ?? (maps.fetch ? await follow(l) : null)
        if (!got) return failed.set(l, Date.now())
        known.set(l, got)
        if (!saved) await query('INSERT INTO map_places (url, place, "nameOnly") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [l, got.place.slice(0, 500), got.nameOnly])
      } catch (e) { failed.set(l, Date.now()); console.error('Map link could not be read (tried again later):', e?.message ?? e) }
    })().finally(() => busy.delete(l)))
    return busy.get(l)
  }))

const to = place => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`
/** What "Open in Google Maps" opens; exact = the admin pasted a link (else only the typed address is known) */
export function directionsTo(p) {
  const link = /^https:\/\/\S+$/i.test(p?.mapUrl?.trim() ?? '') ? p.mapUrl.trim() : '', address = (p?.mapQuery || p?.location || '').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim()
  if (!link) return { url: address && to(address), exact: false }
  if (isDirections(link)) return { url: link, exact: true }
  const got = placeOf(link) ?? known.get(link)
  if (!got) { learnPlaces([link]); return { url: link, exact: true } }
  return { url: to(got.nameOnly && address ? `${got.place}, ${address}` : got.place), exact: true }
}
