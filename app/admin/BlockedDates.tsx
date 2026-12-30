'use client'
// Bookings tab → dates blocked by hand: turn them into a booking or make them available. Only here, not in the property itself.
import { useEffect, useId, useState } from 'react'
import type { PropertyItem } from '@/lib/types'
import { isHotelStay } from '@/lib/urls'
import { api, fmt, fmtDay } from './BackendPanels'
import { nightsOf, type PropertyUpdate } from './BookingsPanel'
import type { BookingStart } from './OverviewBookings'
import PlatformDialog from './PlatformDialog'

const API = '/api/v1/admin/platform-bookings'
type Who = { room: string; day: string; by: string; at: string }
export type BlockedRun = { p: PropertyItem; room: string; from: string; to: string; days: string[] }
const nextDay = (k: string) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

/** dates blocked by hand from today on; dates in a row are one line. A hotel also has them per room category */
export function blockedRuns(props: PropertyItem[]): BlockedRun[] {
  const today = new Date().toLocaleDateString('en-CA'), out: BlockedRun[] = []
  for (const p of props) for (const [room, dates] of [['', p.bookedDates], ...(p.roomTypes ?? []).map(r => [r.name, r.bookedDates ?? []])] as [string, string[]][]) {
    let run: BlockedRun | undefined
    for (const d of Array.from(new Set(dates)).filter(d => d >= today).sort()) {
      if (run && nextDay(run.to) === d) { run.to = d; run.days.push(d) } else out.push(run = { p, room, from: d, to: d, days: [d] })
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from))
}

export default function BlockedDates({ runs, properties, onNew, onProperty, onChanged }: {
  runs: BlockedRun[]; properties: PropertyItem[]
  onNew: (start: BookingStart) => void; onProperty: (u: PropertyUpdate) => void; onChanged: () => void
}) {
  const uid = useId(), ids = Array.from(new Set(runs.map(r => r.p.id))).sort().join(',')
  const [who, setWho] = useState<Record<string, Who[]>>({})
  useEffect(() => {
    let on = true
    for (const id of ids ? ids.split(',') : []) api<Who[]>(`${API}/blocked-by/${encodeURIComponent(id)}`).then(r => { if (on && r.ok) setWho(w => ({ ...w, [id]: r.data })) })
    return () => { on = false }
  }, [ids])
  const [platform, setPlatform] = useState<BlockedRun | null>(null)
  const [free, setFree] = useState<{ key: string; from: string; to: string } | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState('')

  const makeFree = async (p: PropertyItem, room: string, dates: string[]) => {
    const r = await api<PropertyUpdate>(`${API}/free-dates`, { method: 'POST', body: JSON.stringify({ propertyId: p.id, room, dates }) })
    if (r.ok) onProperty(r.data)
    return r.ok ? '' : r.error
  }
  const confirmFree = async (run: BlockedRun) => {
    const days = run.days.filter(d => d >= free!.from && d <= free!.to)
    if (!free!.from || !free!.to || !days.length) return setErr('Choose dates inside this blocked period. To cannot be before From.')
    setBusy(true); setErr('')
    const bad = await makeFree(run.p, run.room, days)
    setBusy(false)
    if (bad) return setErr(bad)
    setFree(null); setDone(`${run.p.code}: ${days.length === 1 ? `${fmtDay(days[0])} is` : `${fmtDay(days[0])} to ${fmtDay(days[days.length - 1])} are`} no longer blocked.`)
  }
  return <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    {done && <p role="status" className="bld-ok">{done}</p>}
    <ul className="bld" aria-label="Dates blocked by hand">{runs.map((run, i) => {
      const { p, room } = run, key = `${p.id}|${room}|${run.from}`, on = free?.key === key, id = `${uid}${i}`
      const w = who[p.id]?.find(x => x.room === room && x.day === run.from), start = { propertyId: p.id, room, checkIn: run.from, checkOut: nextDay(run.to) }
      return <li key={key}>
        <div className="bld-main"><b>{run.from === run.to ? fmtDay(run.from) : `${fmtDay(run.from)} to ${fmtDay(run.to)}`}</b><span><strong>{p.code}</strong> {[room, `${run.days.length} night${run.days.length === 1 ? '' : 's'}`, w?.by && `blocked by ${w.by}, ${fmt(w.at)}`].filter(Boolean).join(' · ')}</span></div>
        <div className="bld-acts">
          <button type="button" className="ab" onClick={() => setPlatform(run)}>Add platform booking</button>
          <button type="button" className="ab" onClick={() => onNew({ ...start, replacesBlock: true })}>Add offline booking</button>
          <button type="button" className="ab" aria-expanded={on} onClick={() => { setErr(''); setDone(''); setFree(on ? null : { key, from: run.from, to: run.to }) }}>Make available</button>
        </div>
        {on && <div className="bld-free" role="group" aria-label="Make available">
          <label htmlFor={id + 'f'}>From<input id={id + 'f'} type="date" min={run.from} max={run.to} value={free.from} onChange={e => { setErr(''); setFree({ ...free, from: e.target.value }) }} /></label>
          <label htmlFor={id + 't'}>To<input id={id + 't'} type="date" min={free.from || run.from} max={run.to} value={free.to} onChange={e => { setErr(''); setFree({ ...free, to: e.target.value }) }} /></label>
          <button type="button" className="ab ab-primary" disabled={busy} onClick={() => void confirmFree(run)}>{busy ? 'Saving…' : 'Yes, make available'}</button>
          <button type="button" className="ab" disabled={busy} onClick={() => setFree(null)}>Keep blocked</button>
          <p>Guests can book these dates on the website at once. Bookings are not changed.</p>
          {err && <p role="alert" className="bad">{err}</p>}
        </div>}
      </li>
    })}</ul>
    {platform && <PlatformDialog start={{ propertyId: platform.p.id, room: platform.room, checkIn: platform.from, checkOut: nextDay(platform.to) }} properties={properties} replacesBlock onClose={() => setPlatform(null)} onSaved={async saved => {
      // the booking takes these nights itself now, so removing it later frees them. In a hotel other rooms may be blocked too: the block stays
      const run = platform, nights = nightsOf(saved.checkIn, saved.checkOut), days = run.days.filter(d => nights.includes(d))
      setPlatform(null); onChanged()
      if (isHotelStay(run.p) || saved.propertyId !== run.p.id || !days.length) return
      const bad = await makeFree(run.p, run.room, days)
      setDone(bad ? `The booking is saved, but its dates are also still blocked by hand: ${bad}` : '')
    }} />}
  </>
}

const CSS = `
.bld{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.bld li{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:12px 16px;border:1px solid #ece4d6;border-left:5px solid #9aa5a0;border-radius:14px;background:#fff}
.bld-main{flex:1 1 240px;min-width:0}.bld-main>b{display:block;font-size:15px}.bld-main>span{font-size:13px;color:#6b5e4b;overflow-wrap:anywhere}.bld-main strong{color:#2b2b2b}
.bld-acts{display:flex;flex-wrap:wrap;gap:8px}
.bld-free{flex-basis:100%;display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;padding-top:12px;border-top:1px solid #ece4d6}
.bld-free label{display:grid;gap:4px;font-size:13px;font-weight:600;color:#3b3328}
.bld-free input{height:44px;box-sizing:border-box;padding:0 10px;border:1px solid #e4dccf;border-radius:10px;background:#fff;font:inherit;font-size:16px;font-weight:400}
.bld-free p{flex-basis:100%;margin:0;font-size:13.5px;color:#6b5e4b}.bld-free p.bad{color:#a12622;font-weight:600}
.bld-ok{margin:0 0 10px;font-size:14px;font-weight:600;color:#1f3d2b}
@media (max-width:640px){.bld li{padding:12px}.bld-acts{width:100%}.bld-acts .ab{flex:1 1 100%}.bld-free label{flex:1 1 120px;min-width:0}.bld-free input{width:100%;min-width:0}.bld-free .ab{flex:1 1 100%}}
`
