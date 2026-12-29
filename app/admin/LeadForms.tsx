'use client'
// Admin → Leads: the three popups — a new / changed lead, a follow-up, and everything about one lead.
import { useEffect, useId, useRef, useState } from 'react'
import { addDays, localToday } from '@/lib/stayDates'
import { api, Badge, fmt, fmtDay } from './BackendPanels'
import { FormDialog } from './FinancePanel'
import { PFD_CSS } from './PlatformDialog'
import { ask } from './askDialog'
import { BASE, CHANNELS, conversionOf, PRIORITIES, PRIORITY_TONE, stageTone, WAITING, waLink, type Lead, type LeadEvent, type Options, type Source } from './leads'

type Common = { options: Options; properties: string[]; onSaved: (l: Lead) => void; onClose: () => void }
const Err = ({ text }: { text: string }) => (text ? <p className="wide pfd-note">{text}</p> : null)
const isClosed = (o: Options, source: Source, category: string) => o.closed.includes(o.sections[source].steps.find(s => s.key === category)?.stage ?? '')
const needsReason = (o: Options, source: Source, category: string) => { const s = o.sections[source].steps.find(x => x.key === category); return s?.stage === 'lost' && !s.reason }

export function LeadForm({ lead, source, options, properties, onSaved, onClose }: Common & { lead?: Lead; source: Source }) {
  const u = useId(), S = options.sections[source]
  const [start] = useState(() => ({
    category: lead?.category ?? 'new', tags: lead?.tags ?? [], name: lead?.name ?? '', phone: lead?.phone ?? '', whatsapp: lead?.whatsapp ?? '', email: lead?.email ?? '', campaign: lead?.campaign ?? '', property: lead?.property ?? '', budget: lead?.budget ?? '', location: lead?.location ?? '',
    requirements: lead?.requirements ?? '', priority: lead?.priority ?? 'warm', assignedTo: lead?.assignedTo ?? '', leadDate: lead?.leadDate ?? localToday(), nextFollowUp: lead ? lead.nextFollowUp : localToday(), visitDate: lead?.visitDate ?? '', waitingFor: lead?.waitingFor ?? '', lostReason: lead?.lostReason ?? '',
  }))
  const [f, setF] = useState(start), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const changed = (Object.keys(f) as (keyof typeof f)[]).filter(k => JSON.stringify(f[k]) !== JSON.stringify(start[k])), closed = isClosed(options, source, f.category)
  const save = async () => {
    if (!f.name.trim()) return setErr('Enter the lead name')
    if (needsReason(options, source, f.category) && !f.lostReason.trim()) return setErr('Write the reason why this lead was lost')
    if (lead && !changed.length) return onClose()
    setBusy(true)
    const send = (more = {}) => (lead ? api<Lead>(`${BASE}/${lead.id}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(changed.map(k => [k, f[k]]))) }) : api<Lead>(BASE, { method: 'POST', body: JSON.stringify({ ...f, source, note, ...more }) }))
    let r = await send()
    if (!r.ok && r.status === 409 && !lead) {
      if (!(await ask({ title: 'This person is a lead already', text: r.error, yes: 'Add anyway', no: 'Go back' }))) return setBusy(false)
      r = await send({ allowTwice: true })
    }
    setBusy(false)
    if (r.ok) onSaved(r.data); else setErr(r.error)
  }
  const field = (k: 'name' | 'phone' | 'whatsapp' | 'email' | 'campaign' | 'property' | 'budget' | 'location' | 'assignedTo', label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <div><label htmlFor={u + k}>{label}</label><input id={u + k} value={f[k]} autoComplete="off" onChange={e => set({ [k]: e.target.value })} {...more} /></div>
  const date = (k: 'leadDate' | 'nextFollowUp' | 'visitDate', label: string, disabled = false) => <div><label htmlFor={u + k}>{label}</label><input id={u + k} type="date" min="2020-01-01" max="2100-12-31" disabled={disabled} value={disabled ? '' : f[k]} onChange={e => set({ [k]: e.target.value })} /></div>
  const groups = Array.from(new Set(S.tags.map(t => t.group)))
  const pick = (key: string, one?: string) => set({ tags: f.tags.includes(key) ? f.tags.filter(t => t !== key) : [...f.tags.filter(t => !one || S.tags.find(x => x.key === t)?.one !== one), key] })
  return (
    <FormDialog title={lead ? `Edit ${lead.name}` : `New lead: ${S.label}`} changed={!!changed.length || !!note} busy={busy} err={err} yes={lead ? 'Save changes' : 'Add lead'} onSave={save} onClose={onClose}>
      <style dangerouslySetInnerHTML={{ __html: FORM_CSS }} />
      {field('name', 'Lead name', { maxLength: 120, autoFocus: !lead })}
      {field('phone', 'Contact number', { type: 'tel', maxLength: 30 })}
      {field('whatsapp', 'WhatsApp number', { type: 'tel', maxLength: 30, placeholder: 'If it is another number' })}
      {field('email', 'Email address', { type: 'email', maxLength: 254 })}
      <div><label htmlFor={u + 'c'}>Lead status</label><select id={u + 'c'} value={f.category} onChange={e => set({ category: e.target.value })}>{S.steps.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
      <div><label htmlFor={u + 'p'}>Lead priority</label><select id={u + 'p'} value={f.priority} onChange={e => set({ priority: e.target.value as Lead['priority'] })}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {['lost', 'not_interested'].includes(S.steps.find(s => s.key === f.category)?.stage ?? '') && <div className="wide"><label htmlFor={u + 'r'}>Reason for lost lead</label><input id={u + 'r'} maxLength={300} value={f.lostReason} onChange={e => set({ lostReason: e.target.value })} /></div>}
      {groups.map(g => <fieldset key={g} className="wide ld-pick"><legend>{g}</legend>{S.tags.filter(t => t.group === g).map(t => <button key={t.key} type="button" aria-pressed={f.tags.includes(t.key)} onClick={() => pick(t.key, t.one)}>{t.label}</button>)}</fieldset>)}
      {field('campaign', 'Campaign name', { list: u + 'lc', maxLength: 120 })}
      {field('assignedTo', 'Assigned sales executive', { list: u + 'le', maxLength: 80 })}
      {field('property', 'Property / farmhouse of interest', { list: u + 'lp', maxLength: 200 })}
      {field('budget', 'Customer budget', { maxLength: 80, placeholder: 'e.g. ₹25,000 a night' })}
      {field('location', 'Location preference', { maxLength: 150 })}
      {date('leadDate', 'Date of lead generation')}
      {date('nextFollowUp', closed ? 'Next follow-up (closed lead: none)' : 'Next follow-up date', closed)}
      {date('visitDate', 'Site visit date')}
      <div className="wide"><label htmlFor={u + 'q'}>Customer requirements</label><textarea id={u + 'q'} rows={3} maxLength={3000} value={f.requirements} onChange={e => set({ requirements: e.target.value })} /></div>
      {!lead && <div className="wide"><label htmlFor={u + 'n'}>First note (call or WhatsApp)</label><textarea id={u + 'n'} rows={2} maxLength={3000} value={note} onChange={e => setNote(e.target.value)} /></div>}
      <datalist id={u + 'lc'}>{options.campaigns.map(x => <option key={x} value={x} />)}</datalist><datalist id={u + 'le'}>{options.executives.map(x => <option key={x} value={x} />)}</datalist><datalist id={u + 'lp'}>{properties.map(x => <option key={x} value={x} />)}</datalist>
    </FormDialog>
  )
}

export function FollowUpForm({ lead, options, onSaved, onClose }: Omit<Common, 'properties'> & { lead: Lead }) {
  const u = useId(), S = options.sections[lead.source], today = localToday()
  const [start] = useState({ channel: 'call', note: '', category: lead.category, priority: lead.priority, nextFollowUp: '', waitingFor: lead.waitingFor as string, visitDate: lead.visitDate, lostReason: '' })
  const [f, setF] = useState(start), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const closed = isClosed(options, lead.source, f.category), stage = S.steps.find(s => s.key === f.category)?.stage
  const save = async () => {
    if (!f.note.trim()) return setErr('Write what was said')
    if (needsReason(options, lead.source, f.category) && !f.lostReason.trim() && f.category !== lead.category) return setErr('Write the reason why this lead was lost')
    if (!closed && !f.nextFollowUp) return setErr('Choose the next follow-up date, or close the lead (converted, not interested or lost)')
    setBusy(true)
    const { category, priority, ...rest } = f
    const r = await api<Lead>(`${BASE}/${lead.id}/follow-ups`, { method: 'POST', body: JSON.stringify({ ...rest, ...(category !== lead.category && { category }), ...(priority !== lead.priority && { priority }), nextFollowUp: closed ? '' : f.nextFollowUp }) })
    setBusy(false)
    if (r.ok) onSaved(r.data); else setErr(r.error)
  }
  return (
    <FormDialog title={`Follow-up: ${lead.name}`} changed={JSON.stringify(f) !== JSON.stringify(start)} busy={busy} err={err} yes="Save follow-up" onSave={save} onClose={onClose}>
      <style dangerouslySetInnerHTML={{ __html: FORM_CSS }} />
      <fieldset className="wide ld-pick"><legend>How</legend>{CHANNELS.map(([k, l]) => <button key={k} type="button" aria-pressed={f.channel === k} onClick={() => set({ channel: k })}>{l}</button>)}</fieldset>
      <div className="wide"><label htmlFor={u + 'n'}>What was said</label><textarea id={u + 'n'} rows={4} autoFocus maxLength={3000} value={f.note} onChange={e => set({ note: e.target.value })} /></div>
      <div><label htmlFor={u + 'c'}>Lead status now</label><select id={u + 'c'} value={f.category} onChange={e => set({ category: e.target.value })}>{S.steps.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
      <div><label htmlFor={u + 'p'}>Lead priority</label><select id={u + 'p'} value={f.priority} onChange={e => set({ priority: e.target.value as Lead['priority'] })}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {['lost', 'not_interested'].includes(stage ?? '') && <div className="wide"><label htmlFor={u + 'r'}>Reason for lost lead</label><input id={u + 'r'} maxLength={300} value={f.lostReason} onChange={e => set({ lostReason: e.target.value })} /></div>}
      {stage === 'site_visit' && <div className="wide"><label htmlFor={u + 'v'}>Site visit date</label><input id={u + 'v'} type="date" max="2100-12-31" value={f.visitDate} onChange={e => set({ visitDate: e.target.value })} /></div>}
      {!closed ? <>
        <div className="wide"><label htmlFor={u + 'd'}>Next follow-up date</label><div className="ld-dates"><input id={u + 'd'} type="date" min={today} max="2100-12-31" value={f.nextFollowUp} onChange={e => set({ nextFollowUp: e.target.value })} />{([['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7], ['In a month', 30]] as const).map(([l, n]) => <button key={n} type="button" className="ab" aria-pressed={f.nextFollowUp === addDays(today, n)} onClick={() => set({ nextFollowUp: addDays(today, n) })}>{l}</button>)}</div></div>
        <div className="wide"><label htmlFor={u + 'w'}>Who are we waiting for?</label><select id={u + 'w'} value={f.waitingFor} onChange={e => set({ waitingFor: e.target.value })}>{WAITING.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </> : <Err text="The lead is closed with this, so it needs no next date." />}
    </FormDialog>
  )
}

const KIND = { created: 'Lead added', follow_up: 'Follow-up', change: 'Status changed', assigned: 'Assigned', enquiry: 'Sent the website form again' } as const
export function LeadDetails({ lead, options, onEdit, onFollowUp, onDelete, onClose }: { lead: Lead; options: Options; onEdit: () => void; onFollowUp: () => void; onDelete: () => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), uid = useId(), S = options.sections[lead.source]
  const [events, setEvents] = useState<LeadEvent[] | null>(null), [err, setErr] = useState('')
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal() }, [])
  useEffect(() => { let live = true; api<Lead & { events: LeadEvent[] }>(`${BASE}/${lead.id}`).then(r => { if (live) { if (r.ok) setEvents(r.data.events); else setErr(r.error) } }); return () => { live = false } }, [lead])
  const step = (k: string) => S.steps.find(s => s.key === k)?.label ?? k, wa = waLink(lead)
  const facts: [string, React.ReactNode][] = [
    ['Contact number', lead.phone && <a href={`tel:${lead.phone}`}>{lead.phone}</a>], ['WhatsApp number', wa && <a href={wa} target="_blank" rel="noreferrer">{lead.whatsapp || lead.phone}</a>], ['Email address', lead.email && <a href={`mailto:${lead.email}`}>{lead.email}</a>],
    ['Lead source', S.label], ['Campaign name', lead.campaign], ['Property of interest', lead.property], ['Customer budget', lead.budget], ['Location preference', lead.location], ['Assigned sales executive', lead.assignedTo],
    ['Date of lead generation', fmtDay(lead.leadDate)], ['Last follow-up', fmtDay(lead.lastFollowUp)], ['Next follow-up', fmtDay(lead.nextFollowUp)], ['Site visit date', fmtDay(lead.visitDate)], ['Waiting for', lead.waitingFor && WAITING.find(w => w[0] === lead.waitingFor)![1]],
    ['Conversion status', conversionOf(lead) + (lead.convertedAt ? `, ${fmt(lead.convertedAt)}` : '')], ['Reason for lost lead', lead.lostReason], ['Customer requirements', lead.requirements],
  ]
  return (
    <dialog ref={box} className="pfd ld-det" aria-labelledby={uid} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <style dangerouslySetInnerHTML={{ __html: PFD_CSS + FORM_CSS }} />
      <div className="ld-in">
        <div className="pfd-head"><h2 id={uid}>{lead.name}</h2><button type="button" className="pfd-x" aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="ld-scroll">
          <div className="ld-badges"><Badge text={step(lead.category)} tone={stageTone(lead.stage)} /><Badge text={PRIORITIES.find(p => p[0] === lead.priority)![1]} tone={PRIORITY_TONE[lead.priority]} />{lead.tags.map(t => <Badge key={t} text={S.tags.find(x => x.key === t)?.label ?? t} tone="gray" />)}</div>
          <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="ld-none">Not filled in</span>}</dd></div>)}</dl>
          <h3>Follow-up history and notes</h3>
          {err ? <p role="alert">{err}</p> : !events ? <p>Loading…</p> : <ol>{events.map(e => (
            <li key={e.id}><b>{KIND[e.kind]}{e.channel && ` · ${CHANNELS.find(c => c[0] === e.channel)?.[1]}`}</b><small>{fmt(e.at)}{e.by && ` · ${e.by}`}</small>
              {e.kind === 'assigned' ? <p>{e.from || 'Nobody'} → {e.to || 'Nobody'}</p> : e.from && e.to && <p>{step(e.from)} → {step(e.to)}</p>}{e.note && <p className="ld-note">{e.note}</p>}</li>))}</ol>}
        </div>
        <div className="pfd-foot"><button type="button" className="ld-del" onClick={onDelete}>Delete</button><button type="button" onClick={onEdit}>Edit</button><button type="button" className="go" onClick={onFollowUp}>Add follow-up</button></div>
      </div>
    </dialog>
  )
}

export const FORM_CSS = `
.pfd textarea{width:100%;padding:10px 12px;border:1px solid #cfc4b0;border-radius:10px;font:inherit;font-size:16px;line-height:1.5;background:#fffdf9;color:inherit;resize:vertical}
.pfd textarea:focus-visible{outline:3px solid #c9a24a;outline-offset:1px}.pfd input:disabled{opacity:.55}
.ld-pick{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;border:0}.ld-pick legend{padding:0;margin-bottom:6px;font-size:13px;font-weight:600;color:#3f3526}
.ld-pick button{min-height:40px;padding:0 14px;border:1px solid #d9cdb8;border-radius:10px;background:#fff;color:#3b3328;font:inherit;font-size:14px;cursor:pointer}
.ld-pick button[aria-pressed=true],.ld-dates .ab[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.ld-dates{display:flex;flex-wrap:wrap;gap:8px}.ld-dates input{flex:1 1 170px;width:auto!important}.ld-dates .ab{height:44px}
.ld-det{width:min(760px,calc(100vw - 24px))}.ld-in{display:flex;flex-direction:column;max-height:calc(100dvh - 24px)}.ld-in .pfd-head h2{overflow-wrap:anywhere;min-width:0}
.ld-scroll{padding:20px 24px;overflow:auto}.ld-badges{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px}
.ld-det dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:14px 20px;margin:0}.ld-det dl>div:last-child{grid-column:1/-1}
.ld-det dt{font-size:13px;color:#6b5e4b}.ld-det dd{margin:2px 0 0;font-size:15px;font-weight:600;overflow-wrap:anywhere;white-space:pre-wrap}.ld-det dd a{color:#1f5f35}.ld-none{font-weight:400;color:#6b5e4b}
.ld-det h3{margin:26px 0 10px;font-size:16px;color:#1f3d2b}.ld-det ol{list-style:none;margin:0;padding:0;display:grid;gap:14px}
.ld-det li{padding-left:14px;border-left:3px solid #e4dccf;font-size:14px}.ld-det li small{display:block;font-size:13px;color:#6b5e4b}.ld-det li p{margin:4px 0 0;overflow-wrap:anywhere}.ld-note{white-space:pre-wrap}
.pfd-foot .ld-del{margin-right:auto;color:#a3352a}
@media (max-width:480px){.ld-scroll{padding:16px}}
`
