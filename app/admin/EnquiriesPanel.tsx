'use client'
// Enquiries tab: every enquiry, or one property's, split into read and unread.
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { EmptyState, Skeleton } from '../components/Placeholder'
import type { PropertyItem } from '@/lib/types'
import { api, Badge, card, fmt, fmtDay, G, input, Notice, Pager, STATUS_TONE, useDebounced, type ApiResult } from './BackendPanels'
import { propertyColor } from './BookingCalendar'
import { CSS as TILES_CSS } from './BookingsHome'
import { ask, tell } from './askDialog'
import { isViewer } from '@/lib/viewer'

type Enquiry = {
  id: string; name: string; phone?: string; email?: string; propertyId?: string; propertyTitle?: string
  checkIn?: string; checkOut?: string; guests?: string; message?: string; source: string
  status: 'new' | 'contacted' | 'closed'; adminNote?: string; readAt?: string; createdAt: string
}

// Private note for the team on one enquiry (PATCH … { adminNote }). Shows the saved note; "Add / Edit note" opens a small box.
function EnquiryNote({ e, disabled, onSave }: { e: Enquiry; disabled: boolean; onSave: (note: string) => Promise<boolean> }) {
  const saved = e.adminNote ?? ''
  const [open, setOpen] = useState(false)
  const [t, setT] = useState(saved)
  const [busy, setBusy] = useState(false)
  const id = useId()
  useEffect(() => { if (!open) setT(saved) }, [saved, open])
  const submit = async () => { setBusy(true); const ok = await onSave(t.trim()); setBusy(false); if (ok) setOpen(false) }
  if (!open) return (
    <div style={{ marginTop: 10 }}>
      {saved && (
        <div style={{ background: '#fdf6e3', border: '1px solid #f0e2bd', borderRadius: 10, padding: '8px 12px', fontSize: 14, color: '#4a4136', lineHeight: 1.5 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#8a5a12', marginBottom: 2 }}>📝 Note (only admins see this)</div>
          <div data-note style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{saved}</div>
        </div>
      )}
      <button className="ab ab-ghost" style={{ marginTop: saved ? 6 : 0, paddingLeft: saved ? 10 : 0 }} disabled={disabled} onClick={() => setOpen(true)}>{saved ? 'Edit note' : '+ Add note'}</button>
    </div>
  )
  return (
    <div style={{ marginTop: 10 }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#6b5e4b', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Note <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(only admins see this)</span></label>
      <textarea id={id} autoFocus rows={3} maxLength={2000} value={t} onChange={ev => setT(ev.target.value)} placeholder="e.g. Called on Monday, wants a quote for 20 guests"
        style={{ ...input, display: 'block', width: '100%', boxSizing: 'border-box', resize: 'vertical', lineHeight: 1.5 }} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button className="ab ab-primary" disabled={busy || disabled || t.trim() === saved} onClick={submit}>{busy ? 'Saving…' : 'Save note'}</button>
        <button className="ab" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6b5e4b' }}>{t.length} / 2000</span>
      </div>
    </div>
  )
}

type Count = { propertyId: string; total: number; unread: number } // '' = no property
const OTHER = 'other'
const VIEWS = [['', 'All'], ['no', 'Unread'], ['yes', 'Read']] as const

export default function EnquiriesPanel({ properties }: { properties: PropertyItem[] }) {
  const props = [...properties].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''))
  const [prop, setProp] = useState('') // '' = all properties
  const [read, setRead] = useState<'' | 'no' | 'yes'>('')
  const [counts, setCounts] = useState<Count[] | null>(null)
  const loadCounts = useCallback(() => { api<Count[]>('/api/v1/admin/enquiries/counts').then(r => { if (r.ok) setCounts(r.data) }) }, [])
  useEffect(() => { loadCounts() }, [loadCounts])
  const latest = useRef(0) // only the answer to the newest request is shown
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const [page, setPage] = useState(1)
  const [res, setRes] = useState<ApiResult<Enquiry[]> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: '20' })
    if (status) p.set('status', status)
    if (prop) p.set('property', prop)
    if (read) p.set('read', read)
    if (search.trim()) p.set('search', search.trim())
    const n = ++latest.current
    api<Enquiry[]>(`/api/v1/admin/enquiries?${p}`).then(r => {
      if (n !== latest.current) return
      // the last row of a later page was removed / moved to another status → step back instead of showing an empty page
      if (r.ok && r.data.length === 0 && page > 1) setPage(pg => Math.max(1, pg - 1))
      else setRes(r)
    })
  }, [page, status, search, prop, read])
  useEffect(() => { load() }, [load])
  useEffect(() => { setPage(1) }, [status, search, prop, read])

  /** Changes (null = removes) one enquiry on the screen before the server has answered → undo(). A viewer changes nothing */
  const show = (id: string, to: (e: Enquiry) => Enquiry | null) => {
    if (isViewer() || !res?.ok) return null
    const at = res.data.findIndex(e => e.id === id), old = res.data[at], n = latest.current
    if (!old) return null
    const next = to(old)
    setRes(p => (p?.ok ? { ...p, data: p.data.flatMap(e => (e.id === id ? next ?? [] : e)) } : p))
    return () => {
      if (n !== latest.current) return load() // another list by now
      setRes(p => (p?.ok ? { ...p, data: next ? p.data.map(e => (e.id === id ? old : e)) : [...p.data.slice(0, at), old, ...p.data.slice(at)] } : p))
    }
  }
  const patch = async (id: string, body: Partial<Enquiry> & { read?: boolean }) => {
    setBusy(id)
    // read / status: shown at once, and put back when the server refuses (a note stays in its box until it is really saved)
    const { read: mark, ...rest } = body, undo = body.adminNote === undefined ? show(id, e => ({ ...e, ...rest, ...(mark !== undefined && { readAt: mark ? new Date().toISOString() : undefined }) })) : null
    const r = await api<Enquiry>(`/api/v1/admin/enquiries/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
    setBusy(null)
    if (!r.ok) { undo?.(); tell('That did not work', r.error); return false }
    loadCounts()
    // with a filter on, a row that no longer matches it does not belong in this list → reload it
    if ((status && r.data.status !== status) || (read && !!r.data.readAt !== (read === 'yes'))) load()
    else setRes(prev => (prev && prev.ok ? { ...prev, data: prev.data.map(e => (e.id === id ? r.data : e)) } : prev))
    return true
  }
  const remove = async (e: Enquiry) => {
    if (!(await ask({ title: 'Delete this enquiry?', rows: [['From', e.name]], text: 'This cannot be undone.', yes: 'Delete', no: 'Keep', danger: true }))) return
    const undo = show(e.id, () => null)
    const r = await api(`/api/v1/admin/enquiries/${e.id}`, { method: 'DELETE' })
    if (!r.ok) { undo?.(); return tell('That did not work', r.error) }
    load(); loadCounts()
  }

  const of = (id: string) => counts?.find(c => c.propertyId === (id === OTHER ? '' : id)) ?? { total: 0, unread: 0 }
  const sum = (counts ?? []).reduce((n, c) => ({ total: n.total + c.total, unread: n.unread + c.unread }), { total: 0, unread: 0 })
  const now = prop ? of(prop) : sum, shown = { '': now.total, no: now.unread, yes: now.total - now.unread }
  const propOf = (e: Enquiry) => props.find(p => p.id === e.propertyId)
  const tile = (id: string, code: string, name: string, c: { total: number; unread: number }, color: string) => (
    <button key={id} type="button" className="bh-tile" aria-pressed={prop === id} onClick={() => setProp(id)} style={{ borderTopColor: color }}>
      <b>{code}</b><span className="bh-name">{name}</span>
      <span className="bh-n">{!counts ? '…' : c.unread ? <span className="enq-un">{c.unread} unread</span> : c.total ? 'All read' : 'No enquiries'}</span>
      {c.total > 0 && <span className="bh-next">{c.total - c.unread} read, {c.total} total</span>}
    </button>
  )
  return (
    <div className="bh">
      <style dangerouslySetInnerHTML={{ __html: TILES_CSS + CSS }} />
      <h1 style={{ margin: '0 0 4px', fontSize: 26, color: G }}>Enquiries</h1>
      <p style={{ margin: '0 0 16px', color: '#6b5e4b', fontSize: 14 }}>Messages from the website forms. Choose a property to see only its enquiries. Unread ones come first.</p>
      <div role="group" aria-label="Properties" className="bh-tiles">
        {tile('', 'All properties', 'Every enquiry', sum, '#c9a24a')}
        {props.map(p => tile(p.id, p.code ?? '', p.title, of(p.id), propertyColor(properties, p.id)))}
        {of(OTHER).total > 0 && tile(OTHER, 'Other', 'General messages, deleted properties', of(OTHER), '#8d8577')}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <div role="group" aria-label="Read or unread" className="enq-tabs">{VIEWS.map(([v, l]) => <button key={v} type="button" aria-pressed={read === v} onClick={() => setRead(v)}>{l}{counts && ` (${shown[v]})`}</button>)}</div>
        <input style={{ ...input, flex: '1 1 220px' }} type="search" aria-label="Search enquiries" placeholder="Search name, phone, email, property…" value={q} onChange={e => setQ(e.target.value)} />
        <select style={input} aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option><option value="new">New</option><option value="contacted">Contacted</option><option value="closed">Closed</option>
        </select>
      </div>
      {!res ? <Skeleton />
        : !res.ok ? <Notice {...res} onRetry={load} />
        : res.data.length === 0 ? <EmptyState icon="✉️" title={search || status ? 'No enquiries match your filters.' : read === 'no' ? 'No unread enquiries.' : read === 'yes' ? 'You have not marked any enquiry as read yet.' : prop ? 'No enquiries for this property yet.' : 'No enquiries yet.'}>
            {search || status ? <button type="button" className="ab" onClick={() => { setQ(''); setStatus('') }}>Clear filters</button> : !prop && !read && 'They appear here when guests send a message from the website.'}
          </EmptyState>
        : (
          <div style={{ display: 'grid', gap: 12 }}>
            {res.data.map(e => (
              <div key={e.id} role="article" aria-label={`${e.readAt ? 'Read' : 'Unread'} enquiry from ${e.name}`} style={{ ...card, borderLeft: e.readAt ? card.border : '5px solid #1e4e8c', opacity: busy === e.id ? 0.6 : 1 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 16, minWidth: 0, overflowWrap: 'anywhere' }}>{e.name}</b>
                  <Badge text={e.readAt ? 'Read' : 'Unread'} tone={e.readAt ? 'green' : 'blue'} />
                  {e.status !== 'new' && <Badge text={e.status} tone={STATUS_TONE[e.status]} />}
                  <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6b5e4b' }}>{fmt(e.createdAt)} · via {e.source}</span>
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14, marginTop: 8, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {e.phone && <a href={`tel:${e.phone.replace(/\s/g, '')}`} style={{ color: G }}>📞 {e.phone}</a>}
                  {e.phone && <a href={`https://wa.me/${e.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`} target="_blank" rel="noreferrer" style={{ color: '#15803d' }}>WhatsApp</a>}
                  {e.email && <a href={`mailto:${e.email}`} style={{ color: G }}>✉️ {e.email}</a>}
                </div>
                <div style={{ fontSize: 14, color: '#4a4136', marginTop: 8, lineHeight: 1.6, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {(propOf(e) || e.propertyTitle) && <div>🏡 {propOf(e)?.code && <b>{propOf(e)!.code} </b>}{propOf(e)?.title ?? e.propertyTitle}</div>}
                  {(e.checkIn || e.checkOut) && <div>📅 {fmtDay(e.checkIn)}{e.checkOut ? ` → ${fmtDay(e.checkOut)}` : ''}</div>}
                  {e.guests && <div>👥 {e.guests} guests</div>}
                  {e.message && <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: '#faf7f2', borderRadius: 10, padding: '8px 12px', marginTop: 6 }}>{e.message}</div>}
                </div>
                <EnquiryNote e={e} disabled={busy === e.id} onSave={note => patch(e.id, { adminNote: note })} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                  <button className={e.readAt ? 'ab' : 'ab ab-primary'} disabled={busy === e.id} onClick={() => patch(e.id, { read: !e.readAt })}>{e.readAt ? 'Mark as unread' : 'Mark as read'}</button>
                  {e.status !== 'contacted' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'contacted' })}>Mark contacted</button>}
                  {e.status !== 'closed' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'closed' })}>Close</button>}
                  {e.status !== 'new' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'new' })}>Reopen</button>}
                  <button className="ab ab-del" style={{ marginLeft: 'auto' }} disabled={busy === e.id} onClick={() => remove(e)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      {res?.ok && <Pager meta={res.meta} onPage={setPage} />}
    </div>
  )
}

const CSS = `
.enq-un{display:inline-block;padding:2px 10px;border-radius:999px;background:#dde9f8;color:#1e4e8c}
.enq-tabs{display:flex;gap:4px;padding:4px;border:1px solid #e4dccf;border-radius:12px;background:#fff}
.enq-tabs button{min-height:36px;padding:0 14px;border:0;border-radius:9px;background:none;font-size:14px;font-weight:600;color:#4a4136;white-space:nowrap}
.enq-tabs button[aria-pressed=true]{background:#1f3d2b;color:#fff}
@media (max-width:640px){.enq-tabs{flex:1 1 100%}.enq-tabs button{flex:1;padding:0 6px;text-align:center}}
`
