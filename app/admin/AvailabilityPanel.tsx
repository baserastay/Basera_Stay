'use client'
// Property editor → Availability: the calendar, who took each date, and bookings from other sites.
import { useEffect, useId, useRef, useState } from 'react'
import { EmptyState } from '../components/Placeholder'
import type { PropertyItem } from '@/lib/types'
import { isHotelStay } from '@/lib/urls'
import SourceIcon from './SourceIcon'
import { ask, tell } from './askDialog'
import { api, fmt, fmtDay } from './BackendPanels'
import { CSS as BKC_CSS, FoldButton, MonthHead, MonthWeeks, thisMonth, type Bar } from './BookingCalendar'
import { loadBookingDates, nightsOf, setOpenDates, type BookingDates } from './BookingsPanel'
import type { BookingStart } from './OverviewBookings'
import { canBeNoShow, markNoShow } from './noShow'
import PlatformDialog, { removePlatformBooking, rupees, type PlatformBooking } from './PlatformDialog'

type Who = { room: string; day: string; by: string; at: string }
const LOOK = {
  direct: { bg: '#f3efe4', name: 'Offline booking' },
  platform: { bg: '#338ced', name: 'Other platform' },
  hand: { bg: '#9aa5a0', name: 'Blocked by hand' },
}
const addDay = (k: string, n = 1) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const nightsText = (n: number) => `${n} night${n === 1 ? '' : 's'}`

export default function AvailabilityPanel({ p, calName, room, dates, setDates, bookings, onBookings, properties, savedVersion, onNew }: {
  onNew: (start: BookingStart) => void // opens the offline booking form in the Bookings tab
  p: PropertyItem; calName: string; room: string // '' = whole property
  dates: string[]; setDates: (v: string[]) => void // blocked by hand: kept with Save changes
  bookings: BookingDates[]; onBookings: (v: BookingDates[]) => void; properties: PropertyItem[]; savedVersion?: string
}) {
  const today = new Date().toLocaleDateString('en-CA')
  // a booking takes the whole place, except in a hotel (other rooms may be free): there it is only listed
  const hotel = isHotelStay(p), stays = hotel ? [] : bookings
  const closedNights = (b: BookingDates) => nightsOf(b.checkIn, b.checkOut).filter(d => !b.openDates.includes(d))
  const sendOpen = async (days: string[], open: boolean) => {
    const r = await setOpenDates(p.id, days, open)
    if (r.ok) onBookings(r.data); else tell('The booked dates were not changed', r.error)
  }
  // who blocked each date by hand; read again after every save
  const [who, setWho] = useState<Who[] | null>(null)
  useEffect(() => {
    let on = true
    api<Who[]>(`/api/v1/admin/platform-bookings/blocked-by/${encodeURIComponent(p.id)}`).then(r => { if (on) setWho(r.ok ? r.data : null) })
    return () => { on = false }
  }, [p.id, savedVersion])
  const whoOf = (d: string) => who?.find(w => w.room === room && w.day === d)

  // the popup is answered later: use the dates as they are then
  const latest = useRef({ dates, setDates }); latest.current = { dates, setDates }
  /** make available: nights of a booking only after a warning */
  const freeDays = async (days: string[]): Promise<boolean> => {
    const hit = stays.filter(b => closedNights(b).some(d => days.includes(d)))
    const nights = Array.from(new Set(hit.flatMap(closedNights))).filter(d => days.includes(d)).sort()
    if (hit.length) {
      const one = nights.length === 1, many = nights.length > 4
      const yes = await ask({
        title: one ? 'This date is already booked' : 'These dates are already booked',
        rows: [
          [one ? 'Date' : 'Dates', many ? `${fmtDay(nights[0])} to ${fmtDay(nights[nights.length - 1])} (${nights.length} booked nights)` : nights.map(d => fmtDay(d)).join(', ')],
          ...hit.flatMap((b): [string, string][] => [['Booked by', `${b.guestName} (${b.ref})`], ['Stay', `${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}`]]),
        ],
        text: <><p style={{ margin: '0 0 10px' }}>If you open {one ? 'it' : 'them'}, guests will see {one ? 'this date' : 'these dates'} as available. This can cause a double booking.</p><p style={{ margin: 0 }}>The booking is not cancelled. The website changes at once.</p></>,
        yes: one ? 'Open this date' : 'Open these dates', no: 'Keep booked',
      })
      if (!yes) return false
    }
    const now = latest.current
    if (days.some(d => now.dates.includes(d))) now.setDates(now.dates.filter(d => !days.includes(d)))
    if (nights.length) sendOpen(nights, true)
    return true
  }
  /** block: a night opened earlier goes back to its booking, other days are blocked by hand */
  const blockDays = (days: string[]) => {
    const again = days.filter(d => stays.some(b => b.openDates.includes(d))), hand = days.filter(d => !stays.some(b => nightsOf(b.checkIn, b.checkOut).includes(d)))
    if (hand.length) setDates(Array.from(new Set([...dates, ...hand])).sort())
    if (again.length) sendOpen(again, false)
  }

  // calendar: one colour per kind, a booking wins over a block by hand
  const [at, setAt] = useState(thisMonth), [open, setOpen] = useState(true)
  const marks: Record<string, string> = {} // taken day → who has it
  for (const d of dates) { const w = whoOf(d); marks[d] = w?.by ? `Blocked by ${w.by}` : who && !w ? 'Blocked, not saved yet' : 'Blocked by hand' }
  const bars: Bar[] = stays.map(b => ({ key: b.id, nights: closedNights(b), color: LOOK[b.kind].bg, name: b.guestName, tag: b.ref }))
  const booked = new Set(bars.flatMap(b => b.nights))
  const byHand = new Map<string, string[]>()
  for (const d of dates) if (!booked.has(d)) byHand.set(marks[d], [...(byHand.get(marks[d]) ?? []), d])
  byHand.forEach((nights, name) => bars.push({ key: name, nights, color: LOOK.hand.bg, name }))
  for (const b of stays) for (const d of closedNights(b)) marks[d] = `booked by ${b.guestName} (${b.ref})`
  const toggle = (k: string) => { if (marks[k]) freeDays([k]); else blockDays([k]) }

  // From / To
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rangeErr, setRangeErr] = useState('')
  const uid = useId()
  const blockRange = async (block: boolean) => {
    const last = to || from, days: string[] = []
    for (let d = from; d && d <= last && days.length <= 400; d = addDay(d)) days.push(d)
    const bad = !from ? 'Choose the From date first.' : !days.length ? 'The To date cannot be before the From date.' : days.length > 400 ? 'Choose at most 400 days at once.' : last < today ? 'These dates are in the past. Choose today or a later date.' : ''
    setRangeErr(bad)
    if (bad) return document.getElementById(uid + (from ? 'to' : 'from'))?.focus()
    if (block) blockDays(days.filter(d => d >= today)); else if (!(await freeDays(days))) return
    setFrom(''); setTo('')
  }

  // list: hand-blocked dates in a row with the same name are one line, until the admin splits them: every night can be another guest
  const [split, setSplit] = useState<string[]>([])
  type Run = { from: string; to: string; days: string[]; w?: Who }
  const runs: Run[] = []
  for (const d of dates.filter(d => d >= today).sort()) {
    const w = whoOf(d), prev = runs[runs.length - 1]
    if (prev && addDay(prev.to) === d && !!prev.w === !!w && prev.w?.by === w?.by && !(split.includes(prev.to) && split.includes(d))) { prev.to = d; prev.days.push(d) } else runs.push({ from: d, to: d, days: [d], w })
  }
  const besideSplit = (r: Run) => split.includes(r.from) && dates.some(d => split.includes(d) && (addDay(d) === r.from || addDay(r.to) === d))
  /** all split nights next to this one, to show them as one line again */
  const joined = (d: string) => { const out = [d]; for (let x = addDay(d, -1); split.includes(x); x = addDay(x, -1)) out.push(x); for (let x = addDay(d); split.includes(x); x = addDay(x)) out.push(x); return out }
  const [form, setForm] = useState<{ start: Partial<PlatformBooking>; run?: Run } | null>(null)
  const refresh = async () => { const r = await loadBookingDates(); if (r.ok) onBookings(r.data) }
  const rows = [
    ...bookings.map(b => ({ at: b.checkIn, key: b.id, b, run: null as Run | null })),
    ...runs.map(r => ({ at: r.from, key: 'h' + r.from, b: null as BookingDates | null, run: r })),
  ].sort((x, y) => x.at.localeCompare(y.at))

  return (
    <div className="avl">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="avl-bar">
        <div><label htmlFor={uid + 'from'}>From</label><input id={uid + 'from'} type="date" value={from} aria-invalid={!!rangeErr} onChange={e => { setFrom(e.target.value); setRangeErr('') }} /></div>
        <div><label htmlFor={uid + 'to'}>To</label><input id={uid + 'to'} type="date" value={to} min={from} aria-invalid={!!rangeErr} onChange={e => { setTo(e.target.value); setRangeErr('') }} /></div>
        <button type="button" onClick={() => blockRange(true)}>Block these dates</button>
        <button type="button" onClick={() => blockRange(false)}>Make available</button>
        <div className="avl-add">
          <button type="button" className="go" onClick={() => setForm({ start: { propertyId: p.id, room, checkIn: from, checkOut: to > from ? to : '' } })}>+ Add platform booking</button>
          <button type="button" className="go" onClick={() => onNew({ propertyId: p.id, room, checkIn: from, checkOut: to > from ? to : '' })}>+ Add new booking</button>
        </div>
        {rangeErr && <p role="alert">{rangeErr}</p>}
      </div>
      <section aria-label="Availability calendar" className="bkc">
      <style dangerouslySetInnerHTML={{ __html: BKC_CSS + DARK_CSS }} />
      <div className="bkc-head"><FoldButton open={open} controls={uid + 'cal'} onClick={() => setOpen(o => !o)}>Calendar</FoldButton>{open && <><MonthHead y={at.y} m={at.m} go={(y, m) => setAt(v => ({ ...v, y, m }))} min />
        <div className="avl-legend">{[...(hotel ? [] : [LOOK.direct, LOOK.platform]), LOOK.hand].map(l => <span key={l.name}><i style={{ background: l.bg }} />{l.name}</span>)}</div></>}</div>
      {open && <div id={uid + 'cal'}>
      <MonthWeeks y={at.y} m={at.m} bars={bars} day={d => ({ label: `${fmtDay(d)}, ${d < today ? 'past' : marks[d] ?? 'available'}`, title: d < today ? undefined : marks[d] ?? 'Available', disabled: d < today, onClick: () => toggle(d) })} />
      <p className="bkc-tip">Click a date to block it or make it available.</p>
      </div>}

      <div className="avl-lh"><h4>Booked and blocked dates</h4>
        {dates.length > 0 && <button type="button" className="ab" onClick={async () => { if (await ask({ title: 'Clear all blocked dates?', text: `All dates blocked by hand for ${calName} become available.${stays.length ? ' Dates of bookings stay booked.' : ''}`, yes: 'Clear all', no: 'Keep' })) latest.current.setDates([]) }}>Clear all blocked by hand</button>}
      </div>
      {!rows.length && <EmptyState plain icon="📅" title="No dates are taken from today on." />}
      <ul aria-label="Booked and blocked dates">
        {rows.map(({ key, b, run }) => {
          const kind = b ? b.kind : 'hand', by = b ? b.createdBy : run!.w?.by, at = b ? b.createdAt : run!.w?.at
          const n = b ? nightsOf(b.checkIn, b.checkOut).length : run!.days.length
          return (
            <li key={key} style={{ borderLeftColor: LOOK[kind].bg }}>
              <div className="avl-main">
                <b className="avl-when">{b ? `${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}` : run!.from === run!.to ? fmtDay(run!.from) : `${fmtDay(run!.from)} to ${fmtDay(run!.to)}`}</b> <span className="avl-n">{nightsText(n)}</span>
                <div className="avl-who">{b && <SourceIcon kind={b.kind} source={b.ref} size={24} title={b.kind === 'direct' ? 'Offline' : b.ref} />}<span className="avl-tag" style={{ background: LOOK[kind].bg }}>{b ? b.ref : LOOK.hand.name}</span>{b && <span>{b.guestName}{b.platform?.room ? `, ${b.platform.room}` : ''}</span>}{b?.platform && <span>{rupees(Number(b.platform.amount))}</span>}</div>
                <div className="avl-by">{b || run!.w
                  ? (by ? <>{b ? 'Added' : 'Blocked'} by <b>{by}</b>, {fmt(at)}</> : `${b ? `Added ${fmt(at)}. ` : ''}The name was not kept at that time.`)
                  : who ? <b className="avl-new">Not saved yet. Click Save changes to block it on the website.</b> : ''}</div>
              </div>
              <div className="avl-acts">
                {b && canBeNoShow(b.checkIn) && <button type="button" className="ab" onClick={async () => { if (await markNoShow({ ...b, suggested: b.received, max: b.total })) refresh() }}>Guest did not come</button>}
                {b?.platform && <><button type="button" className="ab" onClick={() => setForm({ start: { ...b.platform!, id: b.id, propertyId: p.id, guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut } })}>Edit</button>
                  <button type="button" className="ab ab-del" onClick={async () => { if (await removePlatformBooking({ id: b.id, platform: b.ref, guestName: b.guestName, synced: b.platform?.synced }, m => tell('The booking was not removed', m))) refresh() }}>Remove</button></>}
                {run && <><button type="button" className="ab" onClick={() => setForm({ start: { propertyId: p.id, room, checkIn: run.from, checkOut: addDay(run.to) }, run })}>Add platform booking</button>
                  <button type="button" className="ab" onClick={() => onNew({ propertyId: p.id, room, checkIn: run.from, checkOut: addDay(run.to), replacesBlock: true })}>Add offline booking</button>
                  <button type="button" className="ab" onClick={() => freeDays(run.days)}>Make available</button></>}
              </div>
              {run && run.days.length > 1 && <div className="avl-split"><span>Different guests on these nights?</span><button type="button" className="ab" onClick={() => setSplit(l => Array.from(new Set([...l, ...run.days])))}>Split into single nights</button></div>}
              {run && besideSplit(run) && <div className="avl-split"><span>Only this night: {fmtDay(run.from)} to {fmtDay(addDay(run.to))}. Its booking leaves the other nights blocked.</span><button type="button" className="ab" onClick={() => { const together = joined(run.from); setSplit(l => l.filter(d => !together.includes(d))) }}>Show together again</button></div>}
              {b && !hotel && b.openDates.length > 0 && <div role="group" aria-label={`Dates of ${b.ref} opened on the website`} className="avl-open">
                <b>⚠ Opened on the website:</b>
                {b.openDates.map(d => { const day = d.split('-').reverse().join('/'); return <button key={d} type="button" className="avl-chip" title="Show as booked again" aria-label={`Remove ${day}: show it as booked again`} onClick={() => sendOpen([d], false)}>{day} <span aria-hidden="true">✕</span></button> })}
                {b.openDates.length > 1 && <button type="button" className="avl-link" onClick={() => sendOpen(b.openDates, false)}>Remove all</button>}
                <span>Removing shows the date as booked again.</span>
              </div>}
            </li>
          )
        })}
      </ul>
      </section>
      {form && <PlatformDialog start={form.start} properties={properties} replacesBlock={!!form.run} onClose={() => setForm(null)} onSaved={saved => {
        // the booking now takes these dates itself: the block by hand is not needed any more
        const now = latest.current, nights = nightsOf(saved.checkIn, saved.checkOut)
        if (form.run && !hotel && saved.propertyId === p.id && now.dates.some(d => nights.includes(d))) now.setDates(now.dates.filter(d => !nights.includes(d)))
        setForm(null); setFrom(''); setTo(''); refresh()
      }} />}
    </div>
  )
}

const CSS = `
.avl-bar{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;background:#f7f3ec;padding:16px;border-radius:12px;margin-bottom:22px}
.avl-bar>div{flex:0 1 170px;min-width:140px}
.avl-bar label{display:block;font-size:13px;font-weight:600;color:#3f3526;margin-bottom:6px}
.avl-bar input{width:100%;height:44px;box-sizing:border-box;padding:0 12px;border:1px solid #e4dccf;border-radius:10px;font:inherit;font-size:14px;background:#fffdf9}
.avl-bar button{height:44px;padding:0 16px;border-radius:10px;border:1px solid #d9cdb8;background:#fff;color:#3b3328;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.avl-bar button:hover{background:#faf6ee}
.avl-bar>.avl-add{flex:0 1 auto;display:flex;flex-wrap:wrap;gap:10px;margin-left:auto}
.avl-bar .go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}.avl-bar .go:hover{background:#2a5139}
.avl-bar p{flex-basis:100%;margin:0;color:#a3352a;font-size:14px;font-weight:600}
@media (max-width:640px){.avl-bar>div{flex:1 1 100%}.avl-bar button{flex:1 1 110px;padding:0 4px;font-size:13px;white-space:nowrap}.avl-bar>.avl-add{flex:1 1 100%;margin-left:0}.avl-acts{width:100%}.avl-acts .ab{flex:1}}
`

const DARK_CSS = `
.avl .bkc{margin-bottom:0}
.avl-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin-left:auto;font-size:13px;color:var(--soft)}
.avl-lh{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin:24px 0 12px;padding-top:20px;border-top:1px solid var(--line)}
.avl-lh h4{margin:0;font-size:17px;color:#fff}
.avl-none{margin:0;color:var(--soft);font-size:14px}
.avl .bkc ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.avl li{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:14px 16px;border:1px solid var(--line);border-left-width:5px;border-radius:14px;background:rgba(255,255,255,.055)}
.avl-main{flex:1 1 260px;min-width:0;font-size:14px;line-height:1.5}
.avl-when{font-size:15.5px}.avl-n{color:var(--soft);margin-left:6px}
.avl-who{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:6px 0 4px;overflow-wrap:anywhere}
.avl-tag{padding:2px 10px;border-radius:999px;font-size:12.5px;font-weight:700;color:#10160f}
.avl-by{font-size:13px;color:var(--soft)}.avl-by b{color:#f3f1ea}.avl-by .avl-new{color:#f0d592}
.avl-acts{display:flex;flex-wrap:wrap;gap:8px}
.avl .bkc .ab{border-color:rgba(255,255,255,.28);background:rgba(255,255,255,.07);color:#f3f1ea;font-size:13.5px;font-weight:600}
.avl .bkc .ab:hover{background:rgba(255,255,255,.16)}
.avl .bkc .ab-del{color:#ffb4b0;border-color:rgba(255,180,176,.5)}
.avl-split{flex-basis:100%;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;font-size:13.5px;color:var(--soft)}
.avl-open{flex-basis:100%;display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13.5px;color:var(--soft)}
.avl-open>b{color:#ffb4b0}
.avl .bkc .avl-chip{display:inline-flex;align-items:center;gap:8px;min-height:34px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,180,176,.6);background:none;color:#ffb4b0;font-weight:600}
.avl .bkc .avl-link{border:none;background:none;padding:6px 4px;color:#ffb4b0;font-weight:600;text-decoration:underline}
@media (max-width:640px){.avl-legend{margin-left:0;flex-basis:100%}}
`
