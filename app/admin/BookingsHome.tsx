'use client'
// First page of the Bookings tab: kinds of property, a card per property, future and completed bookings property by property.
// A property has a page of its own: numbers, calendar, new booking, all its bookings.
import { useCallback, useEffect, useId, useState } from 'react'
import { EmptyState, Skeleton } from '../components/Placeholder'
import type { PropertyItem, SiteContent } from '@/lib/types'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { bookingLogo } from './SourceIcon'
import { center, api, fmtDay, Badge, Notice, Tile, type ApiResult } from './BackendPanels'
import BookingCalendar, { asPlatform, propertyColor, type CalendarView, type Stay } from './BookingCalendar'
import { nightsOf } from './BookingsPanel'
import BookedByDate from './BookedByDate'
import { useGuestMessages } from './GuestMessages'
import GuestDetails from './GuestDetails'
import type { PropertyUpdate } from './BookingsPanel'
import PlatformDialog, { detailsMissing, rupees, type PlatformBooking } from './PlatformDialog'

const API = '/api/v1/admin/platform-bookings'
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const NONE_DONE = 'No completed bookings yet. A booking moves here by itself after check-out.'
const today = () => new Date().toLocaleDateString('en-CA')
const isOff = (b: Stay) => b.status === 'cancelled' || b.noShowKept != null
/** the check-out time has passed (bookings from other sites: 11 AM) */
const isDone = (b: Stay) => { const now = new Date(); return `${b.checkOut} ${b.checkOutTime || '11:00'}` <= `${today()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` }

function Row({ b, color, onClick }: { b: Stay; color?: string /* also say which property */; onClick: () => void }) {
  const logo = bookingLogo(b), left = b.kind === 'direct' ? b.amount - b.received : 0, day = b.checkIn === b.checkOut, missing = !isOff(b) && detailsMissing({ synced: b.details?.synced, platform: b.source, guestName: b.guestName })
  return (
    <li><button type="button" onClick={onClick}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={b.kind === 'direct' ? 'bh-src logo own' : logo ? 'bh-src logo' : 'bh-src'}>{logo && <img src={logo} alt={b.kind === 'direct' ? '' : b.source} />}{b.kind === 'direct' ? 'Offline' : !logo && b.source}</span>
      <span className="bh-who"><b>{b.guestName}</b><span>{color && <strong><i style={{ background: color }} />{b.propertyCode}</strong>}{[b.ref, b.room].filter(Boolean).join(', ')}</span></span>
      <span className="bh-when"><b>{fmtDay(b.checkIn)}{day ? '' : ` to ${fmtDay(b.checkOut)}`}</b><span>{day ? 'Day visit' : count(nightsOf(b.checkIn, b.checkOut).length, 'night')}</span></span>
      <span className="bh-money"><b>{missing && !b.amount ? 'Dates blocked' : rupees(b.noShowKept ?? b.amount)}</b>{missing ? <Badge text="Fill in details" tone="amber" /> : b.status === 'cancelled' ? <Badge text="Cancelled" tone="red" /> : b.noShowKept != null ? <Badge text="No-show" tone="amber" /> : b.kind === 'direct' && <Badge text={left > 0 ? `${rupees(left)} left` : 'Paid in full'} tone={left > 0 ? 'amber' : 'green'} />}</span>
    </button></li>
  )
}

/** A section that opens and closes */
function Fold({ title, info, open, onToggle, children }: { title: string; info: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const id = useId()
  return (
    <section aria-label={title} className="bh-fold">
      <h2><button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>{title}<em>{info}</em><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button></h2>
      {open && <div id={id} className="bh-in">{children}</div>}
    </section>
  )
}
/** Rows, the first few at once */
type RowsProps = { rows: Stay[]; label: string; onOpen: (b: Stay) => void; first?: number; colorOf?: (id: string) => string }
export function Rows({ rows, label, onOpen, first = Infinity, colorOf }: RowsProps) {
  const [all, setAll] = useState(false)
  return <>
    <ul className="bh-list" aria-label={label}>{(all ? rows : rows.slice(0, first)).map(b => <Row key={b.id} b={b} color={colorOf?.(b.propertyId)} onClick={() => onOpen(b)} />)}</ul>
    {!all && rows.length > first && <button type="button" className="ab" style={{ marginTop: 10 }} onClick={() => setAll(true)}>Show all {rows.length}</button>}
  </>
}

/** Rows under the month of their check-in */
function Months({ rows, label, ...rest }: RowsProps) {
  return <>{Array.from(new Set(rows.map(b => b.checkIn.slice(0, 7)))).map(m => {
    const list = rows.filter(b => b.checkIn.startsWith(m)), name = new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    return <div key={m} className="bh-group"><h3>{name}<em>{count(list.length, 'booking')}</em></h3><Rows rows={list} label={`${label}, ${name}`} {...rest} /></div>
  })}</>
}

// ---- the chosen dates ----
const plus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const monthDays = (n: number) => { const d = new Date(), day = (m: number, x: number) => new Date(d.getFullYear(), d.getMonth() + m, x).toLocaleDateString('en-CA'); return [day(n, 1), day(n + 1, 0)] }
const THESE = (v: CalendarView) => (v.source ? 'with these filters' : 'in these dates')
const wrong = (v: CalendarView) => !!v.from && !!v.to && v.to < v.from
/** Any day of the stay, the check-out day too, is in the chosen dates, and it came the chosen way */
const inDates = (v: CalendarView) => (b: Stay) => (!v.source || b.kind === v.source) && !wrong(v) && (!v.from || b.checkOut >= v.from) && (!v.to || b.checkIn <= v.to)
function DateBar({ view, setView, children }: Pick<Props, 'view' | 'setView'> & { children?: React.ReactNode }) {
  const from = view.from ?? '', to = view.to ?? '', set = (d: { from?: string; to?: string }) => setView(v => ({ ...v, ...d, folds: {} /* new dates: sections open as needed */ }))
  const quick: [string, string, string][] = [['All dates', '', ''], ['Today', today(), today()], ['Next 7 days', today(), plus(6)], ['This month', ...monthDays(0)] as [string, string, string], ['Next month', ...monthDays(1)] as [string, string, string]]
  return (
    <section aria-label="Choose dates" className="bh-dates">
      {children}
      <div className="bh-pills" role="group" aria-label="Offline or online">{([['All bookings', undefined], ['Offline', 'direct'], ['Online', 'platform']] as const).map(([n, k]) => <button key={n} type="button" aria-pressed={view.source === k} onClick={() => setView(v => ({ ...v, source: k, folds: {} }))}>{n}</button>)}</div>
      <div className="bh-pills" role="group" aria-label="Quick dates">{quick.map(([n, a, z]) => <button key={n} type="button" aria-pressed={from === a && to === z} onClick={() => set({ from: a, to: z })}>{n}</button>)}</div>
      <div className="bh-range">
        <label>From<input type="date" value={from} onChange={e => set({ from: e.target.value })} /></label>
        <label>To<input type="date" value={to} min={from || undefined} onChange={e => set({ to: e.target.value })} /></label>
      </div>
      {wrong(view) && <p role="alert">The “To” date is before the “From” date.</p>}
    </section>
  )
}

type Props = { content: SiteContent; view: CalendarView; setView: (f: (v: CalendarView) => CalendarView) => void; onOpen: (id: string) => void; onNew: (start: { propertyId: string; checkIn: string }) => void; onProperty: (u: PropertyUpdate) => void }
export default function BookingsHome(p: Props) {
  const { content, view, setView, onOpen } = p
  const props = [...content.properties].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '')), chosen = props.find(x => x.id === view.prop)
  const [version, setVersion] = useState(0)
  const [msgs, reloadMessages] = useGuestMessages(!!view.booked), messages = msgs?.ok ? msgs.data : []
  const [form, setForm] = useState<Partial<PlatformBooking> | null>(null)
  const reload = useCallback(() => setVersion(v => v + 1), [])
  // a stay that ends while the page is open moves to "Completed" by itself
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 60_000); return () => clearInterval(t) }, [])
  const open = (b: Stay) => (b.kind === 'direct' ? onOpen(b.id) : setForm(asPlatform(b)))
  const fold = (key: string, first: boolean) => ({ open: view.folds?.[key] ?? first, onToggle: () => setView(v => ({ ...v, folds: { ...v.folds, [key]: !(v.folds?.[key] ?? first) } })) })
  const shared = { ...p, props, version, reload, open, fold, messages, reloadMessages }
  return (
    <div className="bh">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {!chosen && <div className="bh-main" role="group" aria-label="Show bookings">{([['By property', undefined], ['By booking date', view.booked && view.booked !== 'info' ? view.booked : 'in'], ['Details', 'info']] as const).map(([n, k]) => <button key={n} type="button" aria-pressed={view.booked === k} onClick={() => setView(v => ({ ...v, booked: k }))}>{n}</button>)}</div>}
      {chosen ? <OneProperty key={chosen.id} {...shared} property={chosen} /> : view.booked && !msgs ? <Skeleton kind="lines" /> : view.booked && msgs && !msgs.ok ? <Notice {...msgs} onRetry={reloadMessages} /> : view.booked === 'info' ? <GuestDetails {...shared} /> : view.booked ? <BookedByDate {...shared} /> : <AllProperties {...shared} />}
      {form && <PlatformDialog start={form} properties={content.properties} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload() }} />}
    </div>
  )
}
type Shared = Props & { props: PropertyItem[]; version: number; reload: () => void; open: (b: Stay) => void; fold: (key: string, first: boolean) => { open: boolean; onToggle: () => void } }

/** Tabs per kind of property like in the Overview, a card per property, then future and completed bookings property by property */
function AllProperties({ content, view, setView, onOpen, onNew, props, version, reload, open, fold }: Shared) {
  const [res, setRes] = useState<[ApiResult<Stay[]>, ApiResult<Stay[]>] | null>(null)
  useEffect(() => { let on = true; Promise.all([api<Stay[]>(`${API}/upcoming?from=${today()}`), api<Stay[]>(`${API}/completed?to=${today()}`)]).then(r => { if (on) setRes(r) }); return () => { on = false } }, [version])
  const SK = stayTypesOf(content.stayTypes), kindOf = (x: PropertyItem) => stayKind(x, content.stayTypes ?? null)
  const kinds = SK.list.map(k => ({ ...k, n: props.filter(x => kindOf(x) === k.key).length })).filter(k => k.n)
  const type = kinds.some(k => k.key === view.type) ? view.type! : '', shown = type ? props.filter(x => kindOf(x) === type) : props
  const [ahead, past] = (res ?? [null, null]).map(r => (r?.ok ? r.data : []))
  // a deleted property can still have bookings: they stay in "All properties", in groups of their own at the end
  const mine = (rows: Stay[]) => rows.filter(b => shown.some(x => x.id === b.propertyId) || (!type && !props.some(x => x.id === b.propertyId)))
  const picked = !!(view.from || view.to || view.source), hit = inDates(view), colorOf = (id: string) => propertyColor(content.properties, id)
  const allFuture = mine(ahead.filter(b => !isDone(b))), allDone = mine(past.filter(isDone)), future = allFuture.filter(hit), done = allDone.filter(hit), failed = res?.find(r => !r.ok)
  const tab = (key: string, icon: string, label: string, soft: string) => <button key={key} ref={type === key ? center : undefined} type="button" aria-pressed={type === key} onClick={() => setView(v => ({ ...v, type: key }))}><span aria-hidden="true" style={{ background: type === key ? 'rgba(255,255,255,.18)' : soft }}>{icon}</span>{label}</button>
  const groups = (rows: Stay[], name: string, first?: number) => {
    if (view.byDate) return <Months rows={rows} label={name} onOpen={open} colorOf={colorOf} />
    const gone = Array.from(new Map(rows.filter(b => !props.some(x => x.id === b.propertyId)).map(b => [b.propertyId, { id: b.propertyId, code: b.propertyCode, title: `${b.propertyTitle} (deleted)` }])).values())
    return [...shown.map(x => ({ id: x.id, code: x.code ?? '', title: x.title })), ...gone].map(g => ({ ...g, rows: rows.filter(b => b.propertyId === g.id) })).filter(g => g.rows.length).map(g => (
      <div key={g.id} className="bh-group">
        <h3><i style={{ background: propertyColor(content.properties, g.id) }} />{g.code} <span>{g.title}</span><em>{count(g.rows.length, 'booking')}</em></h3>
        <Rows rows={g.rows} label={`${name} of ${g.code}`} onOpen={open} first={first} />
      </div>))
  }
  // the calendar keeps its own property: choosing one there stays on this page
  const setCal: Props['setView'] = f => setView(v => { const { y, m, prop } = f({ ...v, prop: v.calProp ?? '' }); return { ...v, y, m, calProp: prop } })
  return <>
    <div className="bh-cal"><BookingCalendar fold content={content} view={{ ...view, prop: view.calProp ?? '' }} setView={setCal} version={version} onChanged={reload} onOpen={onOpen} onNew={onNew} /></div>
    <div role="group" aria-label="Property type" className="bh-types">{tab('', '▦', `All properties (${props.length})`, '#f3efe7')}{kinds.map(k => tab(k.key, k.icon || '•', `${k.label} (${k.n})`, k.soft))}</div>
    <div role="group" aria-label="Properties" className="bh-tiles">{shown.map(x => {
      const rows = allFuture.filter(b => b.propertyId === x.id), n = allDone.filter(b => b.propertyId === x.id).length
      return <button key={x.id} type="button" className="bh-tile" onClick={() => { setView(v => ({ ...v, prop: x.id })); window.scrollTo({ top: 0 }) }} style={{ borderTopColor: propertyColor(content.properties, x.id) }}>
        <b>{x.code}</b><span className="bh-name">{x.title}</span><span className="bh-n">{!res ? '…' : rows.length ? count(rows.length, 'future booking') : 'No future bookings'}</span>
        {rows[0] && <span className="bh-next">Next: {fmtDay(rows[0].checkIn)}</span>}{n > 0 && <span className="bh-next">{n} completed</span>}
      </button>
    })}</div>
    {failed && !failed.ok ? <Notice {...failed} onRetry={reload} /> : <>
      <DateBar view={view} setView={setView}><div className="bh-pills" role="group" aria-label="List order">{([['Property wise', false], ['Date wise', true]] as const).map(([n, on]) => <button key={n} type="button" aria-pressed={!!view.byDate === on} onClick={() => setView(v => ({ ...v, byDate: on }))}>{n}</button>)}</div></DateBar>
      <Fold title="Future bookings" info={res ? count(future.length, 'booking') : ''} {...fold('future', true)}>
        {!res ? <Skeleton kind="lines" /> : future.length ? groups(future, 'Future bookings') : <EmptyState plain icon="📅" title={picked ? `No future bookings ${THESE(view)}.` : 'No future bookings yet.'} />}
      </Fold>
      <Fold title="Completed bookings" info={res ? count(done.length, 'booking') : ''} {...fold('done', picked)}>
        {!res ? <Skeleton kind="lines" /> : done.length ? groups(done, 'Completed bookings', 5) : <EmptyState plain icon="📅" title={picked ? `No completed bookings ${THESE(view)}.` : NONE_DONE} />}
      </Fold>
    </>}
  </>
}

/** One property: photo and numbers, its calendar, then its future, completed and cancelled bookings */
function OneProperty({ content, view, setView, onOpen, onNew, property: x, version, reload, open, fold }: Shared & { property: PropertyItem }) {
  const [res, setRes] = useState<ApiResult<Stay[]> | null>(null)
  useEffect(() => { let on = true; api<Stay[]>(`${API}/of/${encodeURIComponent(x.id)}`).then(r => { if (on) setRes(r) }); return () => { on = false } }, [x.id, version])
  const rows = res?.ok ? res.data : [], live = rows.filter(b => !isOff(b)), latest = (l: Stay[]) => [...l].reverse()
  const future = live.filter(b => !isDone(b)), done = latest(live.filter(isDone)), off = latest(rows.filter(isOff)), code = x.code ?? ''
  const picked = !!(view.from || view.to || view.source), hit = inDates(view), fut = future.filter(hit), don = done.filter(hit), offs = off.filter(hit)
  const owing = live.filter(b => b.kind === 'direct' && b.amount > b.received), num = (n: string | number) => (res?.ok ? n : '…')
  const kind = stayTypesOf(content.stayTypes).get(stayKind(x, content.stayTypes ?? null)), photo = x.coverImage || x.images?.[0]
  return <>
    <button type="button" className="ab" onClick={() => setView(v => ({ ...v, prop: '' }))}>← All properties</button>
    <header className="bh-hero" style={{ borderLeftColor: propertyColor(content.properties, x.id) }}>
      {photo && <span className="bh-photo" style={{ backgroundImage: `url("${photo}")` }} />}
      <div><h2>{code} <span>{x.title}</span></h2><p>{kind.icon} {kind.one}{(x.cardLocation || x.location) && `, ${x.cardLocation || x.location}`}</p></div>
      <button type="button" className="ab ab-primary" onClick={() => onNew({ propertyId: x.id, checkIn: '' })}>+ New booking</button>
    </header>
    <div className="bh-stats">
      <Tile label="Future bookings" value={num(future.length)} sub={future[0] ? `Next: ${fmtDay(future[0].checkIn)}, ${future[0].guestName}` : 'Nothing booked ahead'} />
      <Tile label="Completed bookings" value={num(done.length)} sub={done[0] ? `Last check-out: ${fmtDay(done[0].checkOut)}` : 'None yet'} />
      <Tile label="Balance to collect" value={num(rupees(owing.reduce((n, b) => n + b.amount - b.received, 0)))} sub={owing.length ? `from ${count(owing.length, 'offline booking')}` : 'Every offline booking is paid in full'} />
      <Tile label="Completed booking amount" value={num(rupees(done.reduce((n, b) => n + b.amount - b.commission, 0)))} sub="After platform commission" />
    </div>
    <BookingCalendar ids={[x.id]} content={content} view={view} setView={setView} version={version} onChanged={reload} onOpen={onOpen} onNew={onNew} />
    {res && !res.ok ? <Notice {...res} onRetry={reload} /> : <>
      <DateBar view={view} setView={setView} />
      <Fold title="Future bookings" info={res ? count(fut.length, 'booking') : ''} {...fold('future', true)}>
        {!res ? <Skeleton kind="lines" /> : fut.length ? <Months rows={fut} label={`Future bookings of ${code}`} onOpen={open} /> : <EmptyState plain icon="📅" title={picked ? `No future bookings ${THESE(view)}.` : 'No future bookings for this property yet.'} />}
      </Fold>
      <Fold title="Completed bookings" info={res ? count(done.length, 'booking') : ''} {...fold('done', picked)}>
        {!res ? <Skeleton kind="lines" /> : don.length ? <Months rows={don} label={`Completed bookings of ${code}`} onOpen={open} /> : <EmptyState plain icon="📅" title={picked ? `No completed bookings ${THESE(view)}.` : NONE_DONE} />}
      </Fold>
      {offs.length > 0 && <Fold title="Cancelled and no-show" info={count(offs.length, 'booking')} {...fold('off', false)}><Months rows={offs} label={`Cancelled and no-show of ${code}`} onOpen={open} /></Fold>}
    </>}
  </>
}

export const CSS = `
.bh-cal{margin-bottom:24px}
:where(.bh-tile,.bh-types button,.bh-fold>h2 button,.bh-list button,.enq-tabs button){font:inherit;color:inherit;cursor:pointer;text-align:left}
:is(.bh-tile,.bh-types button,.bh-fold>h2 button,.bh-list button,.enq-tabs button):focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
.bh-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-bottom:28px}
.bh-tile{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:14px 16px;border:1px solid #e4dccf;border-top-width:4px;border-radius:14px;background:#fff}
.bh-tile:hover{background:#fdfbf7}
.bh-tile[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.bh-tile>b{font-size:17px}
.bh-name{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:#6b5e4b}
.bh-n{margin-top:8px;font-size:14px;font-weight:600}.bh-next{font-size:13px;color:#6b5e4b}
.bh-tile[aria-pressed=true] :is(.bh-name,.bh-next){color:#cfdad2}
.bh-types{display:flex;gap:8px;overflow-x:auto;margin-bottom:16px;padding:3px 3px 6px;scrollbar-width:thin}
.bh-types button{display:flex;align-items:center;gap:8px;flex:none;min-height:44px;padding:5px 14px 5px 7px;border:1px solid #e4dccf;border-radius:12px;background:#fff;font-size:14px;font-weight:600;color:#3b3328}
.bh-types button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.bh-types span{display:grid;place-items:center;width:30px;height:30px;border-radius:9px}
.bh-main{display:flex;gap:28px;overflow-x:auto;scrollbar-width:none;margin-bottom:18px;border-bottom:1px solid #e4dccf;border-image:linear-gradient(#e4dccf,#e4dccf) 1 /* straight, also with round corners */}
.bh-main button{flex:none;min-height:46px;padding:0;border:0;position:relative;background:none;font:inherit;font-size:16px;font-weight:600;color:#6b5e4b;cursor:pointer}
.bh-main button[aria-pressed=true]{color:#1f3d2b}
/* a bar of its own: a border would bend with the button's round corners */
.bh-main button[aria-pressed=true]::after{content:'';position:absolute;left:0;right:0;bottom:0;height:3px;border-radius:3px 3px 0 0;background:#1f3d2b}
.bh-main button:focus-visible{outline:3px solid #c9a24a;outline-offset:-3px}
.bh-fold{margin-top:16px;border:1px solid #e4dccf;border-radius:16px;background:#faf7f1}
.bh-fold>h2{margin:0;font-size:19px;color:#1f3d2b}
.bh-fold>h2 button{display:flex;align-items:center;gap:10px;width:100%;min-height:60px;padding:0 18px;border:0;border-radius:16px;background:none;font-weight:700}
.bh-fold>h2 em{margin-left:auto;font-style:normal;font-weight:500;font-size:14px;color:#6b5e4b}
.bh-fold>h2 svg{flex:none;transition:transform .15s}.bh-fold>h2 button[aria-expanded=true] svg{transform:rotate(180deg)}
.bh-in{padding:0 18px 18px}.bh-in>.bh-group:first-child h3{margin-top:4px}.bh-in>.bh-group:last-child{margin-bottom:0}
.bh-hero{display:flex;align-items:center;flex-wrap:wrap;gap:16px;margin:14px 0;padding:16px;border:1px solid #ece4d6;border-left-width:6px;border-radius:16px;background:#fff}
.bh-photo{flex:none;width:128px;height:88px;border-radius:12px;background:#eee6d8 center/cover}
.bh-hero>div{flex:1 1 240px;min-width:0}.bh-hero h2{margin:0;font-size:22px;color:#1f3d2b;overflow-wrap:anywhere}.bh-hero h2 span{font-weight:500}.bh-hero p{margin:6px 0 0;font-size:14px;color:#6b5e4b}
.gm-bubble{margin:0;padding:14px;border-radius:12px;background:#e5f6df;font:400 14px/1.5 inherit;font-family:inherit;color:#262626;white-space:pre-wrap;overflow-wrap:anywhere}
.bh-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px;margin-bottom:16px}
.bh h3{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:20px 0 10px;font-size:16px;color:#2b2b2b}
.bh h3 i{width:12px;height:12px;border-radius:4px;flex:none}.bh h3 span{font-weight:500;color:#6b5e4b;overflow-wrap:anywhere}
/* the coloured dot of the property is enough: no gold bar as well */
.bh h3:has(>i){padding-left:0}.bh h3:has(>i)::before{content:none}
.bh h3 em{margin-left:auto;font-style:normal;font-weight:500;font-size:13.5px;color:#6b5e4b}
.bh-group{margin-bottom:24px}
.bh-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.bh-list button{display:flex;align-items:center;gap:8px 18px;width:100%;min-height:64px;padding:10px 18px 10px 12px;border:1px solid #ece4d6;border-radius:14px;background:#fff}
.bh-list button:hover{background:#fdfbf7;border-color:#d6cbb8}
.bh-src{flex:none;display:grid;place-items:center;width:96px;min-height:38px;padding:4px 8px;box-sizing:border-box;border-radius:9px;background:#e4efe7;color:#1f3d2b;font-size:13.5px;font-weight:700;text-align:center;overflow-wrap:anywhere}
.bh-src.logo{background:#fff;border:1px solid #ece4d6}.bh-src img{display:block;max-width:76px;max-height:26px;object-fit:contain}.bh-src.own{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:2px 5px}.bh-src.own img{width:20px;height:20px}
.bh-who{flex:1 1 0;min-width:0}.bh-when{flex:0 0 220px}.bh-money{flex:0 0 130px;text-align:right}
.bh-list button>span>b{display:block;font-size:15px;overflow-wrap:anywhere}.bh-who>span,.bh-when>span{font-size:13px;color:#6b5e4b}
.bh-who strong{margin-right:8px;color:#2b2b2b}.bh-who i{display:inline-block;width:10px;height:10px;margin-right:5px;border-radius:3px}
.bh-dates{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;margin-top:20px}
.bh .bh-dates>div.bh-pills{margin:0}.bh-pills{display:flex;flex-wrap:wrap;gap:6px}
.bh-pills button{min-height:40px;padding:0 14px;border:1px solid #e4dccf;border-radius:10px;background:#fff;font:600 14px/1.2 inherit;font-family:inherit;color:#3b3328;cursor:pointer}
.bh-pills button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.bh-pills button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
.bh-range{display:flex;flex-wrap:wrap;gap:12px}.bh-range label{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#3b3328}
.bh-range input{min-width:0;height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #e4dccf;border-radius:10px;background:#fff;font:inherit;font-weight:400}
.bh-dates p{flex-basis:100%;margin:0;font-size:14px;color:#a12622}
@media (max-width:640px){.bh-range{width:100%;gap:8px}.bh-range label{flex:1 1 0;min-width:0;flex-direction:column;align-items:stretch;gap:4px}.bh-range input{width:100%;height:44px;font-size:16px}.bh-pills button{min-height:44px;padding:0 12px}.bh-in{padding:0 10px 12px}.bh-stats{grid-template-columns:1fr 1fr;gap:8px}.bh-hero>.ab{flex:1 1 100%}.bh-photo{width:84px;height:64px}.bh-hero>div{flex-basis:160px}.bh-hero h2{font-size:18px}.bh-tiles{grid-template-columns:1fr 1fr;gap:8px}.bh-tile{padding:12px}.bh-list button{flex-wrap:wrap;padding:12px}.bh-src{width:76px;font-size:12.5px}.bh-src img{max-width:60px}.bh-who{flex:1 1 40%}.bh-when{flex:1 1 55%}.bh-money{flex:0 0 auto}}
`
