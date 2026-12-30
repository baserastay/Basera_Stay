'use client'
// Property editor → Availability: the calendar and who took each date. Only for looking:
// bookings are added and changed in Bookings, so are dates blocked by hand; new dates are blocked in Pricing → Calendar.
import { useEffect, useId, useState } from 'react'
import { EmptyState } from '../components/Placeholder'
import type { PropertyItem } from '@/lib/types'
import { isHotelStay } from '@/lib/urls'
import SourceIcon from './SourceIcon'
import { api, fmt, fmtDay } from './BackendPanels'
import { CSS as BKC_CSS, FoldButton, MonthHead, MonthWeeks, thisMonth, type Bar } from './BookingCalendar'
import { nightsOf, type BookingDates } from './BookingsPanel'
import { rupees } from './PlatformDialog'
import type { BookingJump } from './OverviewBookings'

type Who = { room: string; day: string; by: string; at: string }
type Run = { from: string; to: string; n: number; w?: Who }
const LOOK = {
  direct: { bg: '#f3efe4', name: 'Offline booking' },
  platform: { bg: '#338ced', name: 'Other platform' },
  hand: { bg: '#9aa5a0', name: 'Blocked by hand' },
}
const addDay = (k: string) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
const nightsText = (n: number) => `${n} night${n === 1 ? '' : 's'}`

export default function AvailabilityPanel({ p, room, dates, bookings, savedVersion, onJump }: {
  onJump: (j: BookingJump) => void // opens the Bookings tab there
  p: PropertyItem; room: string // '' = whole property
  dates: string[] // blocked by hand
  bookings: BookingDates[]; savedVersion?: string
}) {
  const today = new Date().toLocaleDateString('en-CA'), uid = useId()
  // a booking takes the whole place, except in a hotel (other rooms may be free): there it is only listed
  const hotel = isHotelStay(p), stays = hotel ? [] : bookings
  // who blocked each date by hand; read again after every save
  const [who, setWho] = useState<Who[]>([])
  useEffect(() => {
    let on = true
    api<Who[]>(`/api/v1/admin/platform-bookings/blocked-by/${encodeURIComponent(p.id)}`).then(r => { if (on) setWho(r.ok ? r.data : []) })
    return () => { on = false }
  }, [p.id, savedVersion])
  const whoOf = (d: string) => who.find(w => w.room === room && w.day === d)

  // calendar: one colour per kind, a booking wins over a block by hand
  const [at, setAt] = useState(thisMonth), [open, setOpen] = useState(true)
  const marks: Record<string, string> = {} // taken day → who has it
  const bars: Bar[] = stays.map(b => ({ key: b.id, nights: nightsOf(b.checkIn, b.checkOut).filter(d => !b.openDates.includes(d)), color: LOOK[b.kind].bg, name: b.guestName, tag: b.ref }))
  bars.forEach((x, i) => { for (const d of x.nights) marks[d] = `booked by ${stays[i].guestName} (${stays[i].ref})` })
  const byHand = new Map<string, string[]>()
  for (const d of dates) if (!marks[d]) { const by = whoOf(d)?.by; marks[d] = by ? `Blocked by ${by}` : LOOK.hand.name; byHand.set(marks[d], [...(byHand.get(marks[d]) ?? []), d]) }
  byHand.forEach((nights, name) => bars.push({ key: name, nights, color: LOOK.hand.bg, name }))

  // list: hand-blocked dates in a row with the same name are one line
  const runs: Run[] = []
  for (const d of dates.filter(d => d >= today).sort()) {
    const w = whoOf(d), prev = runs[runs.length - 1]
    if (prev && addDay(prev.to) === d && !!prev.w === !!w && prev.w?.by === w?.by) { prev.to = d; prev.n++ } else runs.push({ from: d, to: d, n: 1, w })
  }
  const rows = [
    ...bookings.map(b => ({ key: b.id, kind: b.kind as keyof typeof LOOK, from: b.checkIn, to: b.checkOut, n: nightsOf(b.checkIn, b.checkOut).length, by: b.createdBy, at: b.createdAt as string | undefined, b: b as BookingDates | null })),
    ...runs.map(r => ({ key: 'h' + r.from, kind: 'hand' as keyof typeof LOOK, from: r.from, to: r.to, n: r.n, by: r.w?.by ?? '', at: r.w?.at, b: null as BookingDates | null })),
  ].sort((x, y) => x.from.localeCompare(y.from))

  return (
    <div className="avl">
      <section aria-label="Availability calendar" className="bkc">
      <style dangerouslySetInnerHTML={{ __html: BKC_CSS + DARK_CSS }} />
      <div className="bkc-head"><FoldButton open={open} controls={uid + 'cal'} onClick={() => setOpen(o => !o)}>Calendar</FoldButton>{open && <><MonthHead y={at.y} m={at.m} go={(y, m) => setAt(v => ({ ...v, y, m }))} min />
        <div className="avl-legend">{[...(hotel ? [] : [LOOK.direct, LOOK.platform]), LOOK.hand].map(l => <span key={l.name}><i style={{ background: l.bg }} />{l.name}</span>)}</div></>}</div>
      {open && <div id={uid + 'cal'}>
      <MonthWeeks y={at.y} m={at.m} bars={bars} day={d => ({ label: `${fmtDay(d)}, ${d < today ? 'past' : marks[d] ?? 'available'}`, disabled: d < today })} />
      <p className="bkc-tip">Only for viewing. To change a booking or a blocked date, use its button in the list below. New dates are blocked in Pricing → Calendar.</p>
      </div>}

      <div className="avl-lh"><h4>Booked and blocked dates</h4></div>
      {!rows.length && <EmptyState plain icon="📅" title="No dates are taken from today on." />}
      <ul aria-label="Booked and blocked dates">
        {rows.map(({ key, kind, from, to, n, by, at, b }) => (
          <li key={key} style={{ borderLeftColor: LOOK[kind].bg }}>
            <div className="avl-main">
              <b className="avl-when">{from === to ? fmtDay(from) : `${fmtDay(from)} to ${fmtDay(to)}`}</b> <span className="avl-n">{nightsText(n)}</span>
              <div className="avl-who">{b && <SourceIcon kind={b.kind} source={b.ref} size={24} title={b.kind === 'direct' ? 'Offline' : b.ref} />}<span className="avl-tag" style={{ background: LOOK[kind].bg }}>{b ? b.ref : LOOK.hand.name}</span>{b && <span>{b.guestName}{b.platform?.room ? `, ${b.platform.room}` : ''}</span>}{b?.platform && <span>{rupees(Number(b.platform.amount))}</span>}</div>
              {at && <div className="avl-by">{by ? <>{b ? 'Added' : 'Blocked'} by <b>{by}</b>, {fmt(at)}</> : `${b ? `Added ${fmt(at)}. ` : ''}The name was not kept at that time.`}</div>}
              {b && !hotel && b.openDates.length > 0 && <div className="avl-by">⚠ Opened on the website: {b.openDates.map(d => fmtDay(d)).join(', ')}</div>}
            </div>
            <button type="button" className="avl-go" aria-label={b ? `Go to the booking of ${b.guestName}` : `Open ${fmtDay(from)} in Bookings`} onClick={() => onJump(b?.kind === 'direct' ? { id: b.id } : { property: p.id, day: from, ...(b && { platform: b.id }) })}>{b ? 'Go to booking' : 'Open in Bookings'}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg></button>
          </li>
        ))}
      </ul>
      </section>
    </div>
  )
}

const DARK_CSS = `
.avl .bkc{margin-bottom:0}
.avl-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin-left:auto;font-size:13px;color:var(--soft)}
.avl-legend i{display:inline-block;width:11px;height:11px;margin-right:7px;border-radius:3px}
.avl-lh{margin:24px 0 12px;padding-top:20px;border-top:1px solid var(--line)}
.avl-lh h4{margin:0;font-size:17px;color:#fff}
.avl .bkc ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.avl li{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:14px 16px;border:1px solid var(--line);border-left-width:5px;border-radius:14px;background:rgba(255,255,255,.055)}
.avl-main{flex:1 1 260px;min-width:0;font-size:14px;line-height:1.5}
.avl-when{font-size:15.5px}.avl-n{color:var(--soft);margin-left:6px}
.avl-who{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:6px 0 4px;overflow-wrap:anywhere}
.avl-tag{padding:2px 10px;border-radius:999px;font-size:12.5px;font-weight:700;color:#10160f}
.avl-by{font-size:13px;color:var(--soft)}.avl-by b{color:#f3f1ea}
.avl .bkc li .avl-go{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 16px;border:0;border-radius:10px;background:#f3efe4;color:#10160f;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}.avl .bkc li .avl-go:hover{background:#fff}.avl .bkc li .avl-go:focus-visible{outline:3px solid #e2b95a;outline-offset:2px}
@media (max-width:640px){.avl .bkc li .avl-go{flex:1 1 100%;min-height:44px}.avl-legend{margin-left:0;flex-basis:100%}}
`
