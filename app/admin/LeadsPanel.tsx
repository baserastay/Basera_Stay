'use client'
// Leads tab: dashboard, follow-ups, and one section per lead source with its own categories.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PropertyItem } from '@/lib/types'
import { localToday } from '@/lib/stayDates'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { api, Badge, card, center, fmt, fmtDay, G, input, Notice, Pager, useDebounced, type ApiResult } from './BackendPanels'
import { CSS as TILES_CSS } from './BookingsHome'
import { ask, askText, tell } from './askDialog'
import LeadImport from './LeadImport'
import { FollowUpForm, LeadDetails, LeadForm } from './LeadForms'
import LeadsDashboard, { DASH_CSS } from './LeadsDashboard'
import { BASE, dueWord, PRIORITIES, PRIORITY_TONE, QUEUES, SOURCES, stageTone, waLink, WAITING, type Lead, type Options, type Queues, type Source } from './leads'

/** follow-ups that are due today or late, for the menu */
export function useDueLeads(on: boolean) {
  const [n, setN] = useState(0)
  useEffect(() => { let live = true; if (on) api<Queues>(`${BASE}/queues`).then(r => { if (live && r.ok) setN(r.data.today + r.data.overdue) }); return () => { live = false } }, [on])
  return [n, setN] as const
}

type View = 'dashboard' | 'followups' | Source
type Dialog = { kind: 'new' | 'import'; source: Source } | { kind: 'details' | 'edit' | 'follow'; lead: Lead }
type Visit = { id: string; pages: string[]; clicked: '' | 'call' | 'whatsapp' | 'contact'; source: string; campaign: string; createdAt: string }

export default function LeadsPanel({ properties, onDue }: { properties: PropertyItem[]; onDue: (n: number) => void }) {
  const [options, setOptions] = useState<ApiResult<Options> | null>(null), [queues, setQueues] = useState<Queues | null>(null)
  const [view, setView] = useState<View>('dashboard'), [queue, setQueue] = useState<keyof Queues>('today'), [dialog, setDialog] = useState<Dialog | null>(null), [version, setVersion] = useState(0), [busy, setBusy] = useState(false)
  const loadOptions = useCallback(() => { api<Options>(`${BASE}/options`).then(setOptions) }, [])
  useEffect(() => { loadOptions() }, [loadOptions, version])
  // also when another section or list is opened: new leads come in from the website meanwhile
  useEffect(() => { api<Queues>(`${BASE}/queues`).then(r => { if (r.ok) { setQueues(r.data); onDue(r.data.today + r.data.overdue) } }) }, [view, queue, version, onDue])
  const changed = useCallback(() => setVersion(v => v + 1), [])
  if (!options) return <Skeleton />
  if (!options.ok) return <Notice {...options} onRetry={loadOptions} />
  const o = options.data, close = () => setDialog(null), names = properties.map(p => p.title).filter(Boolean)
  const remove = async (l: Lead) => {
    if (!(await ask({ title: 'Delete this lead?', rows: [['Name', l.name]], text: 'The lead and its whole follow-up history are deleted. This cannot be undone.', yes: 'Delete', no: 'Keep', danger: true }))) return
    const r = await api(`${BASE}/${l.id}`, { method: 'DELETE' })
    if (!r.ok) return tell('That did not work', r.error)
    close(); changed()
  }
  const old = async () => { setBusy(true); const r = await api<{ added: number }>(`${BASE}/from-enquiries`, { method: 'POST', body: '{}' }); setBusy(false); if (!r.ok) return tell('That did not work', r.error); changed() }
  const due = queues ? queues.today + queues.overdue : 0
  const tabs: [View, string][] = [['dashboard', 'Dashboard'], ['followups', `Follow-Ups${due ? ` (${due})` : ''}`], ...SOURCES.map(s => [s, o.sections[s].label] as [View, string])]
  return (
    <div className="bh ld">
      <style dangerouslySetInnerHTML={{ __html: TILES_CSS + CSS + DASH_CSS }} />
      <h1 style={{ margin: '0 0 16px', fontSize: 26, color: G }}>Leads</h1>
      <div className="bh-main ld-main" role="group" aria-label="Lead sections">{tabs.map(([k, l]) => <button key={k} type="button" ref={view === k ? center : undefined} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {o.oldEnquiries > 0 && (view === 'google' || view === 'dashboard') && <div className="ld-old"><span><b>{o.oldEnquiries} earlier website {o.oldEnquiries === 1 ? 'enquiry is' : 'enquiries are'} not in the leads yet.</b> New ones are added by themselves.</span><button type="button" className="ab" disabled={busy} onClick={old}>Add them to the leads</button></div>}
      {view === 'dashboard' && <LeadsDashboard options={o} version={version} onSource={setView} onFollowUps={q => { setQueue(q); setView('followups') }} />}
      {view === 'followups' && <>
        <div role="group" aria-label="Follow-up lists" className="bh-tiles ld-queues">{QUEUES.map(([k, l, hint]) => <button key={k} type="button" className="bh-tile" aria-pressed={queue === k} style={{ borderTopColor: k === 'overdue' || k === 'hot' ? '#b42318' : '#c9a24a' }} onClick={() => setQueue(k)}><b>{queues ? queues[k] : '…'}</b><span className="bh-n">{l}</span><span className="bh-next">{hint}</span></button>)}</div>
        <LeadList key={queue} options={o} filter={`view=${queue}`} version={version} onOpen={setDialog} onChanged={changed} showSource empty={queue === 'overdue' ? 'Nothing is overdue.' : queue === 'none' ? 'Every open lead has a next date.' : 'No leads in this list right now.'} />
      </>}
      {SOURCES.includes(view as Source) && <SectionView key={view} source={view as Source} options={o} version={version} onOpen={setDialog} onChanged={changed} />}
      {dialog?.kind === 'new' && <LeadForm source={dialog.source} options={o} properties={names} onClose={close} onSaved={() => { close(); changed() }} />}
      {dialog?.kind === 'edit' && <LeadForm lead={dialog.lead} source={dialog.lead.source} options={o} properties={names} onClose={close} onSaved={lead => { setDialog({ kind: 'details', lead }); changed() }} />}
      {dialog?.kind === 'follow' && <FollowUpForm lead={dialog.lead} options={o} onClose={close} onSaved={() => { close(); changed() }} />}
      {dialog?.kind === 'details' && <LeadDetails lead={dialog.lead} options={o} onClose={close} onEdit={() => setDialog({ kind: 'edit', lead: dialog.lead })} onFollowUp={() => setDialog({ kind: 'follow', lead: dialog.lead })} onDelete={() => remove(dialog.lead)} />}
      {dialog?.kind === 'import' && <LeadImport source={dialog.source} options={o} onClose={close} onDone={changed} />}
    </div>
  )
}

function SectionView({ source, options, version, onOpen, onChanged }: { source: Source; options: Options; version: number; onOpen: (d: Dialog) => void; onChanged: () => void }) {
  const S = options.sections[source], [cat, setCat] = useState(''), [sum, setSum] = useState<{ counts: Record<string, number>; visitors: Record<string, number> | null } | null>(null)
  useEffect(() => { let live = true; api<NonNullable<typeof sum>>(`${BASE}/summary?source=${source}`).then(r => { if (live && r.ok) setSum(r.data) }); return () => { live = false } }, [source, version])
  const visitor = source === 'google' && options.visitors.some(v => v.key === cat)
  const groups = Array.from(new Set([...S.tags, ...S.mixes].map(t => t.group)))
  const chip = (key: string, label: string, n?: number) => <button key={key} type="button" aria-pressed={cat === key} onClick={() => setCat(key)}>{label} <b>{sum ? n ?? 0 : '…'}</b></button>
  const row = (title: string, chips: React.ReactNode) => <div key={title} className="ld-cats" role="group" aria-label={title}><h2>{title}</h2><div>{chips}</div></div>
  return (
    <>
      <div className="ld-acts"><button type="button" className="ab ab-primary" onClick={() => onOpen({ kind: 'new', source })}>+ Add lead</button><button type="button" className="ab" onClick={() => onOpen({ kind: 'import', source })}>Import a file</button></div>
      {row('Lead status', <>{chip('', 'All leads', sum?.counts.all)}{S.steps.map(s => chip(s.key, s.label, sum?.counts[s.key]))}</>)}
      {groups.map(g => row(g, [...S.mixes, ...S.tags].filter(t => t.group === g).map(t => chip(t.key, t.label, sum?.counts[t.key]))))}
      {source === 'google' && row('Website Visitors', options.visitors.map(v => chip(v.key, v.label, sum?.visitors?.[v.key])))}
      {visitor ? <Visits category={cat} version={version} /> : <LeadList key={cat} options={options} filter={`source=${source}${cat && `&category=${cat}`}`} version={version} onOpen={onOpen} onChanged={onChanged} empty={cat ? 'No leads in this category.' : 'No leads yet. Add one, or import a file.'} />}
    </>
  )
}

function LeadList({ options, filter, version, onOpen, onChanged, empty, showSource }: { options: Options; filter: string; version: number; onOpen: (d: Dialog) => void; onChanged: () => void; empty: string; showSource?: boolean }) {
  const [q, setQ] = useState(''), search = useDebounced(q), [f, setF] = useState({ priority: '', assignedTo: '', campaign: '' }), [page, setPage] = useState(1), [res, setRes] = useState<ApiResult<Lead[]> | null>(null), [busy, setBusy] = useState(''), latest = useRef(0)
  const load = useCallback(() => {
    const p = new URLSearchParams(filter), n = ++latest.current
    p.set('page', String(page)); if (search.trim()) p.set('search', search.trim())
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v)
    api<Lead[]>(`${BASE}?${p}`).then(r => { if (n !== latest.current) return; if (r.ok && !r.data.length && page > 1) setPage(x => x - 1); else setRes(r) })
  }, [filter, page, search, f])
  useEffect(() => { load() }, [load, version])
  useEffect(() => { setPage(1) }, [search, f])
  const move = async (l: Lead, category: string) => {
    const step = options.sections[l.source].steps.find(s => s.key === category)!
    let lostReason: string | null | undefined
    if (step.stage === 'lost' && !step.reason) { lostReason = await askText({ title: 'Why was this lead lost?', rows: [['Lead', l.name]], yes: 'Save', input: { label: 'Reason for lost lead', check: v => (v.trim() ? '' : 'Write the reason') } }); if (lostReason === null) return }
    setBusy(l.id)
    const r = await api<Lead>(`${BASE}/${l.id}`, { method: 'PATCH', body: JSON.stringify({ category, ...(lostReason && { lostReason }) }) })
    setBusy('')
    if (!r.ok) return tell('That did not work', r.error)
    onChanged()
  }
  const today = localToday(), filtered = !!search || Object.values(f).some(Boolean)
  const pick = (k: keyof typeof f, label: string, list: [string, string][]) => <select style={input} aria-label={label} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}><option value="">{label}: all</option>{list.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  return (
    <>
      <div className="ld-filters">
        <input style={{ ...input, flex: '1 1 220px' }} type="search" aria-label="Search leads" placeholder="Search name, number, email, property…" value={q} onChange={e => setQ(e.target.value)} />
        {pick('priority', 'Priority', PRIORITIES)}{pick('assignedTo', 'Sales executive', [['-', 'Not assigned'], ...options.executives.map(x => [x, x] as [string, string])])}{options.campaigns.length > 0 && pick('campaign', 'Campaign', options.campaigns.map(x => [x, x]))}
      </div>
      {!res ? <Skeleton /> : !res.ok ? <Notice {...res} onRetry={load} /> : !res.data.length ? <EmptyState icon="📇" title={filtered ? 'No leads match your filters.' : empty}>{filtered && <button type="button" className="ab" onClick={() => { setQ(''); setF({ priority: '', assignedTo: '', campaign: '' }) }}>Clear filters</button>}</EmptyState>
        : <div style={{ display: 'grid', gap: 12 }}>{res.data.map(l => {
          const S = options.sections[l.source], wa = waLink(l), open = !options.closed.includes(l.stage), late = open && !!l.nextFollowUp && l.nextFollowUp < today
          return (
            <article key={l.id} aria-label={`Lead ${l.name}`} style={{ ...card, opacity: busy === l.id ? 0.6 : 1 }} className="ld-card">
              <div className="ld-top"><button type="button" className="ld-link" onClick={() => onOpen({ kind: 'details', lead: l })}>{l.name}</button><Badge text={PRIORITIES.find(p => p[0] === l.priority)![1]} tone={PRIORITY_TONE[l.priority]} />{showSource && <Badge text={`${S.label}: ${S.steps.find(s => s.key === l.category)?.label ?? l.category}`} tone={stageTone(l.stage)} />}{l.tags.map(t => <Badge key={t} text={S.tags.find(x => x.key === t)?.label ?? t} tone="gray" />)}
                <span className={late ? 'ld-due late' : 'ld-due'}>{!open ? (l.stage === 'converted' ? 'Converted' : 'Closed') : !l.nextFollowUp ? 'No follow-up date' : `${late ? 'Overdue' : 'Follow-up'}: ${dueWord(l.nextFollowUp) || fmtDay(l.nextFollowUp)}`}</span></div>
              <p className="ld-reach">{l.phone && <a href={`tel:${l.phone}`}>Call {l.phone}</a>}{wa && <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}{l.email && <a href={`mailto:${l.email}`}>{l.email}</a>}</p>
              <p className="ld-facts">{[l.property, l.budget && `Budget ${l.budget}`, l.location, l.campaign && `Campaign ${l.campaign}`, l.assignedTo && `With ${l.assignedTo}`, l.waitingFor && `Waiting for: ${WAITING.find(w => w[0] === l.waitingFor)![1]}`, l.lostReason && `Reason: ${l.lostReason}`, `Came in ${fmtDay(l.leadDate)}`].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</p>
              {(l.lastNote || l.requirements) && <p className="ld-last">{l.lastNote || l.requirements}</p>}
              <div className="ld-foot"><button type="button" className="ab ab-primary" disabled={!!busy} onClick={() => onOpen({ kind: 'follow', lead: l })}>Add follow-up</button><button type="button" className="ab" onClick={() => onOpen({ kind: 'details', lead: l })}>Details</button>
                <select style={input} aria-label={`Status of ${l.name}`} disabled={!!busy} value={l.category} onChange={e => move(l, e.target.value)}>{S.steps.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
            </article>)
        })}</div>}
      {res?.ok && <Pager meta={res.meta} onPage={setPage} />}
    </>
  )
}

const CLICK = { '': 'No button clicked', call: 'Clicked the phone number', whatsapp: 'Clicked WhatsApp', contact: 'Opened the contact page' }
const pageName = (p: string) => p.split('/').pop()!.replace(/-/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase())
function Visits({ category, version }: { category: string; version: number }) {
  const [at, setAt] = useState({ category, page: 1 }), page = at.category === category ? at.page : 1, [res, setRes] = useState<ApiResult<Visit[]> | null>(null), [again, setAgain] = useState(0)
  useEffect(() => { let live = true; api<Visit[]>(`${BASE}/visits?category=${category}&page=${page}`).then(r => { if (live) setRes(r) }); return () => { live = false } }, [category, page, version, again])
  return (
    <>
      <p className="ld-hint" style={{ margin: '0 0 14px' }}>The website does not know who these visitors are, so they cannot be called and are not in the lead totals. It can see that someone clicked call or WhatsApp, but not whether the call or chat took place. To show them ads again, use the audiences in Google Ads. Kept for 90 days.</p>
      {!res ? <Skeleton /> : !res.ok ? <Notice {...res} onRetry={() => setAgain(n => n + 1)} /> : !res.data.length ? <EmptyState icon="👀" title="No visitors in this category yet." /> : <div style={{ display: 'grid', gap: 8 }}>{res.data.map(v => (
        <article key={v.id} style={{ ...card, padding: '14px 18px' }} className="ld-visit"><b>{fmt(v.createdAt)}</b><span>{CLICK[v.clicked]}</span><span>{v.pages.length ? `Viewed ${v.pages.map(pageName).join(', ')}` : 'Viewed no property page'}</span>{(v.source || v.campaign) && <span>From {[v.source, v.campaign].filter(Boolean).join(', ')}</span>}</article>))}</div>}
      {res?.ok && <Pager meta={res.meta} onPage={p => setAt({ category, page: p })} />}
    </>
  )
}

const CSS = `
.ld-main{overflow-x:auto;scrollbar-width:none}.ld-main::-webkit-scrollbar{display:none}.ld-main button{flex:none;white-space:nowrap}
.ld-hint{font-size:14px;color:#6b5e4b;line-height:1.5}
.ld-old{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;margin-bottom:16px;padding:12px 16px;border-radius:12px;background:#dde9f8;color:#1e3a5f;font-size:14px}
.ld-acts{display:flex;gap:8px;margin-bottom:18px}
.ld-cats{margin-bottom:14px}.ld-cats h2{margin:0 0 6px;font-size:14px!important;color:#6b5e4b;font-weight:600}.ld-cats>div{display:flex;flex-wrap:wrap;gap:6px}
.ld-cats button{min-height:36px;padding:5px 12px;border:1px solid #e4dccf;border-radius:10px;background:#fff;color:#3b3328;font:inherit;font-size:14px;text-align:left;cursor:pointer}.ld-cats button b{margin-left:4px;font-variant-numeric:tabular-nums}
.ld-cats button:hover{background:#fdfbf7}.ld-cats button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}.ld-cats button:focus-visible,.ld-link:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
.ld-filters{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:18px 0 16px}.ld-filters select{max-width:100%;min-height:42px}
.ld-queues{margin-bottom:8px}.ld-queues .bh-tile>b{font-size:26px;font-variant-numeric:tabular-nums}.ld-queues .bh-n{margin-top:2px}
.ld-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.ld-top .ld-link{font-size:17px;overflow-wrap:anywhere;min-width:0}
.ld-due{margin-left:auto;font-size:14px;font-weight:600;color:#4a4136}.ld-due.late{color:#a3352a}
.ld-card p{margin:8px 0 0;font-size:14px;overflow-wrap:anywhere}.ld-reach,.ld-facts{display:flex;flex-wrap:wrap;gap:4px 18px}.ld-reach a{padding:4px 0;color:#1f5f35;font-weight:600}.ld-facts{color:#4a4136}
.ld-card .ld-last{padding:8px 12px;border-radius:10px;background:#faf7f2;white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.ld-foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.ld-foot select{margin-left:auto;max-width:100%;text-overflow:ellipsis}
.ld-visit{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:14px;overflow-wrap:anywhere}
@media (max-width:640px){.ld-due{margin-left:0;flex-basis:100%}.ld-foot select{margin-left:0;flex:1 1 100%}.ld-filters select{flex:1 1 45%}.ld-queues{grid-template-columns:1fr 1fr}.ld-cats button{min-height:42px}}
`
