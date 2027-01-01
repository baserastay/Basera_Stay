'use client'
// Overview → Monthly report: own bookings and bookings from other sites. A stay counts in the month of its check-in.
import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '../components/Placeholder'
import { ACCENT, TRACK, Badge, Tile, api, card, fmtDay, type ApiResult } from './BackendPanels'
import SourceIcon from './SourceIcon'
import { nightsOf } from './BookingsPanel'
import { rupees } from './PlatformDialog'

type Row = {
  kind: 'direct' | 'platform'; id: string; ref: string; source: string; propertyId: string; propertyCode: string; propertyTitle: string; room: string; guestName: string; checkIn: string; checkOut: string
  amount: number; commission: number; status: 'confirmed' | 'cancelled'; noShowKept?: number | null; received: number; token?: number | null /* own bookings only */; createdBy: string; createdAt: string; details: { phone: string; guests: number; notes: string; rooms?: number; paymentStatus?: string; bookedAt?: string | null; synced?: string } | null
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const INK = '#6b5e4b'
const arrow: React.CSSProperties = { width: 40, height: 40, minWidth: 0, minHeight: 0, padding: 0 }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const compact = (n: number) => (n >= 1e7 ? `₹${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(1)}L` : n >= 1000 ? `₹${+(n / 1000).toFixed(1)}K` : `₹${n}`)
// a no-show counts with the money kept, no commission and no nights
const gone = (r: Row) => r.noShowKept != null
const paid = (r: Row) => r.noShowKept ?? r.amount
const keeps = (r: Row) => r.noShowKept ?? r.amount - r.commission
// what the guest still has to pay; null = nothing to collect here (other site, cancelled, no-show)
const left = (r: Row) => (r.kind === 'platform' || gone(r) || r.status === 'cancelled' ? null : r.amount - r.received)
const nights = (r: Row) => (gone(r) ? 0 : nightsOf(r.checkIn, r.checkOut).length)
const sum = (list: Row[], f: (r: Row) => number) => list.reduce((t, r) => t + f(r), 0)
const groups = (list: Row[], key: (r: Row) => string) => {
  const m = new Map<string, Row[]>()
  for (const r of list) m.set(key(r), [...(m.get(key(r)) ?? []), r])
  return Array.from(m.values()).map(rows => ({ rows, amount: sum(rows, paid), keep: sum(rows, keeps), nights: sum(rows, nights) })).sort((a, b) => b.amount - a.amount)
}
/** one line of the month by month table */
const figures = (list: Row[]) => ({ bookings: list.length, nights: sum(list, nights), amount: sum(list, paid), commission: sum(list, r => paid(r) - keeps(r)), keep: sum(list, keeps), due: sum(list, r => Math.max(left(r) ?? 0, 0)) })
/** round axis top: 1, 2 or 5 × 10ⁿ */
const niceTop = (n: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(n, 1000))); return [1, 2, 5, 10].map(k => k * p).find(x => x >= n)! }

function YearBars({ year, values, month, onPick }: { year: number; values: { amount: number; count: number }[]; month: number; onPick: (m: number) => void }) {
  const [hover, setHover] = useState<number | null>(null)
  const H = 130, top = niceTop(Math.max(...values.map(v => v.amount)))
  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ marginBottom: 34 }}><b style={{ fontSize: 15 }}>Booking amount by month, {year}</b></figcaption>
      <div style={{ display: 'flex', gap: 8 }}>
        <div aria-hidden="true" style={{ position: 'relative', width: 40, height: H, fontSize: 12, color: INK, textAlign: 'right' }}>{[0, top / 2, top].map(t => <span key={t} style={{ position: 'absolute', right: 0, bottom: (t / top) * H - 7 }}>{compact(t)}</span>)}</div>
        <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
          {[0, 0.5, 1].map(t => <div key={t} style={{ position: 'absolute', left: 0, right: 0, top: H - t * H, borderTop: `1px solid ${t ? '#efe8dc' : '#d6cbb8'}` }} />)}
          <div style={{ display: 'flex' }} onMouseLeave={() => setHover(null)}>
            {values.map((v, i) => (
              <button key={i} type="button" aria-pressed={i === month} aria-label={`${MONTHS[i]} ${year}: ${rupees(v.amount)}, ${plural(v.count, 'booking')}`} onClick={() => onPick(i)} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                style={{ position: 'relative', flex: 1, minWidth: 0, padding: 0, border: 'none', background: 'none', font: 'inherit', cursor: 'pointer' }}>
                <span style={{ display: 'flex', height: H, alignItems: 'flex-end', justifyContent: 'center' }}><span style={{ width: '56%', maxWidth: 24, height: v.amount ? Math.max((v.amount / top) * H, 3) : 0, background: ACCENT, opacity: i === month || i === hover ? 1 : 0.4, borderRadius: '4px 4px 0 0' }} /></span>
                <span style={{ display: 'block', paddingTop: 7, fontSize: 12, color: i === month ? '#1f3d2b' : INK, fontWeight: i === month ? 700 : 400 }}>{MONTHS[i].slice(0, 1)}<span className="mr-mon">{MONTHS[i].slice(1, 3)}</span></span>
              </button>
            ))}
          </div>
          {hover !== null && <div role="tooltip" style={{ position: 'absolute', bottom: '100%', marginBottom: 6, left: `${Math.min(Math.max((hover + 0.5) / 12 * 100, 22), 78)}%`, transform: 'translateX(-50%)', background: '#1f1f1f', color: '#fff', fontSize: 12, padding: '5px 9px', borderRadius: 8, whiteSpace: 'nowrap', pointerEvents: 'none' }}>{MONTHS[hover]}: <b>{rupees(values[hover].amount)}</b>, {plural(values[hover].count, 'booking')}</div>}
        </div>
      </div>
    </figure>
  )
}

// Excel opens this as a table; a text starting with = + - @ must not run as a formula
const cell = (v: string | number) => { const s = typeof v === 'number' ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return `"${s.replace(/"/g, '""')}"` }
function download(name: string, rows: Row[]) {
  const head = ['Check-in', 'Check-out', 'Nights', 'Source', 'Booking number', 'Guest', 'Property code', 'Property', 'Room', 'Booking amount', 'Platform commission', 'You keep', 'Token amount', 'Received in total', 'Remaining balance', 'Status', 'Added by']
  const lines = rows.map(r => [r.checkIn, r.checkOut, nights(r), r.source, r.ref, r.guestName, r.propertyCode, r.propertyTitle, r.room, paid(r), paid(r) - keeps(r), keeps(r), r.token ?? '', r.kind === 'direct' ? r.received : '', left(r) ?? '', gone(r) ? 'no-show' : r.status, r.createdBy])
  const url = URL.createObjectURL(new Blob(['\ufeff' + [head, ...lines].map(l => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function MonthlyReport({ ids, label, at, setAt }: { at: { y: number; m: number }; setAt: (y: number, m: number) => void; ids: string[] | null; label: string }) {
  const [res, setRes] = useState<{ year: number; r: ApiResult<Row[]> } | null>(null)
  const load = useCallback(() => api<Row[]>(`/api/v1/admin/platform-bookings/report?year=${at.y}`).then(r => setRes({ year: at.y, r })), [at.y])
  useEffect(() => { let on = true; api<Row[]>(`/api/v1/admin/platform-bookings/report?year=${at.y}`).then(r => { if (on) setRes({ year: at.y, r }) }); return () => { on = false } }, [at.y])
  const step = (n: number) => { const d = new Date(at.y, at.m + n, 1); setAt(d.getFullYear(), d.getMonth()) }

  const ready = res?.year === at.y && res.r.ok ? res.r.data : null
  const mine = (ready ?? []).filter(r => !ids || ids.includes(r.propertyId))
  const live = mine.filter(r => r.status === 'confirmed'), monthOf = (r: Row) => Number(r.checkIn.slice(5, 7)) - 1
  const all = mine.filter(r => monthOf(r) === at.m), rows = all.filter(r => r.status === 'confirmed'), cancelled = all.length - rows.length
  const year = MONTHS.map((_, i) => { const l = live.filter(r => monthOf(r) === i); return { amount: sum(l, paid), count: l.length } })
  const months = MONTHS.map((name, m) => { const list = live.filter(r => monthOf(r) === m); return { name, m, ...figures(list), cancelled: mine.filter(r => r.status === 'cancelled' && monthOf(r) === m).length } }).filter(x => x.bookings || x.cancelled)
  const total = sum(rows, paid), commission = total - sum(rows, keeps), missing = rows.filter(gone).length, sources = groups(rows, r => r.source), perProp = groups(rows, r => r.propertyId)
  const monthName = `${MONTHS[at.m]} ${at.y}`
  const th: React.CSSProperties = { padding: '8px 10px', fontWeight: 600, fontSize: 12, color: INK, textAlign: 'left', whiteSpace: 'nowrap' }, td: React.CSSProperties = { padding: '11px 10px', verticalAlign: 'top' }
  const num: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
  const h: React.CSSProperties = { margin: '0 0 12px', fontSize: 15, color: '#2b2b2b' }

  return (
    <section aria-label="Monthly report" style={{ ...card, display: 'grid', gap: 22, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <style>{`@media (max-width:640px){.mr-mon{display:none}}`}</style>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ flex: '1 1 220px' }}><h2 style={{ margin: 0, fontSize: 19, color: '#1f3d2b' }}>Monthly report</h2><p style={{ margin: '3px 0 0', fontSize: 13, color: INK }}>{label}. A stay counts in the month of its check-in.</p></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="ab" style={arrow} aria-label="Month before" onClick={() => step(-1)}>‹</button><b aria-live="polite" style={{ minWidth: 134, textAlign: 'center', fontSize: 15 }}>{monthName}</b><button type="button" className="ab" style={arrow} aria-label="Month after" onClick={() => step(1)}>›</button>
        </div>
        <button type="button" className="ab" disabled={!all.length} onClick={() => download(`basera-report-${at.y}-${String(at.m + 1).padStart(2, '0')}.csv`, all)}>Download for Excel</button>
      </div>

      {res?.year === at.y && !res.r.ok ? <p role="alert" style={{ margin: 0, color: '#a3352a' }}>{res.r.error} <button type="button" className="ab" onClick={load}>Try again</button></p>
        : !ready ? <Skeleton kind="tile" count={4} label="Loading report…" /> : <>
        <div className="t2" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
          <Tile label="Bookings" value={rows.length} sub={[missing && `${missing} no-show`, cancelled && `${cancelled} cancelled, not counted`].filter(Boolean).join(', ') || undefined} />
          <Tile label="Nights booked" value={sum(rows, nights)} />
          <Tile label="Booking amount" value={rupees(total)} />
          <Tile label="You keep" value={rupees(total - commission)} sub={commission ? `after ${rupees(commission)} platform commission` : 'No platform commission'} />
        </div>
        <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
          <YearBars year={at.y} values={year} month={at.m} onPick={m => setAt(at.y, m)} />
          <div><h4 style={h}>Where the bookings came from</h4>
            {!sources.length ? <p style={{ margin: 0, color: INK, fontSize: 14 }}>No bookings with check-in in {monthName}.</p> : <ul aria-label="Where the bookings came from" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 14 }}>
              {sources.map(g => <li key={g.rows[0].source} style={{ fontSize: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}><span><SourceIcon kind={g.rows[0].kind} source={g.rows[0].source} size={22} /><b>{g.rows[0].source}</b> <span style={{ color: INK }}>{plural(g.rows.length, 'booking')}, {plural(g.nights, 'night')}</span></span><b style={num}>{rupees(g.amount)}</b></div>
                <div style={{ height: 10, borderRadius: '0 4px 4px 0', background: TRACK }}><div style={{ height: '100%', width: `${sources[0].amount ? (g.amount / sources[0].amount) * 100 : 0}%`, minWidth: g.amount ? 4 : 0, background: ACCENT, borderRadius: '0 4px 4px 0' }} /></div>
              </li>)}
            </ul>}
          </div>
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            <h4 style={{ ...h, margin: 0, flex: '1 1 200px' }}>Month by month</h4>
            <button type="button" className="ab" style={arrow} aria-label="Year before" onClick={() => step(-12)}>‹</button><b style={{ minWidth: 48, textAlign: 'center', fontSize: 15 }}>{at.y}</b><button type="button" className="ab" style={arrow} aria-label="Year after" onClick={() => step(12)}>›</button>
          </div>
          {!months.length ? <p style={{ margin: 0, color: INK, fontSize: 14 }}>No bookings with check-in in {at.y}.</p> : <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Report month by month"><table className="t-cards" style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr><th style={th}>Month</th>{['Bookings', 'Nights', 'Amount', 'Commission', 'You keep', 'Remaining balance'].map(t => <th key={t} style={{ ...th, ...num }}>{t}</th>)}</tr></thead>
            <tbody>{[...months, { name: `Total ${at.y}`, m: -1, ...figures(live), cancelled: mine.length - live.length }].map(x => <tr key={x.m} style={{ borderTop: x.m < 0 ? '2px solid #d6cbb8' : '1px solid #f1ebe1', background: x.m === at.m ? '#f3f8f4' : undefined, fontWeight: x.m < 0 ? 700 : undefined }}>
              <td className="all" style={td}>{x.m < 0 ? x.name : <button type="button" aria-pressed={x.m === at.m} title={`Show ${x.name} ${at.y}`} onClick={() => setAt(at.y, x.m)} style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#1f3d2b', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{x.name}</button>}</td>
              <td data-l="Bookings" style={{ ...td, ...num }}>{x.bookings}{x.cancelled > 0 && <div style={{ color: INK, fontSize: 13, fontWeight: 400 }}>+ {x.cancelled} cancelled</div>}</td><td data-l="Nights" style={{ ...td, ...num }}>{x.nights}</td><td data-l="Amount" style={{ ...td, ...num }}>{rupees(x.amount)}</td><td data-l="Commission" style={{ ...td, ...num }}>{rupees(x.commission)}</td><td data-l="You keep" style={{ ...td, ...num, fontWeight: x.m < 0 ? 700 : 600 }}>{rupees(x.keep)}</td><td data-l="Remaining balance" style={{ ...td, ...num }}>{rupees(x.due)}</td>
            </tr>)}</tbody>
          </table></div>}
        </div>
        {perProp.length > 1 && <div><h4 style={h}>By property</h4>
          <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Report by property"><table className="t-cards" style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr><th style={th}>Property</th><th style={{ ...th, ...num }}>Bookings</th><th style={{ ...th, ...num }}>Nights</th><th style={{ ...th, ...num }}>Amount</th><th style={{ ...th, ...num }}>You keep</th></tr></thead>
            <tbody>{perProp.map(g => <tr key={g.rows[0].propertyId} style={{ borderTop: '1px solid #f1ebe1' }}><td className="all" style={td}><b>{g.rows[0].propertyCode}</b> {g.rows[0].propertyTitle}</td><td data-l="Bookings" style={{ ...td, ...num }}>{g.rows.length}</td><td data-l="Nights" style={{ ...td, ...num }}>{g.nights}</td><td data-l="Amount" style={{ ...td, ...num }}>{rupees(g.amount)}</td><td data-l="You keep" style={{ ...td, ...num, fontWeight: 600 }}>{rupees(g.keep)}</td></tr>)}</tbody>
          </table></div></div>}
        {all.length > 0 && <div><h4 style={h}>All bookings in {monthName}</h4>
          <div style={{ position: 'relative' /* keeps the hidden header inside */, overflowX: 'auto' }} tabIndex={0} role="region" aria-label="All bookings of the month"><table className="t-cards" style={{ width: '100%', minWidth: 1060, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr><th style={th}>Stay</th><th style={th}>Guest</th><th style={th}>Source</th><th style={th}>Property</th><th style={{ ...th, ...num }}>Amount</th><th style={{ ...th, ...num }}>You keep</th><th style={{ ...th, ...num }}>Token amount</th><th style={{ ...th, ...num }}>Remaining balance</th></tr></thead>
            <tbody>{all.map(r => <tr key={r.id} style={{ borderTop: '1px solid #f1ebe1' }}>
              <td data-l="Stay" style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDay(r.checkIn)}<div style={{ color: INK, fontSize: 13 }}>to {fmtDay(r.checkOut)}{!gone(r) && `, ${plural(nights(r), 'night')}`}</div></td>
              <td data-l="Guest" style={{ ...td, overflowWrap: 'anywhere' }}>{r.guestName}{r.status === 'cancelled' && <div style={{ marginTop: 4 }}><Badge text="Cancelled" tone="red" /></div>}{gone(r) && <div style={{ marginTop: 4 }}><Badge text="No-show" tone="amber" /></div>}</td>
              <td data-l="Source" style={td}><SourceIcon kind={r.kind} source={r.source} />{r.source}{r.ref && <div style={{ color: INK, fontSize: 13 }}>{r.ref}</div>}</td>
              <td data-l="Property" style={td}>{r.propertyCode || r.propertyTitle}{r.room && <div style={{ color: INK, fontSize: 13 }}>{r.room}</div>}</td>
              <td data-l="Amount" style={{ ...td, ...num }}>{rupees(paid(r))}{gone(r) && <div style={{ color: INK, fontSize: 13 }}>of {rupees(r.amount)}</div>}</td><td data-l="You keep" style={{ ...td, ...num, fontWeight: 600 }}>{rupees(keeps(r))}</td>
              <td data-l="Token amount" style={{ ...td, ...num }}>{r.token == null ? <span style={{ color: INK }}>—</span> : rupees(r.token)}{r.token != null && r.received > r.token && <div style={{ color: INK, fontSize: 13 }}>+ {rupees(r.received - r.token)} later</div>}</td>
              <td data-l="Remaining balance" style={{ ...td, ...num }}>{left(r) === null ? <span style={{ color: INK }}>—</span> : left(r)! > 0 ? <Badge text={`${rupees(left(r)!)} left`} tone="amber" /> : <Badge text="Paid in full" tone="green" />}</td>
            </tr>)}</tbody>
          </table></div></div>}
      </>}
    </section>
  )
}
