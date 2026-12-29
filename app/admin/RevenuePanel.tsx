'use client'
// Admin → Revenue: the money of one month, looks like the Overview: tabs per type and property, tiles, a card per type and per property. A chosen property shows its own numbers and stays.
// Token and remaining balance (still to collect) come from the bookings; only the diesel is typed here.
// A stay counts in the month of its check-in. Other sites: after their commission. No-show: the money kept. Cancelled: not counted.
// Diesel is written down beside a stay and never added to the revenue.
import { useCallback, useEffect, useId, useState } from 'react'
import { EmptyState, Skeleton } from '../components/Placeholder'
import type { SiteContent } from '@/lib/types'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { amountProblem, typedNumber } from '@/lib/amounts'
import { center, Badge, Meter, Tile, api, type ApiResult } from './BackendPanels'
import { thisMonth } from './BookingCalendar'
import SourceIcon from './SourceIcon'
import type { BookingJump } from './OverviewBookings'

export type Row = {
  kind: 'direct' | 'platform'; id: string; source: string; propertyId: string; propertyCode: string; propertyTitle: string; guestName: string; checkIn: string; checkOut: string
  amount: number; commission: number; status: 'confirmed' | 'cancelled'; noShowKept: number | null; received: number; token: number | null; extras: number; diesel: number; dieselMode: string
}
type Sums = { count: number; total: number; token: number; left: number; diesel: number }
const URLS = { direct: '/api/v1/admin/bookings', platform: '/api/v1/admin/platform-bookings' }
const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
const stays = (n: number) => (n ? `${n} booking${n === 1 ? '' : 's'}` : 'No bookings')
export const total = (r: Row) => r.noShowKept ?? r.amount - r.commission
export const left = (r: Row) => (r.kind === 'platform' || r.noShowKept !== null ? 0 : r.amount - r.received)
const token = (r: Row) => Math.min(r.token ?? 0, total(r)) // a no-show may keep less than the token
const sums = (l: Row[]): Sums => l.reduce((t, r) => ({ count: t.count + 1, total: t.total + total(r), token: t.token + token(r), left: t.left + left(r), diesel: t.diesel + r.diesel }), { count: 0, total: 0, token: 0, left: 0, diesel: 0 })

/** "Remaining balance" is only what guests still have to pay (same as "Balance to collect" in the Overview). later = all after the token: this tells how much of it has come in */
const LaterState = ({ later, left }: { later: number; left: number }) => later > left ? <span className="rv-l"><Badge text={`${rs(later - left)} received after token`} tone="green" /></span> : null

function Diesel({ r, onSaved }: { r: Row; onSaved: () => Promise<unknown> }) {
  const [form, setForm] = useState<{ amount: string; mode: string } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), uid = useId()
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !form) return
    if (amountProblem(form.amount)) return
    setBusy(true); const x = await api(`${URLS[r.kind]}/${r.id}/diesel`, { method: 'PATCH', body: JSON.stringify({ amount: Number(form.amount || 0), mode: form.mode }) })
    if (x.ok) { await onSaved(); setForm(null) } else setErr(x.error)
    setBusy(false)
  }
  if (!form) return <button type="button" className={'rv-d' + (r.diesel ? ' on' : '')} aria-label={`Diesel of ${r.guestName}, ${day(r.checkIn)}: ${r.diesel ? `${rs(r.diesel)} ${r.dieselMode}, change` : 'add'}`} onClick={() => { setErr(''); setForm({ amount: r.diesel ? String(r.diesel) : '', mode: r.dieselMode || 'Cash' }) }}>{r.diesel ? <>Diesel <b>{rs(r.diesel)}</b> {r.dieselMode}</> : '+ Diesel'}</button>
  return (
    <form className="rv-df" onSubmit={save} onKeyDown={e => { if (e.key === 'Escape') setForm(null) }}>
      <input id={uid} aria-label="Diesel amount (₹)" placeholder="Diesel ₹" inputMode="numeric" autoFocus value={form.amount} aria-invalid={!!amountProblem(form.amount)} onChange={e => { setErr(''); setForm({ ...form, amount: typedNumber(e.target.value, 7) }) }} />
      <select aria-label="Diesel paid by" value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value })}><option>Cash</option><option>Online</option></select>
      <button className="ab ab-primary" disabled={busy}>Save</button><button type="button" className="ab" onClick={() => setForm(null)}>Cancel</button>
      {(err || amountProblem(form.amount)) && <span role="alert">{err || amountProblem(form.amount)}</span>}
    </form>
  )
}

/** same card as in the Overview: coloured top, tag, numbers, bar (how much of the money after the token is in) */
function MoneyCard({ look, tag, title, s, onClick }: { look: { color: string }; tag: string; title: string; s: Sums; onClick: () => void }) {
  const later = s.total - s.token, pct = later > 0 ? Math.round(((later - s.left) / later) * 100) : s.total ? 100 : 0
  const inside = <>
    <span className="rv-head"><span className="rv-tag" style={{ background: look.color }}>{tag}</span><b>{title}</b><span className="rv-go">Details →</span></span>
    <span className="rv-nums"><span><b>{rs(s.total)}</b>revenue</span><span><b>{s.count}</b>booking{s.count === 1 ? '' : 's'}</span><span><b>{rs(s.left)}</b>remaining balance</span></span>
    <Meter pct={pct} label={`${title}: remaining balance received`} />
    <LaterState later={later} left={s.left} />
  </>
  return <button type="button" className="rv-card" style={{ borderTopColor: look.color }} onClick={onClick}>{inside}</button>
}

export default function RevenuePanel({ content, onJump }: { content: SiteContent; onJump: (j: BookingJump) => void }) {
  const [at, setAt] = useState(() => { const { y, m } = thisMonth(); return { y, m } })
  const [res, setRes] = useState<{ year: number; r: ApiResult<Row[]> } | null>(null)
  const load = useCallback(() => api<Row[]>(`/api/v1/admin/platform-bookings/report?year=${at.y}`).then(r => setRes({ year: at.y, r })), [at.y])
  useEffect(() => { let on = true; api<Row[]>(`/api/v1/admin/platform-bookings/report?year=${at.y}`).then(r => { if (on) setRes({ year: at.y, r }) }); return () => { on = false } }, [at.y])
  const [scope, setScope] = useState('') // a type, or the id of a property; '' = all
  const uid = useId()
  const step = (n: number) => { const d = new Date(at.y, at.m + n, 1); setAt({ y: d.getFullYear(), m: d.getMonth() }) }

  const now = thisMonth(), isNow = now.y === at.y && now.m === at.m, name = new Date(at.y, at.m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const ready = res?.year === at.y ? res.r : null
  const rows = ready?.ok ? ready.data.filter(r => r.status === 'confirmed' && Number(r.checkIn.slice(5, 7)) - 1 === at.m) : []
  const SK = stayTypesOf(content.stayTypes)
  // every property, also without bookings; bookings of a deleted property keep their own line
  const known = new Set(content.properties.map(p => p.id)), gone = Array.from(new Map(rows.filter(r => !known.has(r.propertyId)).map(r => [r.propertyId, r])).values())
  const items = [
    ...content.properties.map(p => ({ id: p.id, code: p.code ?? '', title: p.title.replace(/\s*[–—-]\s*a unit of basera stay.?s/i, ''), photo: p.coverImage || p.images?.[0] || '', kind: stayKind(p, content.stayTypes ?? null) })),
    ...gone.map(r => ({ id: r.propertyId, code: r.propertyCode, title: `${r.propertyTitle} (deleted)`, photo: '', kind: r.propertyCode.startsWith('AB') ? 'hotel' : r.propertyCode.startsWith('HL') ? SK.list.find(k => k.key === 'tag:hotel')?.key ?? 'farm' : 'farm' })),
  ].map(p => { const list = rows.filter(r => r.propertyId === p.id); return { ...p, list, s: sums(list) } })
  const types = SK.list.map(k => ({ ...k, s: sums(items.filter(p => p.kind === k.key).flatMap(p => p.list)), n: items.filter(p => p.kind === k.key).length })).filter(k => k.n)
  const prop = items.find(p => p.id === scope), kind = prop?.kind ?? (types.some(k => k.key === scope) ? scope : '')
  const ofKind = items.filter(p => !kind || p.kind === kind), props = [...ofKind].sort((a, b) => b.s.total - a.s.total || a.code.localeCompare(b.code)), all = prop ? prop.s : sums(ofKind.flatMap(p => p.list))
  const later = all.total - all.token
  const choose = (v: string) => { setScope(v); window.scrollTo({ top: 0 }) }
  const pill = (key: string, on: boolean, icon: React.ReactNode, label: string) => <button type="button" key={key || 'all'} ref={on ? center : undefined} aria-pressed={on} onClick={() => choose(key)}>{icon}{label}</button>
  const icon = (on: boolean, soft: string, v: string) => <i aria-hidden="true" style={{ background: on ? undefined : soft }}>{v || '•'}</i>

  return (
    <div className="rv">
      <style>{RV_CSS}</style>
      <div className="rv-top">
        <div><h1>Revenue</h1><p>Money of the month, by type and by property. A stay counts in the month of its check-in.</p></div>
        <div className="rv-mon">
          {!isNow && <button type="button" className="ab" onClick={() => setAt({ y: now.y, m: now.m })}>This month</button>}
          <button type="button" className="ab rv-ar" aria-label="Month before" onClick={() => step(-1)}>‹</button><b aria-live="polite">{name}</b><button type="button" className="ab rv-ar" aria-label="Month after" onClick={() => step(1)}>›</button>
        </div>
      </div>

      {!ready ? <><Skeleton kind="tile" count={4} /><Skeleton label="" /></> : !ready.ok ? <p role="alert" className="rv-err">{ready.error} <button type="button" className="ab" onClick={load}>Try again</button></p> : <>
        <div className="rv-pick">
          <div className="rv-tabs" role="group" aria-label="Choose property type">
            {pill('', !kind, icon(!kind, '#f3efe7', '▦'), 'All properties')}
            {types.map(k => pill(k.key, kind === k.key, icon(kind === k.key, k.soft, k.icon), `${k.label} (${k.n})`))}
          </div>
          {kind && <div className="rv-tabs sub" role="group" aria-label="Choose property" style={{ background: SK.get(kind).soft, borderLeftColor: SK.get(kind).color }}>
            {pill(kind, !prop, icon(!prop, '#fff', '▦'), `All ${SK.get(kind).label.toLowerCase()}`)}
            {[...ofKind].sort((a, b) => a.code.localeCompare(b.code)).map(p => pill(p.id, prop === p, <i aria-hidden="true" style={{ background: `#eee6d8 center/cover${p.photo ? ` url("${p.photo}")` : ''}` }} />, `${p.code} ${p.title}`.trim()))}
          </div>}
        </div>

        <section aria-label="Total" className="rv-tiles">
          <Tile label="Total revenue" value={rs(all.total)} sub={stays(all.count)} />
          <Tile label="Token amount" value={rs(all.token)} sub="Taken at booking" />
          <Tile label="Remaining balance" value={rs(all.left)} sub={<>{all.left ? 'Guests still have to pay this' : 'Nothing left to collect'}<LaterState later={later} left={all.left} /></>} />
          <Tile label="Diesel" value={rs(all.diesel)} sub={all.diesel ? 'Not in the total' : 'Add it beside a booking'} />
        </section>

        {!kind && types.length > 1 && <section aria-labelledby={uid + 't'}>
          <h2 id={uid + 't'}>By type</h2>
          <div className="rv-cards">{types.map(k => <MoneyCard key={k.key} look={k} tag={`${k.icon} ${k.one}`.trim()} title={k.label} s={k.s} onClick={() => choose(k.key)} />)}</div>
        </section>}

        {!prop && <section aria-labelledby={uid + 'p'}>
          <h2 id={uid + 'p'}>By property</h2>
          <div className="rv-cards">{props.map(p => <MoneyCard key={p.id} look={SK.get(p.kind)} tag={p.code || SK.get(p.kind).one} title={p.title} s={p.s} onClick={() => choose(p.id)} />)}</div>
        </section>}

        {prop && <section aria-label={`Bookings of ${prop.code || prop.title}`} className="rv-list">
          <h2>{prop.code} bookings in {name}</h2>
          {!prop.list.length ? <EmptyState plain icon="📅" title="No bookings with check-in in this month." /> : (
          <ul>
            {prop.list.map(r => (
              <li key={r.id}>
                <span className="rv-stay"><b>{day(r.checkIn)} → {day(r.checkOut)}</b>{r.kind === 'direct' ? <button type="button" className="rv-guest" onClick={() => onJump({ id: r.id })}><SourceIcon kind={r.kind} source={r.source} title={r.source} />{r.guestName}</button> : <span><SourceIcon kind={r.kind} source={r.source} title={r.source} />{r.guestName}, {r.source}</span>}</span>
                <span className="rv-c"><small>Token</small>{r.token === null ? '—' : rs(token(r))}</span>
                <span className="rv-c"><small>Remaining balance</small>{rs(left(r))}<LaterState later={total(r) - token(r)} left={left(r)} />{r.noShowKept !== null && <em>No-show</em>}{r.commission > 0 && r.noShowKept === null && <em>after {rs(r.commission)} commission</em>}</span>
                <Diesel r={r} onSaved={load} />
                <span className="rv-c amt"><small>Total</small><b>{rs(total(r))}</b>{r.extras > 0 && r.noShowKept === null && <em>with {rs(r.extras)} extras</em>}</span>
              </li>
            ))}
<li className="rv-sum">
              <span className="rv-stay"><b>All {stays(prop.s.count)}</b></span>
              <span className="rv-c"><small>Token</small>{rs(prop.s.token)}</span><span className="rv-c"><small>Remaining balance</small>{rs(all.left)}<LaterState later={later} left={all.left} /></span><span className="rv-c"><small>Diesel</small>{rs(prop.s.diesel)}</span><span className="rv-c amt"><small>Total</small><b>{rs(prop.s.total)}</b></span>
            </li>
          </ul>)}
        </section>}
      </>}
    </div>
  )
}

export const RV_CSS = `
.rv{display:grid;gap:26px;grid-template-columns:minmax(0,1fr);color:#2b2b2b;font-size:15px}
.rv-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px}
.rv h1{margin:0;font-size:26px;color:#1f3d2b}
.rv h2{margin:0 0 12px!important;padding:0!important;border:0!important;font-size:18px!important;color:#1f3d2b}
.rv h2::before,.rv h2::after{content:none!important}
.rv-top p{margin:4px 0 0;font-size:14px;color:#6b5e4b}
.rv-mon{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.rv-mon>b{min-width:150px;text-align:center;font-size:16px}
.rv-ar{width:42px;padding:0!important;font-size:20px!important}
.rv-err{color:#a3352a}
.rv .due{color:#a3352a}
.rv-tabs{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:thin}
.rv-pick{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-bottom:-6px}
.rv-tabs.sub{padding:10px;border-left:4px solid}
.rv-no{margin:0;color:#6b5e4b}
.rv-tabs button{display:flex;align-items:center;gap:8px;flex:none;padding:6px 12px 6px 6px;border:1px solid #e4dccf;background:#fff;color:#3b3328;font:inherit;font-size:14px;font-weight:500;cursor:pointer}
.rv-tabs i{display:grid;place-items:center;width:30px;height:30px;font-style:normal}
.rv-tabs button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff;font-weight:600}
.rv-tabs button[aria-pressed=true] i{background:rgba(255,255,255,.18)}
.rv-tabs button:focus-visible,button.rv-card:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.rv-tiles{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr))}
.rv-cards{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))}
.rv-card{display:flex;flex-direction:column;gap:14px;min-width:0;padding:20px;border:1px solid #ece4d6;border-top:4px solid;background:#fff;box-shadow:0 1px 3px rgba(60,45,20,.06);box-sizing:border-box;font:inherit;color:inherit;text-align:left}
button.rv-card{cursor:pointer}
button.rv-card:hover{box-shadow:0 4px 14px rgba(60,45,20,.12)}
.rv-card>[role=meter]{margin-top:auto}
.rv-head{display:flex;align-items:center;gap:8px}
.rv-head>b{flex:1;min-width:0;font-size:15px;overflow-wrap:anywhere}
.rv-tag{flex:none;padding:4px 9px;color:#fff;font-size:12.5px;font-weight:600;white-space:nowrap}
.rv-go{flex:none;font-size:13px;color:#6b5e4b}
.rv-nums{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.1fr);gap:8px;font-size:13px;color:#6b5e4b}
.rv-nums b{display:block;font-size:22px;font-weight:600;color:#1f1f1f;font-variant-numeric:tabular-nums}
.rv-list{padding:20px 22px;background:#fff;border:1px solid #e4dccf;outline:none}
.rv ul{list-style:none;margin:0;padding:0}
.rv li{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,.8fr) minmax(0,1.9fr) minmax(0,1.3fr) 104px;align-items:center;gap:12px;padding:11px 0;border-top:1px solid #ebe3d4}
.rv-c{display:grid;gap:3px;justify-items:start;min-width:0;font-weight:600;font-variant-numeric:tabular-nums}
.rv-c small,.rv-c em{font-size:13px;font-style:normal;font-weight:400;color:#6b5e4b}
.rv-c.amt{justify-items:end}
.rv-l{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px}
.rv-stay{display:grid;gap:2px;justify-items:start;min-width:0;overflow-wrap:anywhere}
.rv-stay>span{font-size:14px;color:#5f5546}
.rv-guest{padding:2px 0;border:0;background:none;font:inherit;font-size:14px;color:#1f5f35;text-decoration:underline;text-align:left;cursor:pointer}
.rv-d{justify-self:start;min-height:32px;padding:4px 11px;border:1px dashed #c9b991;background:#fff;font:inherit;font-size:13.5px;color:#5f5546;cursor:pointer}
.rv-d.on{border-style:solid;border-color:#e4dccf;color:#2b2b2b}
.rv-d:hover{border-color:#1f3d2b}
.rv-d:focus-visible,.rv-guest:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.rv-df{grid-column:1/-1;grid-row:2;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rv-df input,.rv-df select{height:38px;padding:0 10px;border:1px solid #d9cdb8;background:#fff;font:inherit;font-size:15px;box-sizing:border-box}
.rv-df input{width:130px}
.rv-df span{color:#a3352a;font-size:14px}
.rv .rv-sum{padding-bottom:0;border-top:2px solid #d9cdb8}
main.ed-sq:not(#_) :is(.rv li,.rv ul){border-radius:0!important}
@media (max-width:760px){
  .rv{gap:22px}
  .rv-tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .rv-tiles>div>div:nth-child(2){font-size:22px!important}
  .rv-list{padding:16px}
  .rv li{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 12px;padding:14px 0}
  .rv-stay{grid-column:1/3}
  .rv-c.amt{grid-column:3;grid-row:1}
  .rv-c:not(.amt):nth-child(3){grid-column:2/4}
  .rv-d{grid-column:1/-1;grid-row:3;min-height:38px}
  .rv-df{grid-row:3}
  .rv-df input,.rv-df select{font-size:16px;height:42px}
}
@media (max-width:480px){.rv-mon{width:100%;flex-wrap:nowrap}.rv-mon>b{flex:1;min-width:0}.rv-mon .ab{flex:none}.rv-nums{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}}
`
