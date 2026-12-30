'use client'
// Bookings tab, Overview and the property list: one month with every booking (offline and from other sites) of all properties or one of them.
// One colour per booking site (Airbnb, Booking.com, offline…); the list under the calendar has the logo and the property of each booking.
import type { StayForm } from './GuestDetails'
import type { MessageDraft } from './GuestMessages'
import { useCallback, useEffect, useId, useState } from 'react'
import type { PropertyItem, SiteContent } from '@/lib/types'
import { bookingLogo } from './SourceIcon'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { api, fmtDay, type ApiResult } from './BackendPanels'
import { nightsOf } from './BookingsPanel'
import PlatformDialog, { rupees, type PlatformBooking } from './PlatformDialog'

export type Stay = {
  kind: 'direct' | 'platform'; id: string; ref: string; source: string; propertyId: string; propertyCode: string; propertyTitle: string; room: string; guestName: string; checkIn: string; checkOut: string
  amount: number; commission: number; noShowKept?: number | null; createdBy: string; status: 'confirmed' | 'cancelled'; checkOutTime?: string | null; received: number; details?: { phone: string; email?: string; guests: number; notes: string; rooms?: number; paymentStatus?: string; bookedAt?: string | null; synced?: string } | null
}
export type CalendarView = { infoType?: string /* kind of property chosen in Details → Property details, '' = all */; calProp?: string /* property chosen in the calendar on the first page of Bookings; prop opens the property's own page */; y: number; m: number; prop: string /* '' = all */; type?: string /* kind of property chosen in the Bookings tab */; folds?: Record<string, boolean> /* sections opened or closed there */; from?: string; to?: string /* dates chosen there, '' = any */; byDate?: boolean; infoPart?: 'property' /* Details → Property details, else Messages */; msgOpen?: string; msgDrafts?: Record<string, MessageDraft>; stayOpen?: string; stayDrafts?: Record<string, Partial<StayForm>> /* open there, typed but not saved */; booked?: 'in' | 'next' | 'later' | 'month' | 'today' | 'due' | 'info' /* Bookings tab: the part "By booking date" is open */; bookedMonth?: string /* 2026-12, shown there */; source?: 'direct' | 'platform' /* only offline or only online bookings in the lists */ }
export const thisMonth = (): CalendarView => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth(), prop: '' } }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// checked for colour blindness in this order on the dark card; text on them is dark (contrast 5:1 or more)
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], REST = '#a9b5ab'
const key = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
/** a property keeps its colour in every view */
export const propertyColor = (all: PropertyItem[], id: string) => COLORS[[...all].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '')).findIndex(p => p.id === id)] ?? REST
/** bar colour and the text colour that is readable on it, by where the booking came from */
const SITES: [string, string, string][] = [['airbnb', '#f0787c', '#10160f'], ['makemytrip', '#b8322a', '#fff'], ['mmt', '#b8322a', '#fff'], ['booking', '#2f6bd0', '#fff'], ['agoda', '#7955dc', '#fff'], ['goibibo', '#ee8d3f', '#10160f'], ['mytravaly', '#3fb0a0', '#10160f'], ['oyo', '#e58cc0', '#10160f'], ['website', '#5dbb74', '#10160f']]
const siteLook = (b: Pick<Stay, 'kind' | 'source'>) => { const n = b.source.toLowerCase().replace(/[^a-z]/g, ''), hit = SITES.find(([k]) => n.includes(k)); return b.kind === 'direct' ? { color: '#f3efe4', ink: '#10160f' } : hit ? { color: hit[1], ink: hit[2] } : { color: REST, ink: '#10160f' } }
const LIST_FIRST = 6
type BlockedBy = { room: string; day: string; by: string }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const range = (b: Stay) => { const [a, z] = [b.checkIn, b.checkOut].map(k => new Date(k + 'T00:00:00')), mon = (d: Date) => d.toLocaleDateString('en-IN', { month: 'short' }); return `${a.getDate()}${a.getMonth() === z.getMonth() ? '' : ` ${mon(a)}`} to ${z.getDate()} ${mon(z)}` }

const nextDay = (k: string, n: number) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export type Bar = { key: string; nights: string[]; color: string; ink?: string /* text on it, dark if not given */; name: string; logo?: string /* icon of where it came from */; tag?: string; label?: string; onClick?: () => void /* without it: with a label it is only shown, else a click goes to the day below */ }
export type DayLook = { label: string; title?: string; cls?: string; note?: string; clash?: boolean; disabled?: boolean; onClick?: () => void /* without it the day is only shown */ }

/** One month in weeks. In each week the bars get rows, so that they never cover each other */
export function MonthWeeks({ y, m, bars, day, busy = false }: { y: number; m: number; bars: Bar[]; day: (d: string) => DayLook; busy?: boolean }) {
  const today = new Date().toLocaleDateString('en-CA'), sets = bars.map(b => ({ b, has: new Set(b.nights) }))
  const cells: (string | null)[] = [...Array(new Date(y, m, 1).getDay()).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => key(y, m, i + 1))]
  while (cells.length % 7) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => {
    const week = cells.slice(w * 7, w * 7 + 7), ends: number[] = [], parts: { b: Bar; a: number; z: number; from: boolean; on: boolean }[] = []
    for (const { b, has } of sets) week.forEach((d, i) => {
      if (!d || !has.has(d)) return
      const before = i > 0 && week[i - 1], open = parts[parts.length - 1]
      if (before && has.has(before) && open?.b === b) { open.z = i; open.on = has.has(nextDay(d, 1)) } else parts.push({ b, a: i, z: i, from: has.has(nextDay(d, -1)), on: has.has(nextDay(d, 1)) })
    })
    const placed = parts.sort((p, q) => p.a - q.a).map(p => { let row = ends.findIndex(e => e < p.a); if (row < 0) row = ends.length; ends[row] = p.z; return { ...p, row } })
    return { week, placed, rows: ends.length }
  })
  return (
    <>
      <div className="bkc-wd" aria-hidden="true">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="bkc-weeks" aria-busy={busy}>
        {weeks.map(({ week, placed, rows }, w) => (
          <div key={w} className="bkc-wk" style={{ gridTemplateRows: `26px repeat(${rows}, var(--bar)) minmax(${rows ? 6 : 34}px, 1fr)` }}>
            {week.map((d, i) => {
              if (!d) return null
              const l = day(d)
              const say = l.label + (d === today ? ' (today)' : ''), look = { className: ['bkc-day', d === today && 'now', l.clash && 'clash', l.cls, !l.onClick && 'see'].filter(Boolean).join(' '), style: { gridColumn: i + 1, gridRow: `1 / span ${rows + 2}` } }
              const inside = <><span>{Number(d.slice(8))}</span>{l.clash && <b aria-hidden="true">!</b>}{l.note && <em>{l.note}</em>}</>
              return l.onClick ? <button key={d} type="button" disabled={l.disabled} title={l.title} aria-label={say} onClick={l.onClick} {...look}>{inside}</button> : <div key={d} role="img" aria-label={say} {...look}>{inside}</div>
            })}
            {placed.map(({ b, a, z, row, from, on }) => {
              const p = { className: `bkc-bar${from ? ' from' : ''}${on ? ' on' : ''}${b.onClick ? '' : b.label ? ' see' : ' flat'}`, style: { gridColumn: `${a + 1} / ${z + 2}`, gridRow: row + 2, '--c': b.color, '--ink': b.ink } as React.CSSProperties }
              // eslint-disable-next-line @next/next/no-img-element
              const text = <>{b.logo && <img src={b.logo} alt="" />}<b>{b.name}</b>{b.tag && <span>{b.tag}</span>}</>
              return b.onClick ? <button key={b.key + a} type="button" {...p} onClick={b.onClick} title={b.label} aria-label={b.label}>{text}</button> : b.label ? <div key={b.key + a} role="img" {...p} title={b.label} aria-label={b.label}>{text}</div> : <div key={b.key + a} {...p} aria-hidden="true">{text}</div>
            })}
          </div>
        ))}
      </div>
    </>
  )
}
/** Opens and closes a calendar */
export const FoldButton = ({ open, controls, onClick, children }: { open: boolean; controls: string; onClick: () => void; children: React.ReactNode }) =>
  <button type="button" className="bkc-fold" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onClick}>{children}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
/** Month name with ‹ Today › (min: no months before this one) */
export function MonthHead({ y, m, go, min = false }: { y: number; m: number; go: (y: number, m: number) => void; min?: boolean }) {
  const now = thisMonth(), step = (n: number) => { const d = new Date(y, m + n, 1); go(d.getFullYear(), d.getMonth()) }
  return <><h2 aria-live="polite">{MONTHS[m]} {y}</h2>
    <div className="bkc-nav"><button type="button" aria-label="Month before" disabled={min && y === now.y && m === now.m} onClick={() => step(-1)}>‹</button><button type="button" onClick={() => go(now.y, now.m)}>Today</button><button type="button" aria-label="Month after" onClick={() => step(1)}>›</button></div></>
}

/** a booking from another site, ready for its form */
export const asPlatform = (b: Pick<Stay, 'details' | 'status' | 'id' | 'propertyId' | 'room' | 'source' | 'ref' | 'guestName' | 'checkIn' | 'checkOut' | 'amount' | 'commission' | 'noShowKept'>): Partial<PlatformBooking> => ({ ...(b.details ?? {}), status: b.status, id: b.id, propertyId: b.propertyId, room: b.room, platform: b.source, reference: b.ref, guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut, amount: b.amount, commission: b.commission, noShowKept: b.noShowKept })

export default function BookingCalendar({ content, view, setView, onOpen, onNew, ids = null, version = 0, onChanged, fold = false, viewOnly = false }: {
  viewOnly?: boolean // Overview: only for looking, a click on a booking or a date does nothing
  fold?: boolean // like a dropdown: closed until a property is clicked
  ids?: string[] | null // only these properties; null = all
  version?: number // a new number loads again
  onChanged?: () => void // a platform booking was saved here
  content: SiteContent; view: CalendarView; setView: (f: (v: CalendarView) => CalendarView) => void
  onOpen?: (id: string) => void; onNew?: (start: { propertyId: string; checkIn: string }) => void // not needed with viewOnly
}) {
  const props: PropertyItem[] = content.properties.filter(p => !ids || ids.includes(p.id)).sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''))
  const { y, m } = view, single = props.length === 1
  // kinds of property (Farmhouses, Hotels…): a button each when there are at least two
  const [kindKey, setKind] = useState(''), kindOf = (p: PropertyItem) => stayKind(p, content.stayTypes ?? null)
  const kinds = stayTypesOf(content.stayTypes).list.map(k => ({ ...k, n: props.filter(p => kindOf(p) === k.key).length })).filter(k => k.n), kind = kinds.length > 1 ? kinds.find(k => k.key === kindKey) : undefined
  const ofKind = kind ? props.filter(p => kindOf(p) === kind.key) : props
  const [open, setOpen] = useState(!fold || single), uid = useId()
  const prop = !open ? '' : single ? props[0].id : ofKind.some(p => p.id === view.prop) ? view.prop : ''
  const month = key(y, m, 1).slice(0, 7)
  const [res, setRes] = useState<{ month: string; r: ApiResult<Stay[]> } | null>(null)
  const [form, setForm] = useState<Partial<PlatformBooking> | null>(null)
  const load = useCallback(() => api<Stay[]>(`/api/v1/admin/platform-bookings/calendar?month=${month}`).then(r => ({ month, r })), [month])
  useEffect(() => { let on = true; load().then(x => { if (on) setRes(x) }); return () => { on = false } }, [load, version])

  const ready = res?.month === month && res.r.ok ? res.r.data : null
  const all = ready ?? [], list = all.filter(b => (prop ? b.propertyId === prop : kind ? ofKind.some(p => p.id === b.propertyId) : !ids || ids.includes(b.propertyId))), stays = list.filter(b => b.noShowKept == null)
  const chosen = props.find(p => p.id === prop)
  const named = !!kind || !!ids // one type is chosen (here or in the Overview): ID and name. All properties: only the ID, to keep it short

  // two stays on one night of a whole-place property (a hotel has several rooms)
  const perNight = new Map<string, Stay[]>()
  for (const b of stays) if (!b.propertyCode.startsWith('HL')) for (const d of nightsOf(b.checkIn, b.checkOut)) { const k = `${b.propertyId}|${d}`; perNight.set(k, [...(perNight.get(k) ?? []), b]) }
  const clashes = Array.from(perNight).filter(([k, v]) => v.length > 1 && k.split('|')[1].startsWith(month)).map(([k, v]) => ({ day: k.split('|')[1], v })).sort((a, b) => a.day.localeCompare(b.day))
  const clashDays = new Set(clashes.map(c => c.day))

  // dropdown: a click on a property opens its calendar, a second click closes it
  const pick = (id: string, k = kind?.key ?? '') => { if (fold && open && prop === id && k === (kind?.key ?? '')) return setOpen(false); setKind(k); setView(v => ({ ...v, prop: id })); setOpen(true) }
  const bars: Bar[] = stays.map(b => ({
    key: b.id, nights: nightsOf(b.checkIn, b.checkOut), ...siteLook(b), logo: bookingLogo(b), name: b.guestName, tag: chosen ? '' : b.propertyCode, onClick: viewOnly ? undefined : () => openStay(b),
    label: `${b.guestName}, ${b.propertyCode}, ${range(b)}, ${b.kind === 'direct' ? 'Offline' : b.source}`,
  }))
  // dates blocked by hand: a grey bar with the name of who blocked them, like in the property's Availability. A booking on the same night wins
  const blocked = new Set(chosen?.bookedDates ?? []), blockedKey = Array.from(blocked).join(), chosenId = chosen?.id ?? ''
  const [who, setWho] = useState<{ id: string; list: BlockedBy[] }>({ id: '', list: [] })
  useEffect(() => {
    if (!chosenId || !blockedKey) return
    let on = true
    api<BlockedBy[]>(`/api/v1/admin/platform-bookings/blocked-by/${encodeURIComponent(chosenId)}`).then(r => { if (on) setWho({ id: chosenId, list: r.ok ? r.data : [] }) })
    return () => { on = false }
  }, [chosenId, blockedKey, version])
  const booked = new Set(bars.flatMap(b => b.nights)), names = new Map<string, string>(), byHand = new Map<string, string[]>()
  if (who.id === chosenId) for (const w of who.list) if (!w.room && w.by) names.set(w.day, `Blocked by ${w.by}`)
  const blockName = (d: string) => names.get(d) ?? 'Blocked by hand'
  for (const d of Array.from(blocked)) if (!booked.has(d)) byHand.set(blockName(d), [...(byHand.get(blockName(d)) ?? []), d])
  byHand.forEach((nights, name) => bars.push({ key: name, nights, color: '#9aa5a0', name })) // no onClick: a click goes to the day below
  const [allRows, setAllRows] = useState(''), listKey = `${month} ${prop} ${kind?.key ?? ''}`, rows = allRows === listKey ? list : list.slice(0, LIST_FIRST)
  const sources = new Set(list.map(b => (b.kind === 'direct' ? 'Offline' : b.source)))
  const openStay = (b: Stay) => (b.kind === 'direct' ? onOpen?.(b.id) : setForm(asPlatform(b)))

  return (
    <>
    <section aria-label="Booking calendar" className="bkc">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="bkc-head">
        {fold && <FoldButton open={open} controls={uid} onClick={() => setOpen(o => !o)}>{single ? `Booking calendar, ${props[0].code}` : 'Booking calendar'}</FoldButton>}
        {!open && ready && <span className="bkc-count">{plural(list.length, 'booking')} in {MONTHS[m]}</span>}
        {open && <>
        <MonthHead y={y} m={m} go={(y, m) => setView(v => ({ ...v, y, m }))} />
        {ready && <span className="bkc-count">{plural(list.length, 'booking')}{sources.size > 1 ? ` · ${sources.size} sources` : ''}</span>}
        </>}
        {!viewOnly && <button type="button" className="bkc-add" onClick={() => setForm({ propertyId: prop })}>+ Platform booking</button>}
      </div>
      {props.length > 1 && <>
        <div role="group" aria-label="Show kind of property" className="bkc-props">
          <button type="button" aria-pressed={open && !prop && !kind} onClick={() => pick('', '')}>All properties</button>
          {kinds.length > 1 && kinds.map(k => <button key={k.key} type="button" aria-pressed={open && !prop && kind?.key === k.key} onClick={() => pick('', k.key)}><span aria-hidden="true">{k.icon}</span>All {k.label}<em>{k.n}</em></button>)}
        </div>
        <div role="group" aria-label="Show property" className="bkc-props codes">{ofKind.map(p => <button key={p.id} type="button" aria-pressed={prop === p.id} title={p.title} onClick={() => pick(p.id)}>{p.code}{named && <span>{p.title}</span>}</button>)}</div>
      </>}
      {chosen && (single || !named) && <p className="bkc-sub">{chosen.title}</p>}
      {clashes.length > 0 && <div role="alert" className="bkc-alert">{clashes.slice(0, 4).map(c => <p key={c.day + c.v[0].propertyId}><b>! Double booking</b> {c.v[0].propertyCode}, night of {fmtDay(c.day)}: {c.v.map(b => b.guestName).join(' and ')}</p>)}{clashes.length > 4 && <p>and {clashes.length - 4} more nights</p>}</div>}
      {res?.month === month && !res.r.ok && <p role="alert" className="bkc-alert">{res.r.error} <button type="button" onClick={() => load().then(setRes)}>Try again</button></p>}

      {!open && <p className="bkc-tip">Click a property to see its calendar.</p>}
      {open && <div id={uid}>
      <MonthWeeks y={y} m={m} bars={bars} busy={!ready} day={d => ({
        label: `${viewOnly ? '' : 'Add booking on '}${fmtDay(d)}${clashDays.has(d) ? ', double booking' : ''}${blocked.has(d) ? `, ${blockName(d)}` : ''}`,
        clash: clashDays.has(d), cls: blocked.has(d) ? 'off' : '', note: blocked.has(d) && booked.has(d) ? 'Blocked' : '', onClick: viewOnly ? undefined : () => onNew?.({ propertyId: prop, checkIn: d }),
      })} />
      <p className="bkc-tip">{viewOnly ? 'Only for viewing. To add or change a booking, open the Bookings section.' : <>Click a booked date to see the booking details or add an offline booking.<br />Click an empty date to add an offline booking.</>}{!chosen && <><br />Choose one property to see its blocked dates.</>}</p>
      </div>}

      {!open ? null : !ready ? (!res || res.month !== month) && <p className="bkc-tip">Loading bookings…</p>
        : !list.length ? <p className="bkc-none">No bookings in {MONTHS[m]} {y}{chosen ? ` for ${chosen.code}` : kind ? ` for ${kind.label}` : ''}.</p>
        : <>
          <ul className="bkc-list" aria-label={`Bookings in ${MONTHS[m]} ${y}`}>{rows.map(b => {
            const logo = bookingLogo(b)
            const row = <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <span className={b.kind === 'direct' ? 'bkc-src logo own' : logo ? 'bkc-src logo' : 'bkc-src'} style={logo ? undefined : { color: siteLook(b).color }}>{logo && <img src={logo} alt={b.kind === 'direct' ? '' : b.source} />}{b.kind === 'direct' ? 'Offline' : !logo && b.source}</span>
              <span className="bkc-who"><b>{b.guestName}</b><span>{b.propertyCode}{!chosen && `, ${b.propertyTitle}`}{b.noShowKept != null && ' · No-show'}</span></span>
              <span className="bkc-when">{b.checkIn === b.checkOut ? fmtDay(b.checkIn) : range(b)}</span>
            </>
            return <li key={b.id}>{viewOnly ? <div className="bkc-row">{row}</div> : <button type="button" className="bkc-row" onClick={() => openStay(b)}>{row}</button>}</li>
          })}</ul>
          {rows.length < list.length && <button type="button" className="bkc-more" onClick={() => setAllRows(listKey)}>Show all {list.length} bookings</button>}
        </>}
    </section>
      {form && <PlatformDialog start={form} properties={content.properties} onClose={() => setForm(null)} onSaved={b => { setForm(null); onChanged?.(); const [yy, mm] = b.checkIn.split('-').map(Number); if (yy === y && mm - 1 === m) load().then(setRes); else setView(v => ({ ...v, y: yy, m: mm - 1 })) }} />}
    </>
  )
}

export const CSS = `
.bkc{--bar:32px;--line:rgba(255,255,255,.1);--soft:#b9c7bc;background:radial-gradient(120% 90% at 0 0,#24332a,transparent 60%),linear-gradient(165deg,#18221c,#0b110d);border:1px solid rgba(255,255,255,.09);color:#f3f1ea;border-radius:24px;padding:24px;margin-bottom:28px;min-width:0}
.bkc button{font:inherit;color:inherit;cursor:pointer}
.bkc :is(button):focus-visible{outline:3px solid #e8c77a;outline-offset:2px}
.bkc-head{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px}
.bkc h2{margin:0;padding:0;border:none;font-family:'Playfair Display',Georgia,serif!important;font-weight:700!important;font-size:30px;line-height:1.2;color:#fff;min-width:256px}.bkc h2::before,.bkc h2::after{content:none}
.bkc .bkc-fold{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:0;border:none;background:none;color:#fff;font-size:18px;font-weight:700;text-align:left}
.bkc-fold svg{flex:none;transition:transform .15s}.bkc-fold[aria-expanded=true] svg{transform:rotate(180deg)}
.bkc-head>.bkc-fold[aria-expanded=true]{flex:1 1 100%;padding-bottom:12px;border-bottom:1px solid var(--line)!important}
.bkc-nav{display:flex;gap:6px}
.bkc-nav button,.bkc-props button{min-height:40px;min-width:40px;padding:0 13px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.06);font-size:14px;font-weight:600}
.bkc-nav button:hover,.bkc-props button:hover{background:rgba(255,255,255,.13)}
.bkc-count{padding:6px 14px;border:1px solid rgba(240,120,124,.5);border-radius:999px;background:rgba(240,120,124,.14);font-size:13.5px;font-weight:700;color:#ff9c9e}
.bkc-add{margin-left:auto;min-height:40px;padding:0 16px;border-radius:10px;border:none;background:#e8c77a;color:#1f3d2b!important;font-size:14px!important;font-weight:700!important}
.bkc-add:hover{background:#f0d592}
.bkc-props{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}
.bkc-props button{display:inline-flex;align-items:center;gap:7px}.bkc-props em{font-style:normal;font-weight:500;opacity:.7}.bkc-props.codes{margin-top:10px}.bkc-props.codes button{padding:0 11px;font-size:13px;background:none;max-width:100%}.bkc-props.codes span{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bkc-props button[aria-pressed=true]{background:#f3f1ea;color:#1f3d2b;border-color:#f3f1ea}
.bkc-sub{margin:12px 0 0;font-size:14px;color:var(--soft)}
.bkc-alert{margin:16px 0 0;padding:12px 16px;border-radius:12px;background:rgba(235,98,99,.16);border:1px solid #eb6263;font-size:14px}
.bkc-alert p{margin:2px 0}.bkc-alert b{color:#ffb4b0}.bkc-alert button{background:none;border:none;text-decoration:underline}
.bkc-wd{display:grid;grid-template-columns:repeat(7,1fr);margin:20px 0 8px;text-align:center;font-size:13px;font-weight:600;color:var(--soft)}
.bkc-weeks{display:grid;gap:6px;transition:opacity .15s}.bkc-weeks[aria-busy=true]{opacity:.55}
.bkc-wk{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));column-gap:6px;row-gap:4px;min-height:92px}
.bkc-day{position:relative;display:block;border:1px solid var(--line);border-radius:12px;background:linear-gradient(160deg,rgba(255,255,255,.075),rgba(255,255,255,.03));padding:0;min-width:0}
.bkc-nav button:disabled{opacity:.4;cursor:default}.bkc-day:disabled{cursor:default;background:none}.bkc-day:disabled>span{opacity:.5}
.bkc .bkc-bar.flat{pointer-events:none}
.bkc-day:hover:not(:disabled,.see){background:rgba(255,255,255,.12)}
.bkc-day>span{position:absolute;top:6px;left:9px;font-size:13px;font-weight:600;color:#d5ddd6}
.bkc-day.now{border-color:#e8c77a}.bkc-day.now>span{color:#e8c77a}
.bkc-day.clash{border:2px solid #ff8d88;box-shadow:0 0 16px rgba(255,141,136,.35)}
.bkc-day>b{position:absolute;top:-7px;right:-5px;z-index:2;width:20px;height:20px;border-radius:50%;background:#ff8d88;color:#3a0f0d;font-size:13px;line-height:20px}
.bkc-day.off{background:repeating-linear-gradient(135deg,rgba(255,255,255,.1) 0 5px,transparent 5px 11px)}
.bkc-day>em{position:absolute;right:8px;bottom:6px;font-style:normal;font-size:12px;color:var(--soft)}
.bkc-bar{z-index:1;display:flex;align-items:center;gap:7px;min-width:0;margin:0 4px;padding:0 10px;border:none;border-radius:9px;background:linear-gradient(90deg,var(--c),color-mix(in srgb,var(--c) 84%,#0b110d));box-shadow:0 4px 12px rgba(0,0,0,.35);color:var(--ink,#10160f)!important;font-size:13px!important;overflow:hidden;white-space:nowrap;text-align:left}
.bkc .bkc-bar{height:var(--bar);min-height:0!important}
.bkc .bkc-bar.from{border-top-left-radius:0!important;border-bottom-left-radius:0!important;margin-left:0}
.bkc .bkc-bar.on{border-top-right-radius:0!important;border-bottom-right-radius:0!important;margin-right:0}
.bkc-bar.see{cursor:default}.bkc-bar:hover:not(.see){filter:brightness(1.1)}
.bkc-bar b{flex:0 1 auto;overflow:hidden;text-overflow:ellipsis}.bkc-bar span{flex:none;font-weight:600;font-size:12px}
.bkc-tip,.bkc-none{margin:14px 0 0;font-size:13px;color:var(--soft)}.bkc-none{font-size:15px;color:#f3f1ea}
.bkc-list{list-style:none;margin:22px 0 0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.bkc-list .bkc-row{display:flex;align-items:center;gap:16px;width:100%;min-height:62px;padding:9px 20px 9px 12px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(100deg,rgba(255,255,255,.085),rgba(255,255,255,.035));text-align:left}
.bkc-list button.bkc-row:hover{background:rgba(255,255,255,.13)}
.bkc-src{flex:none;display:grid;place-items:center;width:92px;min-height:40px;padding:4px 8px;box-sizing:border-box;border:1px solid currentColor;border-radius:11px;font-size:13px;font-weight:700;text-align:center;overflow-wrap:anywhere}
.bkc-src.logo{border-color:#fff;background:#fff;color:#10160f}.bkc-bar img{flex:none;width:18px;height:18px;object-fit:contain;border-radius:4px;background:#fff}.bkc-src img{display:block;max-width:74px;max-height:26px;object-fit:contain}.bkc-src.own{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:2px 5px}.bkc-src.own img{width:20px;height:20px}
.bkc-who{flex:1 1 0;min-width:0}.bkc-who b{display:block;font-size:17px;color:#fff;overflow-wrap:anywhere}.bkc-who span{display:block;font-size:13px;color:var(--soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bkc-when{flex:none;font-size:15px;font-weight:600;color:var(--soft)}
.bkc .bkc-more{min-height:44px;margin-top:10px;padding:0 16px;border:1px solid var(--line);border-radius:10px;background:none;font-size:14px;font-weight:600}
@media (max-width:640px){
.bkc-list .bkc-row{gap:10px;padding:8px 12px 8px 8px}.bkc-src{width:72px;font-size:12px}.bkc-src img{max-width:56px}.bkc-who b{font-size:15px}.bkc-when{font-size:13px}
.bkc{--bar:28px;padding:16px 12px;border-radius:16px}.bkc h2{font-size:25px;min-width:0;flex:1 1 100%}.bkc-add{margin-left:0;flex:1 1 100%}
.bkc-wk{column-gap:3px;min-height:64px}.bkc-weeks{gap:4px}.bkc-day{border-radius:7px}.bkc-day>span{top:4px;left:5px;font-size:12px}.bkc-day>em{display:none}
.bkc-bar{margin:0 1px;padding:0 5px;font-size:12px!important;border-radius:6px}.bkc-bar span{display:none}.bkc-bar{gap:4px}.bkc-bar img{width:14px;height:14px}.bkc-bar b{text-overflow:clip}}
`
