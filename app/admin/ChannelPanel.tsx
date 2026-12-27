'use client'
// Admin → Channel Manager, property by property: first a card per property, inside it every booking site. Shows which booking sites are connected, which property is which there, and every update that went out or came in.
// Nothing is shown as connected unless the other side has really answered. Keys are only sent to the server, never back. Looks like Revenue.
import { useCallback, useEffect, useId, useState } from 'react'
import { Skeleton } from '../components/Placeholder'
import type { SiteContent } from '@/lib/types'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { sourceLogo } from '@/lib/platforms'
import { center, Badge, Notice, Pager, api, fmt, fmtDay, type ApiResult } from './BackendPanels'
import { FormDialog } from './FinancePanel'
import type { BookingJump } from './OverviewBookings'
import PlatformDialog, { type PlatformBooking } from './PlatformDialog'
import { asPlatform } from './BookingsHome'
import BookingCalendar, { thisMonth, type CalendarView, type Stay } from './BookingCalendar'
import { RV_CSS } from './RevenuePanel'
import { ask, tell } from './askDialog'
import { Hub, LinkPair, LogoPick, PARTS_CSS, type Node } from './ChannelParts'

const BASE = '/api/v1/admin/channels'
type Method = 'channex' | 'mytravaly' | 'ical'
type Channel = { key: string; name: string; methods: Method[]; note: string; api: string /* may an owner connect directly? */; own: boolean /* added by the admin */; logo: string }
export type Link = { id: string; provider: Method; channel: string; account: string /* '' = the first one at this site */; accountName: string; propertyId: string; room: string; remoteProperty: string; remoteName: string; sentAt: string | null; readAt: string | null; triedAt: string | null; error: string; readError: string; hasImport: boolean; notCopied: { from: string; to: string }[] /* closed there for long: not a booking; to = the day it is open again */; waiting: number; exportUrl?: string }
type Side = { id: string; kind: 'direct' | 'platform'; ref: string; source: string; guestName: string; checkIn: string; checkOut: string }
type Prop = { id: string; code: string; title: string; rooms: { name: string; count: number | null }[] | null; listedOn: string[] /* sites in its "Also on" links on the website */ }
type Overview = {
  online: boolean; readMinutes: number
  accounts: {
    channex: { environment: string; keyEnd: string; error: string; checkedAt: string | null; pulledAt: string | null; instant: boolean; channels: { key: string; name: string; active: boolean; properties: string[] }[] } | null
    mytravaly: { managerId: string; apiUrl: string; keyEnd: string; error: string } | null
  }
  channels: Channel[]; links: Link[]; properties: Prop[]
  hidden: { propertyId: string; channel: string }[] // platforms taken off the list of a property
  conflicts: { propertyId: string; code: string; title: string; day: string; a: Side; b: Side }[]
  withoutRoom: (Side & { propertyId: string; code: string; title: string })[]
  closedThere: { linkId: string; propertyId: string; room: string; site: string; from: string; to: string }[] // closed for long on the site, still open here
  failed: number
}
type Log = { id: string; linkId: string | null; direction: 'in' | 'out'; propertyCode: string; propertyTitle: string; bookingRef: string; source: string; target: string; action: string; status: 'pending' | 'synced' | 'retrying' | 'failed'; attempts: number; error: string; createdAt: string; updatedAt: string }
type Remote = { id: string; title: string; rooms: { id: string; title: string; count?: number | null }[] }
const METHOD: Record<Method, string> = { channex: 'Channex channel manager', mytravaly: 'MyTravaly API', ical: 'Calendar link (iCal)' }
const STATUS = { synced: ['Synced', 'green'], pending: ['Pending', 'blue'], retrying: ['Retrying', 'amber'], failed: ['Failed', 'red'] } as const
type State = { text: string; tone: 'green' | 'red' | 'amber' | 'gray' }

/** number of things to look at, for the menu */
export function useChannelAlerts(on: boolean) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on) return
    let live = true
    const look = () => api<{ count: number }>(`${BASE}/alerts`).then(r => { if (live && r.ok) setN(r.data.count) })
    look(); const t = setInterval(look, 5 * 60_000)
    return () => { live = false; clearInterval(t) }
  }, [on])
  return [n, setN] as const
}

const stateOfLink = (l: Link, o: Overview): State => {
  if (l.provider !== 'ical' && !o.accounts[l.provider]) return { text: 'Not connected', tone: 'gray' }
  if (l.error || l.readError) return { text: 'Error', tone: 'red' }
  if (!l.sentAt) return { text: l.provider === 'ical' ? 'Waiting for the site' : 'Sending', tone: 'amber' }
  if (l.provider === 'ical' && !l.hasImport) return { text: 'Only one way', tone: 'amber' }
  if (l.provider === 'ical' && !l.readAt) return { text: 'Reading', tone: 'amber' }
  return { text: 'Connected', tone: 'green' }
}
/** links of a property that really reach this site */
const linksOf = (c: Channel, o: Overview, propertyId: string) => o.links.filter(l => l.propertyId === propertyId && (l.provider === 'channex' ? o.accounts.channex?.channels.some(x => x.key === c.key && x.active && x.properties.includes(l.remoteProperty)) : l.channel === c.key))
/** On the website this property says it is on that site too, but nothing is connected: a booking there closes nothing here */
const unlinked = (c: Channel, o: Overview, propertyId: string) => !linksOf(c, o, propertyId).length && !!o.properties.find(p => p.id === propertyId)?.listedOn.includes(c.name)
/** The calendar accounts of one site: one property can have several logins there */
const accountsOf = (links: Link[]) => { const ical = links.filter(l => l.provider === 'ical'); return Array.from(new Set(ical.map(l => l.account))).map((account, i) => ({ account, links: ical.filter(l => l.account === account), name: ical.find(l => l.account === account)?.accountName || `Account ${i + 1}` })) }
/** one booking site for one property */
const siteOf = (c: Channel, o: Overview, propertyId: string): { links: Link[]; state: State; error: string } => {
  const links = linksOf(c, o, propertyId), bad = links.find(l => l.error || l.readError), rooms = o.properties.find(p => p.id === propertyId)?.rooms, error = bad?.error || bad?.readError || ''
  const account = links.some(l => l.provider === 'channex') ? o.accounts.channex?.error : links.some(l => l.provider === 'mytravaly') ? o.accounts.mytravaly?.error : ''
  const state: State = !links.length ? { text: 'Not connected', tone: 'gray' } : account || error ? { text: 'Error', tone: 'red' } : links.map(l => stateOfLink(l, o)).find(x => x.tone !== 'green')
    ?? (links.some(l => o.closedThere.some(x => x.linkId === l.id)) ? { text: 'Closed dates not copied', tone: 'amber' } : null)
    ?? (rooms && rooms.length > new Set(links.map(l => l.room)).size ? { text: `${new Set(links.map(l => l.room)).size} of ${rooms.length} rooms`, tone: 'amber' } : { text: 'Connected', tone: 'green' })
  return { links, state, error: account || error }
}

export default function ChannelPanel({ content, onJump, onAlerts }: { content: SiteContent; onJump: (j: BookingJump) => void; onAlerts: (n: number) => void }) {
  const [res, setRes] = useState<ApiResult<Overview> | null>(null)
  const [form, setForm] = useState<{ kind: 'channex' | 'mytravaly' } | { kind: 'link'; method?: Method; channel?: string; propertyId?: string } | { kind: 'site' } | { kind: 'account'; channel: Channel; propertyId: string; account?: { account: string; name: string }; name?: string /* typed already */ } | null>(null)
  const [chosen, setChosen] = useState('') // the platform shown inside a property
  const [scope, setScope] = useState('all'), [type, setType] = useState('') // scope: a property id
  const [edit, setEdit] = useState<Partial<PlatformBooking> | null>(null), [view, setView] = useState<CalendarView>(thisMonth)
  const [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [version, setVersion] = useState(0)
  const load = useCallback(async () => {
    const r = await api<Overview>(BASE); setRes(r); setVersion(v => v + 1)
    if (r.ok) onAlerts(r.data.conflicts.length + r.data.withoutRoom.length + r.data.closedThere.length + r.data.failed)
  }, [onAlerts])
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load() }, 30_000); return () => clearInterval(t) }, [load])
  if (!res) return <Skeleton />
  if (!res.ok) return <Notice {...res} onRetry={load} />
  const o = res.data, cx = o.accounts.channex, mt = o.accounts.mytravaly

  const act = async (key: string, url: string, init: RequestInit, done = '') => {
    setBusy(key); setSaid('')
    const r = await api(url, init); setBusy('')
    if (!r.ok) await tell('That did not work', r.error); else setSaid(done)
    await load(); return r.ok
  }
  const sync = async (l?: Link) => { if (await act(l?.id ?? 'all', l ? `${BASE}/links/${l.id}/sync` : `${BASE}/sync`, { method: 'POST' }, 'Sync started. The result is shown here in a few seconds.')) setTimeout(load, 4000) }
  const test = async (l: Link, name: string) => {
    setBusy(`t${l.id}`); setSaid('')
    const r = await api<{ nights: number | null; noImport?: boolean }>(`${BASE}/links/${l.id}/test`, { method: 'POST' }); setBusy('')
    if (!r.ok) return tell('The test failed', r.error)
    const out = l.provider !== 'ical' ? '' : l.sentAt ? ` It last read our calendar ${fmt(l.sentAt)}.` : ' It has not read our calendar yet: add our link there.'
    await tell('The connection works', `${name} answered.${r.data.nights == null ? '' : ` Its calendar has ${r.data.nights} closed ${r.data.nights === 1 ? 'night' : 'nights'}.`}${out}`)
  }
  const disconnect = async (p: 'channex' | 'mytravaly', name: string) => {
    if (await ask({ title: `Disconnect ${name}?`, text: 'New bookings here no longer close the dates there, and bookings from there no longer come in. Bookings already saved stay.', yes: 'Disconnect', no: 'Keep', danger: true })) act(p, `${BASE}/accounts/${p}`, { method: 'DELETE' }, `${name} is disconnected.`)
  }
  const remove = async (l: Link, name: string) => {
    if (await ask({ title: 'Remove this connection?', rows: [['Property', name], ['Method', METHOD[l.provider]]], text: l.provider === 'ical' ? 'Also remove our calendar link on the booking site. Bookings already saved stay.' : l.provider === 'channex' ? 'This connection serves every site you use through Channex for this property. Its dates are no longer updated there. Bookings already saved stay.' : 'Its dates are no longer updated there. Bookings already saved stay.', yes: 'Remove', no: 'Keep', danger: true })) act(l.id, `${BASE}/links/${l.id}`, { method: 'DELETE' }, 'Connection removed.')
  }
  const open = async (b: { id: string; kind: string }, propertyId: string) => {
    if (b.kind === 'direct') return onJump({ id: b.id })
    const r = await api<Stay[]>(`/api/v1/admin/platform-bookings/of/${encodeURIComponent(propertyId)}`), row = r.ok && r.data.find(x => x.id === b.id)
    if (row) setEdit(asPlatform(row))
  }
  /** the platforms of a property: all of the list, without those taken off (unless still connected) */
  const sitesOf = (id: string) => o.channels.filter(c => linksOf(c, o, id).length || !o.hidden.some(h => h.propertyId === id && h.channel === c.key))
  const takeOff = async (c: Channel, propertyId: string, links: Link[]) => {
    if (links.some(l => l.provider === 'channex')) return tell(`${c.name} comes through Channex`, `Switch ${c.name} off in your Channex account to remove it.`)
    if (await ask({ title: `Remove ${c.name}?`, rows: [['Property', `${place?.code} ${place?.title}`]], text: links.length ? `${accountsOf(links).length > 1 ? `All ${accountsOf(links).length} accounts are disconnected and their` : 'Both'} calendar links stop working. Also delete our link on ${c.name}. Bookings already saved stay. You can add ${c.name} again at any time.` : `You can add ${c.name} again at any time.`, yes: 'Remove', no: 'Keep', danger: true }))
      if (await act(c.key, `${BASE}/platforms/remove`, { method: 'POST', body: JSON.stringify({ propertyId, channel: c.key }) }, `${c.name} is removed from this property.`)) setChosen('')
  }
  const dropAccount = async (c: Channel, propertyId: string, a: { account: string; name: string }) => {
    if (await ask({ title: `Remove ${a.name}?`, rows: [['Property', `${place?.code} ${place?.title}`], ['Platform', c.name]], text: `Only this account is disconnected. The other ${c.name} accounts go on. Also delete our link in this account. Bookings already saved stay.`, yes: 'Remove account', no: 'Keep', danger: true }))
      act(`a${a.account}`, `${BASE}/platforms/account/remove`, { method: 'POST', body: JSON.stringify({ propertyId, channel: c.key, account: a.account }) }, `${a.name} is removed.`)
  }
  const removeSite = async (c: Channel) => {
    if (await ask({ title: `Delete ${c.name} from every property?`, text: 'Bookings already saved stay.', yes: 'Delete', no: 'Keep', danger: true })) act(c.key, `${BASE}/sites/${encodeURIComponent(c.name)}`, { method: 'DELETE' }, `${c.name} is deleted.`)
  }
  const stay = (b: Side) => `${b.source}${b.ref ? ` ${b.ref}` : ''}, ${b.guestName}, ${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}`

  // the same choice of properties as in Notes & Finance
  const SK = stayTypesOf(content.stayTypes), about = new Map(content.properties.map(p => [p.id, p]))
  const gone = Array.from(new Set(o.links.map(l => l.propertyId))).filter(id => !o.properties.some(p => p.id === id))
  const places = [
    ...o.properties.map(p => { const x = about.get(p.id); return { id: p.id, code: p.code, title: p.title, photo: x?.coverImage || x?.images?.[0] || '', kind: (x ? stayKind(x, content.stayTypes ?? null) : '') as string } }).sort((a, b) => a.code.localeCompare(b.code)),
    ...gone.map(id => ({ id, code: 'Deleted', title: 'Deleted property', photo: '', kind: '' })),
  ]
  const types = SK.list.map(k => ({ ...k, n: places.filter(p => p.kind === k.key).length })).filter(k => k.n)
  const place = places.find(p => p.id === scope), kind = place ? place.kind : types.some(k => k.key === type) ? type : ''
  const cards = places.filter(p => !kind || p.kind === kind)
  const choose = (id: string, k = '') => { setScope(id); setType(k); setSaid(''); setChosen(''); window.scrollTo({ top: 0 }) }
  const icon = (on: boolean, soft: string, v: string) => <i aria-hidden="true" style={{ background: on ? undefined : soft }}>{v || '•'}</i>
  const pill = (key: string, on: boolean, ic: React.ReactNode, label: string, go: () => void) => <button type="button" key={key} ref={on ? center : undefined} aria-pressed={on} onClick={go}>{ic}{label}</button>
  const conflicts = o.conflicts.filter(x => !place || x.propertyId === place.id), noRoom = o.withoutRoom.filter(x => !place || x.propertyId === place.id)
  const mapped = place ? o.links.filter(l => l.provider === 'channex' && l.propertyId === place.id) : [], roomsHere = o.properties.find(p => p.id === place?.id)?.rooms
  const more = (provider: Method, channel?: string) => !roomsHere || roomsHere.some(r => !o.links.some(l => l.propertyId === place?.id && l.provider === provider && l.room === r.name && (provider !== 'ical' || l.channel === channel)))

  /** one platform of a property: its two links, room by room in a hotel */
  const sitePanel = (c: Channel, propertyId: string) => {
    const { links, state, error } = siteOf(c, o, propertyId), there = cx?.channels.filter(x => x.key === c.key) ?? [], viaChannex = !!cx && c.methods.includes('channex'), ical = links.filter(l => l.provider === 'ical'), other = links.filter(l => l.provider !== 'ical')
    const next = c.key === 'mytravaly' ? (mt ? 'Now enter the hotel code of this property.' : `Needs an ID and key from ${c.name}.`) : !viaChannex ? '' : !mapped.length ? 'First choose which property this is in Channex.'
      : there.some(x => !x.active && x.properties.some(p => mapped.some(l => l.remoteProperty === p))) ? `Added in Channex but switched off there. Turn ${c.name} on in Channex.` : `Add ${c.name} to this property in your Channex account. It then shows here by itself.`
    const link = (method: Method) => setForm({ kind: 'link', method, channel: c.key, propertyId }), live = ical.filter(l => l.hasImport), deleted = place?.code === 'Deleted'
    const slots = !c.methods.includes('ical') || other.length || deleted ? [] : roomsHere ? roomsHere.map(r => ({ room: r.name, count: r.count })) : [{ room: '', count: 1 }]
    const accounts = accountsOf(links), several = accounts.length > 1, slotted = slots.length ? (accounts.length ? accounts : [{ account: '', name: '', links: [] as Link[] }]) : []
    const buttons = (l: Link) => <><button type="button" className="ab" disabled={!!busy} onClick={() => sync(l)}>{busy === l.id ? 'Starting…' : 'Sync now'}</button><button type="button" className="ab" disabled={!!busy} onClick={() => test(l, c.name)}>{busy === `t${l.id}` ? 'Testing…' : 'Test'}</button></>
    return (
      <article key={c.key} id="cm-site" className="rv-card cm-site" aria-label={c.name}>
        <div className="rv-head">{logo(c)}<b>{c.name}</b><Badge {...state} />
          <div className="cm-act">{live.length === 1 && !several && !roomsHere && buttons(live[0])}
            {!deleted && <button type="button" className="ab" onClick={() => setEdit({ propertyId, platform: c.name })}>+ Add booking</button>}
            {!deleted && <button type="button" className="ab" disabled={!!busy} onClick={() => takeOff(c, propertyId, links)}>Remove {c.name}</button>}</div></div>
        {c.own && <LogoPick value={c.logo} disabled={!!busy} onError={t => tell('This logo cannot be used', t)} onChange={v => act(c.key, `${BASE}/sites/${encodeURIComponent(c.name)}/logo`, { method: 'PUT', body: JSON.stringify({ logo: v }) }, v ? `The logo of ${c.name} is saved.` : `The logo of ${c.name} is removed.`)} />}
        {several && <p>{accounts.length} accounts. A booking in one of them closes the dates on the website, in the other {accounts.length > 2 ? 'accounts' : 'account'} and on all other platforms.</p>}
        {slotted.map(a => { const site = several ? `${c.name} (${a.name})` : c.name, first = a.links[0]; return <div key={a.account} className={several ? 'cm-account' : 'cm-one'} {...(several && { role: 'group', 'aria-label': a.name })}>
        {a.links.length > 0 && (several || first.accountName) && <div className="cm-room"><h3>{several && logo(c)}{a.name}{several && <small><Badge {...(a.links.map(l => stateOfLink(l, o)).find(x => x.tone === 'red') ?? a.links.map(l => stateOfLink(l, o)).find(x => x.tone !== 'green') ?? { text: 'Connected', tone: 'green' })} /></small>}</h3>
          <div className="cm-act">{several && !roomsHere && first.hasImport && buttons(first)}<button type="button" className="ab" disabled={!!busy} onClick={() => setForm({ kind: 'account', channel: c, propertyId, account: a })}>Rename</button>{several && <button type="button" className="ab" disabled={!!busy} onClick={() => dropAccount(c, propertyId, a)}>Remove account</button>}</div></div>}
        {slots.map(({ room, count }) => { const l = a.links.find(x => x.room === room); return <div key={room} className="cm-slot">
          {room && <div className="cm-room"><h3>{room}<small>{count ?? 0} {count === 1 ? 'room' : 'rooms'}</small></h3>{l?.hasImport && <div className="cm-act">{buttons(l)}</div>}</div>}
          {!(count! > 0) ? <p className="lk-no">Enter the number of rooms of this category in the property first.</p>
            : <LinkPair key={`${c.key}${a.account}${room}${propertyId}`} link={l} account={a.account} site={site} channel={c.key} propertyId={propertyId} room={room} count={count} online={o.online} minutes={o.readMinutes} onChanged={t => { setSaid(t); load(); setTimeout(load, 4000) }} />}
          {count! > 1 && c.key === 'airbnb' && <p>One Airbnb listing counts as one of these {count} rooms. It closes on Airbnb when all rooms are taken.</p>}
          {l?.notCopied.map(r => <p key={r.from} className="cm-warn">Closed on {site} from {fmtDay(r.from)}, open again on {fmtDay(r.to)}. Not copied: too long for a booking. {o.closedThere.some(x => x.linkId === l.id && x.from <= r.to && x.to >= r.from) ? 'These dates are still open on the website. To close them, block them in the property under Availability.' : 'If it is one, add it by hand.'}</p>)}
          {!!l?.waiting && <p>{l.waiting} {l.waiting === 1 ? 'update is' : 'updates are'} waiting until {site} reads our link again.</p>}
        </div> })}</div> })}
        {ical.length > 0 && !other.length && !deleted && <div className="cm-act"><button type="button" className="ab" disabled={!!busy} onClick={() => setForm({ kind: 'account', channel: c, propertyId })}>+ Add another {c.name} account</button></div>}
        {(deleted ? links : other).map(l => <div key={l.id} className="cm-link">{l.room && <b>{l.room}</b>}<span>{METHOD[l.provider]}{l.remoteName && `: ${l.remoteName}`}</span><span>Last sync: {l.sentAt ? fmt(l.sentAt) : 'not yet'}</span>
          {l.waiting > 0 && <span>{l.waiting} {l.waiting === 1 ? 'update is' : 'updates are'} waiting</span>}
          <div className="cm-act">{!deleted && buttons(l)}<button type="button" className="ab" onClick={() => remove(l, `${place?.code} ${place?.title}`)}>Remove connection</button></div></div>)}
        {error && !ical.length && <p className="cm-err">{error}</p>}
        {unlinked(c, o, propertyId) && <p className="cm-warn">The website shows this property as listed on {c.name}, but its calendar is not connected. A booking there does not close the dates here, and the other way round. Connect it, or take the link off under “Also listed on” in the property.</p>}
        {!links.length && next && <p>{next}</p>}
        {!deleted && (c.key === 'mytravaly' ? !links.length || more('mytravaly') : viaChannex && !ical.length && (mapped.length ? !!other.length && more('channex') : true)) && <div className="cm-act">
          {c.key === 'mytravaly' ? <button type="button" className="ab ab-primary" onClick={() => (mt ? link('mytravaly') : setForm({ kind: 'mytravaly' }))}>{links.length ? 'Connect another room' : `Connect ${c.name}`}</button> : <button type="button" className="ab" onClick={() => link('channex')}>{links.length ? 'Connect another room' : 'Choose in Channex'}</button>}</div>}
        <details className="cm-more" open><summary>What the buttons do</summary>
          <p><b>Sync now:</b> reads the {c.name} calendar at once. This also happens by itself every {o.readMinutes} minutes.</p><p><b>Test:</b> only checks that the link works. Nothing is changed.</p><p><b>+ Add booking:</b> adds a booking from {c.name} by hand, if it did not come in by itself.</p>
          {c.own && !o.links.some(l => l.channel === c.key) && <button type="button" className="ab" onClick={() => removeSite(c)}>Delete from every property</button>}</details>
      </article>
    )
  }
  const icons = (list: Channel[]) => list.map(c => logo(c) ? <span key={c.key} title={c.name}>{logo(c)}</span> : <span key={c.key}>{c.name}</span>)
  const mine = place ? sitesOf(place.id).map(c => ({ c, ...siteOf(c, o, place.id) })) : [], shown = mine.find(x => x.c.key === chosen) ?? mine.find(x => x.state.tone === 'red') ?? mine.find(x => x.links.length) ?? mine[0]
  const siteNodes: Node[] = mine.map(({ c, state, links }) => ({ key: c.key, title: c.name, icon: logo(c) || undefined, sub: unlinked(c, o, place!.id) ? 'Listed, not connected' : accountsOf(links).length > 1 ? `${accountsOf(links).length} accounts: ${state.text}` : state.text, label: `${c.name}: ${state.text}`, tone: state.tone, on: shown?.c.key === c.key,
    onClick: () => { setChosen(c.key); setSaid(''); if (innerWidth < 761) requestAnimationFrame(() => document.getElementById('cm-site')?.scrollIntoView({ block: 'start', behavior: 'smooth' })) } }))
  const homeNodes: Node[] = cards.map(p => {
    const sites = sitesOf(p.id).map(c => ({ c, ...siteOf(c, o, p.id) })), on = sites.filter(x => x.links.length), done = on.filter(x => x.links.every(l => stateOfLink(l, o).tone === 'green')) /* waiting for the site is not connected yet */, miss = sites.filter(x => unlinked(x.c, o, p.id)), clash = o.conflicts.some(x => x.propertyId === p.id)
    return { key: p.id, title: `${p.code} ${p.title}`.trim(), label: `Open ${p.code} ${p.title}: ${on.length ? on.map(x => x.c.name).join(', ') : 'nothing connected'}`, onClick: () => choose(p.id),
      sub: <>{clash && <Badge text="Double booking" tone="red" />}{on.length ? icons(on.map(x => x.c)) : 'Nothing connected'}<span>{done.length} of {sites.length}</span>{miss.length > 0 && <span>{miss.map(x => x.c.name).join(', ')}: listed, not connected</span>}</>, tone: clash || on.some(x => x.state.tone === 'red') ? 'red' : miss.length ? 'amber' : !on.length ? 'gray' : on.every(x => x.state.tone === 'green') ? 'green' : 'amber' }
  })

  return (
    <div className="rv cm">
      <style>{RV_CSS + CSS + PARTS_CSS}</style>
      <div className="rv-top">
        <div><h1>Channel Manager</h1><p>A booking here or on one site closes the dates on the website and all other connected sites.</p></div>
        <button type="button" className="ab ab-primary" disabled={!o.links.length || !!busy} onClick={() => sync()}>{busy === 'all' ? 'Starting…' : 'Sync all now'}</button>
      </div>

      <div className="rv-pick">
        <div className="rv-tabs" role="group" aria-label="Choose property type">
          {pill('all', !place && !kind, icon(!place && !kind, '#f3efe7', '▦'), 'All properties', () => choose('all'))}
          {types.map(k => pill(k.key, kind === k.key, icon(kind === k.key, k.soft, k.icon), `${k.label} (${k.n})`, () => choose('all', k.key)))}
        </div>
        {kind && <div className="rv-tabs sub" role="group" aria-label="Choose property" style={{ background: SK.get(kind).soft, borderLeftColor: SK.get(kind).color }}>
          {pill('all', !place, icon(!place, '#fff', '▦'), `All ${SK.get(kind).label.toLowerCase()}`, () => choose('all', kind))}
          {cards.map(p => pill(p.id, place === p, <i aria-hidden="true" style={{ background: `#eee6d8 center/cover${p.photo ? ` url("${p.photo}")` : ''}` }} />, `${p.code} ${p.title}`.trim(), () => choose(p.id)))}
        </div>}
      </div>
      <p role="status" className="cm-said">{said}</p>

      {conflicts.map(x => (
        <section key={x.a.id + x.b.id} role="alert" className="cm-alert red"><h2>Double booking: {x.code} on {fmtDay(x.day)}</h2>
          <p>{x.title} is booked twice. Call one of the guests and cancel one booking where it was made.</p>
          <ul>{[x.a, x.b].filter((b, i, l) => l.findIndex(y => y.id === b.id) === i).map(b => <li key={b.id}><button type="button" className="rv-guest" onClick={() => open(b, x.propertyId)}>{stay(b)}</button></li>)}</ul></section>
      ))}
      {(place ? o.closedThere.filter(x => x.propertyId === place.id) : o.closedThere).map(x => { const p = o.properties.find(y => y.id === x.propertyId); return (
        <section key={x.linkId + x.from} role="alert" className="cm-alert"><h2>Closed on {x.site}, open on the website: {p?.code}{x.room && ` ${x.room}`}</h2>
          <p>{p?.title} is closed on {x.site} from {fmtDay(x.from)} and opens again on {fmtDay(x.to)}. This was not copied, because it is too long for one booking. If the property is really closed then, block these dates under Properties → {p?.code} → Availability. If not, open them on {x.site}.</p></section>) })}
      {noRoom.length > 0 && <section className="cm-alert"><h2>Choose the room category</h2><p>These bookings close nothing yet, because they do not say which rooms they take.</p>
        <ul>{noRoom.map(b => <li key={b.id}><button type="button" className="rv-guest" onClick={() => open(b, b.propertyId)}>{b.code}: {stay(b)}</button></li>)}</ul></section>}

      {place ? <section aria-labelledby="cm-sites">
        <div className="cm-bar"><h2 id="cm-sites">Platforms of {place.code} {place.title}</h2>{place.code !== 'Deleted' && <button type="button" className="ab ab-primary" onClick={() => setForm({ kind: 'site' })}>+ Add platform</button>}</div>
        {!o.online && <p className="cm-warn">This website runs only on this computer, so booking sites cannot read our calendar links yet. They work after the website is live.</p>}
        {mine.length ? <Hub name="Platforms of this property" legend="Click a platform to see its links." nodes={siteNodes} center={<><b>{place.code}</b><small>{place.title}</small></>} /> : <p className="rv-no">No platform in the list. Use “+ Add platform”.</p>}
        {shown && sitePanel(shown.c, place.id)}
        {place.code !== 'Deleted' && <BookingCalendar key={`c${place.id}`} fold ids={[place.id]} content={content} view={view} setView={setView} version={version} onChanged={load} onOpen={id => onJump({ id })} onNew={start => onJump({ start })} />}
      </section> : <section aria-labelledby="cm-props"><h2 id="cm-props">What is connected</h2>
        <Hub name="Properties" legend="Click a property to open it." nodes={homeNodes} center={/* eslint-disable-next-line @next/next/no-img-element */ <><img src="/Images/basera-stays-logo-white-v2-240.png" alt="" /><b>Basera Stays</b><small>{cards.length} {cards.length === 1 ? 'property' : 'properties'}</small></>} />
      </section>}

      {!place && (cx || mt) && <section aria-labelledby="cm-acc" className="rv-list"><h2 id="cm-acc">Accounts for all properties</h2>
        <ul className="cm-rows">
          {cx && <li><div><b>Channex</b><span>Certified channel manager for MakeMyTrip, Booking.com, Agoda and Airbnb. {`${cx.environment === 'staging' ? 'Test account' : 'Live account'}, key ends in ${cx.keyEnd}.`}</span>
            {<span>{cx.instant ? 'Bookings come in at once.' : 'Bookings are asked for every 5 minutes.'} Last asked: {cx.pulledAt ? fmt(cx.pulledAt) : 'not yet'}.</span>}{cx.error && <span className="cm-err">{cx.error}</span>}</div>
            <Badge {...(cx.error ? { text: 'Error', tone: 'red' } : { text: 'Connected', tone: 'green' })} />
            <div className="cm-act"><button type="button" className="ab" onClick={() => setForm({ kind: 'channex' })}>Change key</button>
              {!cx.instant && o.online && <button type="button" className="ab" disabled={!!busy} onClick={() => act('hook', `${BASE}/accounts/channex/instant`, { method: 'POST' }, 'Channex now tells this website about every booking at once.')}>Turn on instant bookings</button>}
              <button type="button" className="ab" onClick={() => disconnect('channex', 'Channex')}>Disconnect</button></div></li>}
          {mt && <li><div><b>MyTravaly</b><span>{`Channel manager ID ${mt.managerId}, key ends in ${mt.keyEnd}.`}</span>{mt.error && <span className="cm-err">{mt.error}</span>}</div>
            <Badge {...(mt.error ? { text: 'Error', tone: 'red' } : o.links.some(l => l.provider === 'mytravaly' && l.sentAt) ? { text: 'Connected', tone: 'green' } : { text: 'Not used yet', tone: 'amber' })} />
            <div className="cm-act"><button type="button" className="ab" onClick={() => setForm({ kind: 'mytravaly' })}>Change</button><button type="button" className="ab" onClick={() => disconnect('mytravaly', 'MyTravaly')}>Disconnect</button></div></li>}
        </ul>
      </section>}

      <Logs key={place?.id ?? 'all'} version={version} busy={busy} onRetry={id => { const l = o.links.find(x => x.id === id); if (l) sync(l) }} known={o.links.filter(l => l.provider !== 'ical' || l.hasImport).map(l => l.id)} properties={o.properties} only={place?.id} />

      {form?.kind === 'channex' && <ChannexForm old={cx?.environment} onClose={() => setForm(null)} onSaved={() => { setForm(null); setSaid('Channex is connected. Now open a property and choose which one it is there.'); load() }} />}
      {form?.kind === 'mytravaly' && <MyTravalyForm old={mt} onClose={() => setForm(null)} onSaved={() => { setForm(null); setSaid('Saved. The key is checked when you connect a property.'); load() }} />}
      {form?.kind === 'link' && <LinkForm o={o} start={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setSaid('Property connected.'); load(); setTimeout(load, 4000) }} />}
      {form?.kind === 'site' && place && <SiteForm propertyId={place.id} here={mine.map(x => ({ c: x.c, more: x.links.some(l => l.provider === 'ical') && x.links.every(l => l.provider === 'ical') }))}
        onHere={({ c, more }, name) => { setChosen(c.key); setSaid(more ? '' : `${c.name} is already in the list. Connect it below.`); setForm(more ? { kind: 'account', channel: c, propertyId: place.id, name } : null) }} back={o.channels.filter(c => !mine.some(x => x.c.key === c.key))} onClose={() => setForm(null)} onSaved={key => { setForm(null); setSaid('Platform added.'); if (key) setChosen(key); load() }} />}
      {form?.kind === 'account' && <AccountForm start={form.name} c={form.channel} propertyId={form.propertyId} account={form.account} rooms={roomsHere} onClose={() => setForm(null)} onSaved={() => { setForm(null); setSaid(form.account ? 'The name is saved.' : `Account added. Now copy its “Basera to ${form.channel.name}” link and add it in that account.`); load(); setTimeout(load, 4000) }} />}
      {edit && <PlatformDialog start={edit} properties={content.properties} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}

function Logs({ version, properties, only, busy, onRetry, known }: { version: number; properties: Prop[]; only?: string; busy: string; onRetry: (linkId: string) => void; known: string[] }) {
  const [status, setStatus] = useState(''), [property, setProperty] = useState(only ?? ''), [page, setPage] = useState(1)
  const [res, setRes] = useState<ApiResult<Log[]> | null>(null), [again, setAgain] = useState(0)
  useEffect(() => { let on = true; api<Log[]>(`${BASE}/logs?${new URLSearchParams({ status, property, page: String(page) })}`).then(r => { if (on) setRes(r) }); return () => { on = false } }, [status, property, page, version, again])
  return (
    <section aria-labelledby="cm-log" className="rv-list">
      <div className="cm-bar"><h2 id="cm-log">Sync log</h2>
        {!only && <select aria-label="Property" value={property} onChange={e => { setProperty(e.target.value); setPage(1) }}><option value="">All properties</option>{properties.map(p => <option key={p.id} value={p.id}>{p.code} {p.title}</option>)}</select>}
        <select aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}><option value="">Every status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></div>
      {!res ? <Skeleton kind="lines" /> : !res.ok ? <Notice {...res} onRetry={() => setAgain(n => n + 1)} /> : !res.data.length ? <p className="rv-no">{status || (property && !only) ? 'Nothing found.' : 'Nothing yet. Every update to and from the booking sites is written down here.'}</p> : <>
        <div className="cm-table"><table><thead><tr><th>Time</th><th>Property</th><th>Booking</th><th>From</th><th>To</th><th>Status</th></tr></thead>
          <tbody>{res.data.map(l => <tr key={l.id}>
            <td data-l="Time">{fmt(l.createdAt)}</td><td data-l="Property"><b>{l.propertyCode || 'Not known'}</b> {l.propertyTitle}</td>
            <td data-l="Booking"><span>{l.bookingRef && <b>{l.bookingRef}<br /></b>}{l.action}</span></td><td data-l="From">{l.source}</td><td data-l="To">{l.target}</td>
            <td data-l="Status"><span><Badge text={STATUS[l.status][0]} tone={STATUS[l.status][1]} />{l.attempts > 1 && <small>{l.attempts} tries</small>}{l.error && <small className="cm-err">{l.error}</small>}{(l.status === 'failed' || l.status === 'retrying') && l.linkId && known.includes(l.linkId) && <button type="button" className="ab" disabled={!!busy} onClick={() => onRetry(l.linkId!)}>Try again</button>}</span></td></tr>)}</tbody></table></div>
        <Pager meta={res.meta} onPage={setPage} /></>}
    </section>
  )
}

type FormProps = { onSaved: () => void; onClose: () => void }
/** sends the form; the text of a problem stays in it */
function useSave(onSaved: () => void) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const send = async (url: string, method: string, body: object) => { setBusy(true); setErr(''); const r = await api(url, { method, body: JSON.stringify(body) }); setBusy(false); if (r.ok) onSaved(); else setErr(r.error) }
  return { busy, err, setErr, send }
}
const secret = { type: 'password', autoComplete: 'new-password', spellCheck: false } as const // never kept by the browser, never shown

function ChannexForm({ old, onSaved, onClose }: FormProps & { old?: string }) {
  const id = useId(), [apiKey, setKey] = useState(''), [environment, setEnv] = useState(old ?? 'production'), s = useSave(onSaved)
  return <FormDialog title="Connect Channex" changed={!!apiKey} busy={s.busy} err={s.err} yes="Check and connect" onClose={onClose} onSave={() => s.send(`${BASE}/accounts/channex`, 'PUT', { apiKey, environment })}>
    <div className="wide cm-help"><ol><li>Open an account at channex.io and add your properties and room types there.</li><li>In Channex, connect MakeMyTrip, Booking.com, Agoda and Airbnb to them.</li><li>In Channex, open your profile, create an API key and paste it here.</li></ol></div>
    <div className="wide"><label htmlFor={id + 'k'}>API key *</label><input id={id + 'k'} required maxLength={300} value={apiKey} onChange={e => setKey(e.target.value.trim())} {...secret} /></div>
    <div className="wide"><label htmlFor={id + 'e'}>Account</label><select id={id + 'e'} value={environment} onChange={e => setEnv(e.target.value)}><option value="production">Live (app.channex.io)</option><option value="staging">Test (staging.channex.io)</option></select></div>
    <p className="wide pfd-note">The key is stored encrypted on the server and is never shown again.</p>
  </FormDialog>
}
function MyTravalyForm({ old, onSaved, onClose }: FormProps & { old: Overview['accounts']['mytravaly'] }) {
  const id = useId(), [f, setF] = useState({ managerId: old?.managerId ?? '', key: '', apiUrl: old?.apiUrl ?? '' }), s = useSave(onSaved), set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  return <FormDialog title="Connect MyTravaly" changed={!!f.key} busy={s.busy} err={s.err} yes="Save" onClose={onClose} onSave={() => s.send(`${BASE}/accounts/mytravaly`, 'PUT', f)}>
    <p className="wide pfd-note">MyTravaly gives you these three on request, together with an access token for each hotel.</p>
    <div className="wide"><label htmlFor={id + 'm'}>Channel manager ID *</label><input id={id + 'm'} required maxLength={100} autoComplete="off" value={f.managerId} onChange={e => set({ managerId: e.target.value })} /></div>
    <div className="wide"><label htmlFor={id + 'k'}>Channel manager key{old ? '' : ' *'}</label><input id={id + 'k'} required={!old} maxLength={300} placeholder={old ? 'Leave empty to keep the saved key' : ''} value={f.key} onChange={e => set({ key: e.target.value.trim() })} {...secret} /></div>
    <div className="wide"><label htmlFor={id + 'u'}>API address *</label><input id={id + 'u'} type="url" required maxLength={300} autoComplete="off" placeholder="https://….mytravaly.com/v1/" value={f.apiUrl} onChange={e => set({ apiUrl: e.target.value.trim() })} /></div>
  </FormDialog>
}
/** The platform of the list that a typed name means ("MMT", "makemytrip 2"…) */
const meant = (name: string, list: Channel[]) => {
  const plain = (v: string) => v.toLowerCase().replace(/[\s.&'-]/g, ''), k = plain(name).replace(/^(mmt|goibibo)/, 'makemytrip')
  return list.find(c => plain(c.name) === k) ?? list.find(c => !c.own && k.startsWith(plain(c.name).replace(/com$/, '')))
}
/** Logo of a platform: the admin's own, else ours of a known one */
const logo = (c: Channel) => (c.logo || sourceLogo(c.name)) && /* eslint-disable-next-line @next/next/no-img-element */ <img src={c.logo || sourceLogo(c.name)} alt="" />
type Here = { c: Channel; more: boolean /* another account can be added */ }
/** Puts a platform back that was taken off this property, or adds one that is not in the list */
function SiteForm({ propertyId, back, here, onHere, onSaved, onClose }: { propertyId: string; back: Channel[]; here: Here[]; onHere: (h: Here, name: string) => void; onSaved: (key: string) => void; onClose: () => void }) {
  const id = useId(), [name, setName] = useState(''), [own, setLogo] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const send = async (url: string, body: object, key = '') => { setBusy(true); setErr(''); const r = await api<{ key?: string }>(url, { method: 'POST', body: JSON.stringify(body) }); setBusy(false); if (r.ok) onSaved(key || (r.data.key ?? '')); else setErr(r.error) }
  const known = meant(name, [...here.map(h => h.c), ...back]), auto = known && !own ? known : undefined
  return <FormDialog title="Add platform" changed={!!(name || own)} busy={busy} err={err} yes="Add platform" onClose={onClose} onSave={() => {
    // in the list already: one more account of it is meant
    const c = meant(name, here.map(h => h.c)), h = here.find(x => x.c === c)
    if (h) onHere(h, name.trim().toLowerCase() === h.c.name.toLowerCase() || /^mmt$/i.test(name.trim()) ? '' : name.trim()); else send(`${BASE}/sites`, { name, propertyId, logo: own })
  }}>
    {here.some(h => h.more) && <div className="wide"><span className="pfd-note">Another account of a platform that is connected:</span><div className="cm-act cm-back">{here.filter(h => h.more).map(h => <button type="button" key={h.c.key} className="ab" disabled={busy} onClick={() => onHere(h, '')}>{logo(h.c)}+ {h.c.name} account</button>)}</div></div>}
    {back.length > 0 && <div className="wide"><span className="pfd-note">Removed earlier. Click to add again:</span><div className="cm-act cm-back">{back.map(c => <button type="button" key={c.key} className="ab" disabled={busy} onClick={() => send(`${BASE}/platforms/add`, { propertyId, channel: c.key }, c.key)}>{logo(c)}+ {c.name}</button>)}</div></div>}
    <div className="wide"><label htmlFor={id}>{back.length || here.some(h => h.more) ? 'Or another platform *' : 'Name of the platform *'}</label><input id={id} required minLength={2} maxLength={40} autoComplete="off" placeholder="For example Vrbo" value={name} onChange={e => { setName(e.target.value); setErr('') }} /></div>
    {auto ? <p className="wide cm-known" role="status">{logo(auto)}{auto.name} is a known platform{logo(auto) ? ': its logo is added by itself' : ''}.</p> : <div className="wide"><span className="pfd-note">Logo (optional)</span><LogoPick value={own} disabled={busy} onChange={v => { setLogo(v); setErr('') }} onError={setErr} /></div>}
    <p className="wide pfd-note">A new platform shows in every property. Connect it with its calendar link. If it has none, add its bookings by hand: the dates then close on the website and all connected platforms, but not on this one.</p>
  </FormDialog>
}
/** One more account of the same site for this property, or another name for one that is there */
function AccountForm({ start = '', c, propertyId, account, rooms, onSaved, onClose }: FormProps & { start?: string; c: Channel; propertyId: string; account?: { account: string; name: string }; rooms?: Prop['rooms'] }) {
  const id = useId(), s = useSave(onSaved), [name, setName] = useState(account?.name ?? start), [importUrl, setUrl] = useState(''), fit = rooms?.filter(r => r.count === 1 || (c.key === 'airbnb' && r.count! > 0)), [room, setRoom] = useState(fit?.length === 1 ? fit[0].name : '')
  const save = () => (account ? s.send(`${BASE}/platforms/account/name`, 'POST', { propertyId, channel: c.key, account: account.account, name }) : s.send(`${BASE}/links`, 'POST', { provider: 'ical', channel: c.key, propertyId, room, importUrl, newAccount: true, accountName: name }))
  return <FormDialog title={account ? 'Rename this account' : `Add another ${c.name} account`} changed={name !== (account?.name ?? '') || !!importUrl} busy={s.busy} err={s.err} yes={account ? 'Save name' : 'Add account'} onClose={onClose} onSave={save}>
    <div className="wide"><label htmlFor={id + 'n'}>Name of this account *</label><input id={id + 'n'} required maxLength={40} autoComplete="off" placeholder="For example the login or listing name" value={name} onChange={e => { setName(e.target.value); s.setErr('') }} /></div>
    {logo(c) && <p className="wide cm-known">{logo(c)}The {c.name} logo is shown by itself.</p>}
    {!account && <>
      {rooms && <div className="wide"><label htmlFor={id + 'r'}>Room category *</label><select id={id + 'r'} required value={room} onChange={e => setRoom(e.target.value)}><option value="" disabled>{fit?.length ? 'Choose…' : 'No category with one room'}</option>{fit?.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}</select></div>}
      <div className="wide"><label htmlFor={id + 'u'}>Link from this account, under “Export calendar”</label><input id={id + 'u'} type="url" maxLength={2000} autoComplete="off" placeholder="https://" value={importUrl} onChange={e => { setUrl(e.target.value.trim()); s.setErr('') }} /></div>
      <p className="wide pfd-note">Copy it while you are logged in to this second account: each account has its own link. You can also add it later. After saving you get a separate link of ours for this account.</p></>}
  </FormDialog>
}
/** One property (or room category) here = one there */
function LinkForm({ o, start, onSaved, onClose }: FormProps & { o: Overview; start: { method?: Method; channel?: string; propertyId?: string } }) {
  const id = useId(), s = useSave(onSaved)
  const allowed = o.channels.find(c => c.key === start.channel)?.methods
  const usable = (['channex', 'mytravaly'] as const).filter(m => o.accounts[m] && (!allowed || allowed.includes(m)))
  const [f, setF] = useState({ provider: (usable.find(m => m === start.method) ?? usable[0]) as Method, channel: start.channel ?? '', propertyId: start.propertyId ?? '', room: '', remoteProperty: '', remoteRoom: '', accessToken: '' })
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); s.setErr('') }
  const [remote, setRemote] = useState<Remote[] | null>(null), [loading, setLoading] = useState(false), { setErr } = s
  useEffect(() => {
    if (f.provider !== 'channex') return
    let on = true; setRemote(null); setLoading(true)
    api<Remote[]>(`${BASE}/remote/channex`).then(r => { if (!on) return; setLoading(false); if (r.ok) setRemote(r.data); else setErr(r.error) })
    return () => { on = false }
  }, [f.provider, setErr])
  const loadRooms = async () => {
    setLoading(true); s.setErr('')
    const r = await api<{ name: string; rooms: Remote['rooms'] }>(`${BASE}/remote/mytravaly`, { method: 'POST', body: JSON.stringify({ hotelCode: f.remoteProperty, accessToken: f.accessToken }) }); setLoading(false)
    if (r.ok) setRemote([{ id: f.remoteProperty, title: r.data.name, rooms: r.data.rooms }]); else s.setErr(r.error)
  }
  const prop = o.properties.find(p => p.id === f.propertyId), there = remote?.find(r => r.id === f.remoteProperty)
  const mine = prop?.rooms ? prop.rooms.find(r => r.name === f.room)?.count : prop ? 1 : null, theirs = there?.rooms.find(r => r.id === f.remoteRoom)?.count
  return <FormDialog title="Connect a property" changed={!!(f.accessToken || f.remoteRoom)} busy={s.busy} err={s.err} yes="Connect" onClose={onClose} onSave={() => s.send(`${BASE}/links`, 'POST', { ...f, room: prop?.rooms ? f.room : '' })}>
    <div className="wide"><label htmlFor={id + 'm'}>Method</label><select id={id + 'm'} value={f.provider} onChange={e => { setRemote(null); set({ provider: e.target.value as Method, remoteProperty: '', remoteRoom: '' }) }}>{usable.map(m => <option key={m} value={m}>{METHOD[m]}</option>)}</select></div>
    <div className={prop?.rooms ? '' : 'wide'}><label htmlFor={id + 'p'}>Property here *</label><select id={id + 'p'} required disabled={!!start.propertyId} value={f.propertyId} onChange={e => set({ propertyId: e.target.value, room: '' })}><option value="" disabled>Choose…</option>{o.properties.map(p => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}</select></div>
    {prop?.rooms && <div><label htmlFor={id + 'r'}>Room category *</label><select id={id + 'r'} required value={f.room} onChange={e => set({ room: e.target.value })}><option value="" disabled>Choose…</option>{prop.rooms.map(r => <option key={r.name} value={r.name}>{r.name} ({r.count ?? 0} rooms)</option>)}</select></div>}
      {f.provider === 'mytravaly' && <><div><label htmlFor={id + 'h'}>Hotel code *</label><input id={id + 'h'} required inputMode="numeric" maxLength={15} autoComplete="off" value={f.remoteProperty} onChange={e => { setRemote(null); set({ remoteProperty: e.target.value.replace(/\D/g, ''), remoteRoom: '' }) }} /></div>
        <div><label htmlFor={id + 't'}>Access token *</label><input id={id + 't'} required maxLength={300} value={f.accessToken} onChange={e => { setRemote(null); set({ accessToken: e.target.value.trim(), remoteRoom: '' }) }} {...secret} /></div>
        <div className="wide"><button type="button" className="ab" disabled={!f.remoteProperty || !f.accessToken || loading} onClick={loadRooms}>{loading ? 'Loading…' : 'Load rooms'}</button></div></>}
      {f.provider === 'channex' && <div className="wide"><label htmlFor={id + 'x'}>Property in Channex *</label><select id={id + 'x'} required value={f.remoteProperty} onChange={e => set({ remoteProperty: e.target.value, remoteRoom: '' })}><option value="" disabled>{loading ? 'Loading…' : remote && !remote.length ? 'No property there yet' : 'Choose…'}</option>{remote?.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}</select></div>}
      <div className="wide"><label htmlFor={id + 'y'}>Room there *</label><select id={id + 'y'} required disabled={!there} value={f.remoteRoom} onChange={e => set({ remoteRoom: e.target.value })}><option value="" disabled>Choose…</option>{there?.rooms.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}</select></div>
      {mine != null && theirs != null && mine !== theirs && <p role="status" className="wide cm-warn">There are {mine} here but {theirs} in Channex. The number from here is sent; please correct it in Channex too.</p>}
      <p className="wide pfd-note">All open dates are sent at once: dates booked or blocked here close there, free dates open there.</p>
  </FormDialog>
}

const CSS = `
.cm{gap:24px}
.cm-said{margin:-12px 0 -8px;min-height:20px;font-size:14px;font-weight:600;color:#1f5f35}
.cm-alert{padding:16px 20px;background:#fbe7c6;color:#5d3d0c}.cm-alert.red{background:#fde2df;color:#7d231a}
.rv .cm-alert h2{margin:0 0 4px!important;color:inherit}.cm-alert p{margin:0 0 6px}
.rv .cm-alert li{display:block;padding:4px 0;border:0}.cm-alert .rv-guest{color:inherit;overflow-wrap:anywhere}
.cm-site img{width:44px;height:22px;object-fit:contain}.cm-site .rv-head>b{font-size:16px}
.cm-site p{margin:0;color:#5f5546}.cm .cm-site{margin-top:20px;font-size:14px;padding:22px;gap:16px;border-top:4px solid #1f3d2b}.cm-site .rv-head{flex-wrap:wrap}.cm-site .rv-head .cm-act{margin-left:auto}
.cm-one{display:grid;gap:12px}.cm-account{display:grid;gap:12px;padding:16px;border:1px solid #d9cdb8;border-radius:12px}.cm-account h3 small{display:inline-block}.cm-slot{display:grid;gap:12px}.cm-slot+.cm-slot{padding-top:16px;border-top:1px solid #ebe3d4}.cm-room{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}.rv .cm-room h3{margin:0!important;font-size:16px}.cm-room small{margin-left:8px;font-size:14px;font-weight:400;color:#5f5546}.cm-back{margin-top:8px}.cm-back .ab{display:inline-flex;align-items:center;gap:8px}.cm-back img,.cm-known img{width:32px;height:20px;object-fit:contain}.pfd .cm-known{display:flex;align-items:center;gap:10px;margin:0;font-size:14px;color:#3f3526}.rv .cm-room h3 img{margin-right:10px;vertical-align:middle}
.cm-link{display:grid;gap:3px;padding-top:10px;border-top:1px solid #ebe3d4;overflow-wrap:anywhere}.cm-link>span{color:#5f5546}.cm-site .cm-link .cm-act{margin-top:6px}
.cm .cm-err{color:#a3352a;overflow-wrap:anywhere}
.cm-warn,.pfd .cm-warn{margin:0;padding:10px 14px;background:#fbe7c6;color:#6d4610;font-size:14px}
.cm>section>.cm-warn{margin-bottom:14px}main.ed-sq:not(#_) .cm-link{border-radius:0!important}
.cm .bkc{margin-top:24px}
.cm-more{margin-top:12px;font-size:14px;color:#5f5546}.cm-more summary{cursor:pointer;padding:8px 0;font-weight:600}.cm-more p{margin:0 0 6px;line-height:1.5}
.cm-act{display:flex;flex-wrap:wrap;gap:8px}
.rv .cm-rows li{grid-template-columns:minmax(0,1fr) auto minmax(0,auto)}
.cm-rows li>div:first-child{display:grid;gap:2px;min-width:0;overflow-wrap:anywhere}.cm-rows li>div>span{font-size:14px;color:#5f5546}
.rv .cm-rows li:first-child{border-top:0}
.cm-rows .cm-act{justify-content:flex-end;max-width:420px}
.cm-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px}.rv .cm-bar h2{flex:1 1 200px;margin:0!important}
.cm-bar select{height:40px;max-width:100%;padding:0 10px;border:1px solid #d9cdb8;background:#fff;font:inherit;font-size:15px}
.cm-table{overflow-x:auto}.cm-table table{width:100%;border-collapse:collapse;font-size:14px}
.cm-table th{padding:8px 12px 8px 0;text-align:left;font-weight:600;color:#6b5e4b}
.cm-table td{padding:10px 12px 10px 0;border-top:1px solid #ebe3d4;vertical-align:top;overflow-wrap:anywhere}.cm-table td:is(:first-child,:nth-child(4)){white-space:nowrap}
.cm-table small{display:block;margin-top:4px;font-size:13px;color:#6b5e4b}
.pfd .cm-help ol{margin:0;padding-left:20px;font-size:14px;line-height:1.6;color:#3f3526}
@media (max-width:760px){
  .cm .rv-cards{grid-template-columns:minmax(0,1fr)}
  .rv .cm-rows li{grid-template-columns:minmax(0,1fr) auto;align-items:start}.cm-rows .cm-act{grid-column:1/-1;justify-content:flex-start;max-width:none}
  .cm-bar select{flex:1 1 140px;min-width:0;font-size:16px}
  .cm-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .cm-table tr{display:block;padding:10px 0;border-top:1px solid #ebe3d4}
  .cm-table td,.cm-table td:is(:first-child,:nth-child(4)){display:grid;grid-template-columns:80px minmax(0,1fr);gap:8px;padding:3px 0;border:0;white-space:normal}
  .cm-table td::before{content:attr(data-l);color:#6b5e4b}.cm-table td:nth-child(2){display:block}.cm-table td:nth-child(2)::before{content:none}
}
`
