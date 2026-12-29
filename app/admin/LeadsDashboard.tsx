'use client'
// Admin → Leads → Dashboard: totals, sources, sales executives and campaigns for a period.
import { useCallback, useEffect, useState } from 'react'
import { addDays, localToday } from '@/lib/stayDates'
import { Skeleton } from '../components/Placeholder'
import { ACCENT, api, card, input, Notice, Tile, TRACK, type ApiResult } from './BackendPanels'
import { BASE, type Options, type Queues, type Source } from './leads'

type Num = Record<'total' | 'new' | 'interested' | 'notInterested' | 'hot' | 'warm' | 'cold' | 'visits' | 'converted' | 'lost' | 'open', number>
type Report = { total: Num & { followUps: number; pending: number }; queues: Queues; sources: (Num & { source: Source })[]; people: (Num & { name: string; followUps: number })[]; campaigns: (Num & { campaign: string; source: Source })[] }
const PERIODS = [['all', 'All time'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['own', 'Choose dates']] as const
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '–')

/** one measure for a few names: thin bars from one baseline, the number beside each */
function Bars({ title, rows }: { title: string; rows: { label: string; value: number; text: string; hint: string }[] }) {
  const max = Math.max(...rows.map(r => r.value), 0)
  return (
    <section style={card} className="lb"><h2>{title}</h2>
      {rows.map(r => <div key={r.label} className="lb-row" title={r.hint}><span>{r.label}</span><i aria-hidden="true"><b style={{ width: max ? `${(r.value / max) * 100}%` : 0 }} /></i><strong>{r.text}</strong></div>)}
    </section>
  )
}

export default function LeadsDashboard({ options, version, onSource, onFollowUps }: { options: Options; version: number; onSource: (s: Source) => void; onFollowUps: (v: keyof Queues) => void }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('all'), [own, setOwn] = useState({ from: addDays(localToday(), -30), to: localToday() }), [res, setRes] = useState<ApiResult<Report> | null>(null)
  const today = localToday(), range = period === 'own' ? own : period === 'all' ? { from: '', to: '' } : { from: period === 'month' ? `${today.slice(0, 8)}01` : addDays(today, 1 - Number(period)), to: today }
  const url = `${BASE}/report?${new URLSearchParams(range)}`
  const load = useCallback(() => { let live = true; api<Report>(url).then(r => { if (live) setRes(r) }); return () => { live = false } }, [url])
  useEffect(() => load(), [load, version])
  const name = (s: Source) => options.sections[s].label
  const d = res?.ok ? res.data : null, t = d?.total
  return (
    <>
      <div className="ld-filters">
        <select style={input} aria-label="Period" value={period} onChange={e => setPeriod(e.target.value as typeof period)}>{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {period === 'own' && (['from', 'to'] as const).map(k => <input key={k} style={input} type="date" aria-label={k === 'from' ? 'From' : 'To'} value={own[k]} onChange={e => setOwn(o => ({ ...o, [k]: e.target.value }))} />)}
        <span className="ld-hint">Leads are counted by the date they came in.</span>
      </div>
      {!res ? <Skeleton /> : !res.ok ? <Notice {...res} onRetry={load} /> : d && t && <>
        <div className="ld-tiles">
          <Tile label="Total Leads Generated" value={t.total} sub={`${t.open} still open`} />
          <Tile label="New Leads" value={t.new} sub="Not contacted yet" />
          <Tile label="Total Conversions" value={t.converted} sub={`${pct(t.converted, t.total)} of all leads`} />
          <Tile label="Lost Leads" value={t.lost} sub="With budget, matching and invalid leads" />
          <Tile label="Interested" value={t.interested} sub="With visits, negotiation, converted" />
          <Tile label="Not Interested" value={t.notInterested} sub={`${pct(t.notInterested, t.total)} of all leads`} />
          <Tile label="Hot / Warm / Cold" value={`${t.hot} / ${t.warm} / ${t.cold}`} sub="By lead priority" />
          <Tile label="Site Visits Scheduled" value={t.visits} sub="Leads that got to a visit" />
          <Tile label="Follow-Ups Completed" value={t.followUps} sub="Done in this period" />
          <Tile label="Pending Follow-Ups" value={t.pending} sub={`${d.queues.overdue} overdue, ${d.queues.today} today`} onClick={() => onFollowUps(d.queues.overdue ? 'overdue' : 'today')} />
        </div>
        <div className="ld-two">
          <Bars title="Leads by Source" rows={d.sources.map(s => ({ label: name(s.source), value: s.total, text: String(s.total), hint: `${name(s.source)}: ${s.total} leads, ${s.open} open` }))} />
          <Bars title="Conversion Rate by Lead Source" rows={d.sources.map(s => ({ label: name(s.source), value: s.total ? s.converted / s.total : 0, text: pct(s.converted, s.total), hint: `${name(s.source)}: ${s.converted} of ${s.total} leads converted` }))} />
        </div>
        <Table title="All numbers by source" head="Source" empty="" rows={d.sources.map(s => ({ key: s.source, name: <button type="button" className="ld-link" onClick={() => onSource(s.source)}>{name(s.source)}</button>, ...s }))} />
        <Table title="Sales Executive Performance" head="Sales executive" followUps empty="No leads in this period." rows={d.people.map(p => ({ key: p.name, ...p, name: p.name || 'Not assigned' }))} />
        <Table title="Campaign-Wise Lead Performance" head="Campaign" empty="No lead of this period has a campaign name yet." rows={d.campaigns.map(c => ({ key: c.campaign + c.source, ...c, name: <>{c.campaign}<small>{name(c.source)}</small></> }))} />
      </>}
    </>
  )
}

function Table({ title, head, rows, empty, followUps }: { title: string; head: string; empty: string; followUps?: boolean; rows: (Num & { key: string; name: React.ReactNode; followUps?: number })[] }) {
  return (
    <section style={{ ...card, marginTop: 16 }} className="lb"><h2>{title}</h2>
      {!rows.length ? <p className="ld-hint">{empty}</p> : <div className="ld-scrollx" tabIndex={0} role="group" aria-label={title}><table><thead><tr><th scope="col">{head}</th>{['Leads', 'Open', 'Hot', 'Interested', ...(followUps ? ['Follow-ups'] : []), 'Visits', 'Converted', 'Lost', 'Conversion'].map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.key}><th scope="row">{r.name}</th><td>{r.total}</td><td>{r.open}</td><td>{r.hot}</td><td>{r.interested}</td>{followUps && <td>{r.followUps}</td>}<td>{r.visits}</td><td>{r.converted}</td><td>{r.lost}</td><td><b>{pct(r.converted, r.total)}</b></td></tr>)}</tbody></table></div>}
    </section>
  )
}

export const DASH_CSS = `
.ld-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:12px}
.ld-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:16px;margin-top:16px}
.lb h2{margin:0 0 14px;font-size:17px;color:#1f3d2b}
.lb-row{display:grid;grid-template-columns:minmax(0,170px) 1fr 52px;align-items:center;gap:12px;min-height:36px;font-size:14px}.lb-row:hover i{background:${TRACK}}
.lb-row i{display:block;height:14px;border-radius:0 4px 4px 0}.lb-row i b{display:block;height:100%;background:${ACCENT};border-radius:0 4px 4px 0!important}.lb-row strong{text-align:right;font-variant-numeric:tabular-nums}
.ld-scrollx{overflow-x:auto}.lb table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.lb :is(th,td){padding:10px 8px;text-align:right;border-bottom:1px solid #f0e9dc;white-space:nowrap}.lb thead th{font-size:13px;font-weight:600;color:#6b5e4b}
.lb :is(th,td):first-child{text-align:left;padding-left:0;white-space:normal;min-width:140px;overflow-wrap:anywhere}.lb tbody th{font-weight:600}.lb tbody tr:last-child>*{border-bottom:0}.lb th small{display:block;font-weight:400;font-size:13px;color:#6b5e4b}
.ld-link{padding:4px 0;border:0;background:none;font:inherit;font-weight:600;color:#1f5f35;text-decoration:underline;text-underline-offset:3px;cursor:pointer;text-align:left}
@media (max-width:480px){.ld-tiles{grid-template-columns:1fr 1fr}.lb-row{grid-template-columns:minmax(0,120px) 1fr 48px}}
`
