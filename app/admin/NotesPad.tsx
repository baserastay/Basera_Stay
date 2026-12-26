'use client'
// Notes of one property, like Notes on a Mac: the list on the left, the open page on the right. There is no save button: it saves while you type.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { SiteContent } from '@/lib/types'
import { isDate, localToday, MAX_DATE, MIN_DATE } from '@/lib/stayDates'
import { api } from './BackendPanels'
import { ask, tell, viewerStop } from './askDialog'
import { isViewer } from '@/lib/viewer'

const URL = '/api/v1/admin/finance/notes'
const WAIT = 1200, RETRY = 8000 // ms after the last key; after a failed save
export type Note = { id: string; propertyId: string; propertyCode: string; propertyTitle: string; title: string; body: string; remindOn: string; pinned: boolean; doneAt: string | null; createdBy: string; createdAt: string; updatedAt: string }
type Data = Pick<Note, 'title' | 'body' | 'propertyId' | 'remindOn' | 'pinned'>
/** the open page. It lives outside React's state, so a save that is under way always sees the newest text */
type Doc = { id: string /* '' = nothing saved yet */; data: Data; dirty: boolean; busy: Promise<void> | null; timer?: ReturnType<typeof setTimeout> }

export const isDue = (n: Note) => !n.doneAt && !!n.remindOn && n.remindOn <= localToday()
const dataOf = (n: Note): Data => ({ title: n.title, body: n.body, propertyId: n.propertyId, remindOn: n.remindOn, pinned: n.pinned })
const empty = (d: Data) => !d.title.trim() && !d.body.trim()
const linesOf = (d: { title: string; body: string }) => [d.title, ...d.body.split('\n')].map(x => x.trim()).filter(Boolean)
const nameOf = (d: { title: string; body: string }) => linesOf(d)[0] ?? 'New note'
const day = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const when = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' }) }

export function PropertySelect({ id, label, value, old, content, onChange }: { id?: string; label?: string; value: string; old?: { propertyId: string; propertyCode: string }; content: SiteContent; onChange: (v: string) => void }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">General (not for one property)</option>
      {old?.propertyId && !content.properties.some(p => p.id === old.propertyId) && <option value={old.propertyId}>{old.propertyCode} (deleted)</option>}
      {content.properties.map(p => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}
    </select>
  )
}

const ICON = { pin: 'M12 17v5M9 3h6l-1 7 4 4H6l4-4Z', done: 'M20 6 9 17l-5-5', trash: 'M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6M10 11v6M14 11v6', write: 'M12 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M18.5 2.9a2.1 2.1 0 0 1 3 3L12 15.4l-4 1 1-4Z', back: 'm15 18-6-6 6-6', bell: 'M18 9a6 6 0 0 0-12 0c0 6-2 7-2 7h16s-2-1-2-7M10 20a2 2 0 0 0 4 0' }
const Icon = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

export default function NotesPad({ notes, propertyId, content, onNote, onGone, onMove }: {
  notes: Note[] /* of every property */; propertyId: string; content: SiteContent
  onNote: (n: Note) => void /* saved */; onGone: (id: string) => void /* deleted */; onMove: (propertyId: string) => void
}) {
  const uid = useId()
  const [, draw] = useState(0), redraw = useCallback(() => draw(x => x + 1), [])
  const [find, setFind] = useState(''), [err, setErr] = useState(''), [open, setOpen] = useState(false) // open: phones show the list or the page, not both
  const known = !propertyId || content.properties.some(p => p.id === propertyId)
  const list = useMemo(() => notes.filter(n => n.propertyId === propertyId).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)), [notes, propertyId])
  const make = (n?: Note): Doc => (n ? { id: n.id, data: dataOf(n), dirty: false, busy: null } : { id: '', data: { title: '', body: '', propertyId: known ? propertyId : '', remindOn: '', pinned: false }, dirty: false, busy: null })
  const doc = useRef<Doc>(null as unknown as Doc)
  if (!doc.current) doc.current = make(list.find(n => !n.doneAt) ?? list[0])
  const title = useRef<HTMLInputElement>(null), body = useRef<HTMLTextAreaElement>(null)
  const cb = useRef({ onNote, onGone }); cb.current = { onNote, onGone }

  /** Saves until nothing is left to save. One request at a time, so an older text can never land after a newer one */
  const save = useCallback((d: Doc): Promise<void> => {
    clearTimeout(d.timer)
    if (d.busy) return d.busy
    if (!d.dirty) return Promise.resolve()
    if (isViewer()) { d.dirty = false; if (document.visibilityState === 'visible') viewerStop(); redraw(); return Promise.resolve() }
    const work = (async () => {
      while (d.dirty) {
        if (!d.id && empty(d.data)) { d.dirty = false; break } // a page nobody wrote on
        d.dirty = false
        const text = JSON.stringify(d.data)
        // keepalive: the last words are still sent when the window is closed (browsers allow this up to 64 KB)
        const r = await api<Note>(d.id ? `${URL}/${d.id}` : URL, { method: d.id ? 'PUT' : 'POST', body: text, keepalive: text.length < 15_000 })
        if (r.ok) { d.id = r.data.id; if (doc.current === d) setErr(''); cb.current.onNote(r.data); continue }
        d.dirty = true
        if (r.status === 404 && d.id) { cb.current.onGone(d.id); d.id = ''; continue } // deleted somewhere else meanwhile: what is written here becomes a new note
        if (doc.current === d) setErr(r.error)
        d.timer = setTimeout(() => save(d), RETRY)
        break
      }
    })().finally(() => { d.busy = null; redraw() })
    d.busy = work; redraw()
    return work
  }, [redraw])

  const change = (p: Partial<Data>, now = false) => {
    const d = doc.current
    d.data = { ...d.data, ...p }; d.dirty = true; clearTimeout(d.timer)
    if (now) save(d); else if (!isViewer()) d.timer = setTimeout(() => save(d), WAIT)
    redraw()
  }
  /** Another page. Stays here when the open one cannot be saved, so nothing written is lost */
  const show = async (n?: Note) => {
    await save(doc.current)
    if (doc.current.dirty) return
    doc.current = make(n); setErr(''); setOpen(true); redraw()
    if (!n) { setFind(''); title.current?.focus(); setTimeout(() => title.current?.focus()) } // at once, so no letter is lost; again for phones, where the page was hidden
  }

  // another property was chosen: its first note
  const shown = useRef(propertyId)
  useEffect(() => {
    if (shown.current === propertyId) return
    shown.current = propertyId
    if (doc.current.data.propertyId === propertyId) return // the open page itself was moved there
    save(doc.current); doc.current = make(list.find(n => !n.doneAt) ?? list[0]); setErr(''); setOpen(false); setFind(''); redraw()
  })
  // leaving: save at once; ask only when that is not possible
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') save(doc.current) }
    const leave = (e: BeforeUnloadEvent) => { const d = doc.current; if (!isViewer() && (d.dirty || d.busy)) { save(d); e.preventDefault(); e.returnValue = '' } }
    document.addEventListener('visibilitychange', hide); window.addEventListener('beforeunload', leave)
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('beforeunload', leave); save(doc.current) }
  }, [save])

  const d = doc.current, saved = notes.find(n => n.id === d.id)
  const remove = async () => {
    if ((d.id || !empty(d.data)) && !(await ask({ title: 'Delete this note?', rows: [['Note', nameOf(d.data).slice(0, 80)]], text: 'This cannot be undone. To keep it, mark it as done instead.', yes: 'Delete', no: 'Keep', danger: true }))) return
    clearTimeout(d.timer); await d.busy; d.dirty = false; clearTimeout(d.timer)
    if (d.id) { const r = await api(`${URL}/${d.id}`, { method: 'DELETE' }); if (!r.ok && r.status !== 404) return tell('Not deleted', r.error); onGone(d.id) }
    const rest = list.filter(n => n.id !== d.id); doc.current = make(rest.find(n => !n.doneAt) ?? rest[0]); setErr(''); setOpen(false); redraw()
  }
  const [marking, setMarking] = useState(false)
  const done = async () => {
    if (viewerStop()) return
    await save(d); if (!d.id || d.dirty) return
    // shown at once; put back when it could not be saved
    const now = saved && { ...saved, ...d.data }
    if (now) onNote({ ...now, doneAt: now.doneAt ? null : new Date().toISOString() })
    setMarking(true)
    const r = await api<Note>(`${URL}/${d.id}/done`, { method: 'PATCH', body: JSON.stringify({ done: !saved?.doneAt }) })
    setMarking(false)
    if (r.ok) onNote(r.data); else { if (now) onNote(now); tell('Not saved', r.error) }
  }

  const words = find.trim().toLowerCase(), hits = list.filter(n => !words || `${n.title}\n${n.body}`.toLowerCase().includes(words))
  const groups: [string, Note[]][] = [['Due', hits.filter(isDue)], ['Pinned', hits.filter(n => n.pinned && !n.doneAt && !isDue(n))], ['Notes', hits.filter(n => !n.pinned && !n.doneAt && !isDue(n))], ['Done', hits.filter(n => n.doneAt)]]
  const row = (n: Note | null) => {
    const on = n ? n.id === d.id : true, v = on ? d.data : n!, [name = 'New note', next = 'No more text'] = linesOf(v)
    return <li key={n?.id ?? 'new'}><button type="button" className={'np-row' + (n?.doneAt ? ' done' : '')} aria-current={on || undefined} onClick={() => (on ? setOpen(true) : show(n!))}>
      <b>{name}</b><span>{n ? when(n.updatedAt) : 'Now'}<i>{next}</i></span>{n?.remindOn && !n.doneAt && <em className={isDue(n) ? 'due' : ''}><Icon d={ICON.bell} />{n.remindOn === localToday() ? 'Today' : day(n.remindOn)}</em>}
    </button></li>
  }
  const draft = !d.id && !empty(d.data), count = list.filter(n => !n.doneAt).length

  return (
    <section aria-label="Notes" className={'np' + (open ? ' open' : '')}>
      <style>{CSS}</style>
      <div className="np-side">
        <div className="np-top"><b>Notes</b><span>{count}</span><button type="button" className="np-ic" aria-label="New note" title="New note" onClick={() => show()}><Icon d={ICON.write} /></button></div>
        <input type="search" aria-label="Search notes" placeholder="Search" value={find} onChange={e => setFind(e.target.value)} />
        <div className="np-list">
          {draft && <ul>{row(null)}</ul>}
          {groups.map(([t, l]) => l.length > 0 && <div key={t} role="group" aria-label={t}><h3>{t}</h3><ul>{l.map(row)}</ul></div>)}
          {!hits.length && !draft && <p>{list.length ? 'Nothing found.' : 'No notes yet. Write the first one.'}</p>}
        </div>
      </div>
      <div className="np-page">
        <div className="np-top">
          <button type="button" className="np-ic np-back" onClick={() => { save(d); setOpen(false) }}><Icon d={ICON.back} />Notes</button>
          <span role="status" className="np-state">{err ? '' : isViewer() ? (d.dirty ? 'Preview, not saved' : '') : d.busy || d.dirty ? 'Saving…' : d.id ? 'Saved' : ''}</span>
          <button type="button" className="np-ic" aria-label="Pin to the top" title="Pin to the top" aria-pressed={d.data.pinned} onClick={() => change({ pinned: !d.data.pinned }, true)}><Icon d={ICON.pin} /></button>
          <button type="button" className="np-ic" aria-label="Mark as done" title="Mark as done" aria-pressed={!!saved?.doneAt} disabled={marking || (!d.id && empty(d.data))} onClick={done}><Icon d={ICON.done} /></button>
          <button type="button" className="np-ic" aria-label="Delete note" title="Delete note" disabled={!d.id && empty(d.data)} onClick={remove}><Icon d={ICON.trash} /></button>
        </div>
        {err && <p role="alert" className="np-err">Not saved yet: {err} <button type="button" onClick={() => save(d)}>Try again</button></p>}
        <div className="np-paper">
          <time>{saved ? new Date(saved.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</time>
          <input ref={title} className="np-title" aria-label="Title" placeholder="Title" maxLength={120} autoComplete="off" value={d.data.title} onChange={e => change({ title: e.target.value })}
            onPaste={e => { // several lines: the first is the title, the others go on the page
              const [first, ...more] = e.clipboardData.getData('text').replace(/\r/g, '').split('\n')
              if (!more.length || d.data.title) return
              e.preventDefault(); change({ title: first.slice(0, 120), body: [first.slice(120), ...more].join('\n').replace(/^\n/, '').concat(d.data.body && `\n${d.data.body}`).slice(0, 50_000) }); body.current?.focus()
            }}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { if (e.nativeEvent.isComposing) return; e.preventDefault(); body.current?.focus(); body.current?.setSelectionRange(0, 0) } }} />
          <textarea ref={body} className="np-body" aria-label="Note" placeholder="Write here…" maxLength={50_000} value={d.data.body} onChange={e => change({ body: e.target.value })}
            onKeyDown={e => { const t = e.currentTarget; if ((e.key === 'Backspace' && !t.value || e.key === 'ArrowUp' && t.selectionStart === 0) && t.selectionStart === 0 && t.selectionEnd === 0) { e.preventDefault(); title.current?.focus() } }} />
        </div>
        <div className="np-foot">
          <label htmlFor={uid + 'r'}><Icon d={ICON.bell} />Remind me on</label>
          <input id={uid + 'r'} type="date" min={MIN_DATE} max={MAX_DATE} value={d.data.remindOn} onChange={e => { const v = e.target.value; if (!v || isDate(v)) change({ remindOn: v }) }} />
          {d.data.remindOn && <button type="button" onClick={() => change({ remindOn: '' }, true)}>Clear</button>}
          <PropertySelect label="Property of this note" value={d.data.propertyId} old={saved} content={content} onChange={async v => { change({ propertyId: v }, true); await save(d); if (!d.dirty) onMove(v) }} />
        </div>
      </div>
    </section>
  )
}

const N = 'main.ed-sq:not(#_) .np'
const CSS = `
.np{display:grid;grid-template-columns:280px minmax(0,1fr);height:min(680px,calc(100vh - 210px));min-height:480px;background:#fff;border:1px solid #d9d2c4;box-shadow:0 10px 30px rgba(60,45,20,.12);overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#1d1d1f}
${N}{border-radius:14px!important}
.np-side,.np-page{display:flex;flex-direction:column;min-width:0;min-height:0}
.np-side{background:#f6f4ef;border-right:1px solid #e2dccf}
${N} :is(.np-side,.np-page,.np-top,.np-foot,.np-paper,.np-list){border-radius:0!important}
.np-top{display:flex;align-items:center;gap:4px;height:52px;padding:0 10px 0 16px;flex:none}
.np-page .np-top{padding:0 12px;border-bottom:1px solid #efeae0}
.np-top>b{font-size:17px}.np-top>b+span{margin:0 auto 0 6px;font-size:14px;color:#6e6a62}
.np-state{flex:1;padding-left:8px;font-size:13px;color:#6e6a62}
.np-ic{display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:38px;height:38px;padding:0 8px;border:0;background:none;color:#5c574d;font:inherit;font-size:15px;cursor:pointer}
.np-ic:hover:not(:disabled){background:rgba(0,0,0,.06)}.np-ic:disabled{opacity:.35;cursor:default}
.np-ic[aria-pressed=true]{background:#ffe08a;color:#5b4300}
.np button:focus-visible{outline:2px solid #b98900;outline-offset:-2px}
.np-back{display:none;color:#8a6400}
${N} .np-side>input{flex:none;height:34px;margin:0 12px 8px;padding:0 12px;border:0!important;background:#e9e5dc!important;border-radius:8px!important;font:inherit;font-size:14px;color:inherit}
${N} .np-side>input:focus{box-shadow:0 0 0 2px #e0b32e!important;outline:none}
.np-list{flex:1;overflow-y:auto;padding:0 8px 12px;overscroll-behavior:contain}
.np-list ul{list-style:none;margin:0;padding:0}
.np-list p{margin:14px 10px;font-size:14px;color:#6e6a62}
${N} h3{margin:12px 10px 4px!important;padding:0!important;font-size:12.5px!important;font-weight:600;color:#6e6a62!important}
${N} h3::before{content:none!important}
.np .np-list li{display:block;padding:0;border:0}
.np-row{display:block;width:100%;padding:9px 12px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.np-row:hover{background:rgba(0,0,0,.045)}
.np-row[aria-current]{background:#ffd95c}
.np-row b,.np-row>span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.np-row b{font-size:14.5px;font-weight:600}
.np-row>span{margin-top:2px;font-size:13px;color:#4b473f}
.np-row i{margin-left:8px;font-style:normal;color:#6e6a62}.np-row[aria-current] i{color:#5a4b1c}
.np-row em{display:flex;align-items:center;gap:4px;margin-top:3px;font-size:12.5px;font-style:normal;color:#5c574d}.np-row em svg{width:13px;height:13px}
.np-row em.due{color:#a3201a;font-weight:600}
.np-row.done b{font-weight:500;text-decoration:line-through;color:#6e6a62}
.np-paper{flex:1;display:flex;flex-direction:column;min-height:0;padding:14px 32px 0}
.np-paper time{align-self:center;margin-bottom:10px;font-size:12.5px;color:#7a756b}
${N} .np-paper :is(input,textarea){width:100%;margin:0;padding:0;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;outline:none!important;color:#1d1d1f;font-family:inherit;caret-color:#c99700;box-sizing:border-box}
${N} .np-title{flex:none;height:38px;font-size:26px!important;font-weight:700;letter-spacing:-.01em}
${N} .np-body{flex:1;min-height:0;padding:8px 0 24px!important;resize:none;font-size:16px;line-height:1.55}
.np-paper ::placeholder{color:#8b867b;opacity:1}
.np-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:none;padding:10px 16px;border-top:1px solid #efeae0;background:#fbfaf7;font-size:13.5px}
.np-foot label{display:inline-flex;align-items:center;gap:6px;margin:0}
${N} .np-foot :is(input,select){height:34px;margin:0;padding:0 8px;border:1px solid #ddd6c8;border-radius:8px!important;background:#fff;font:inherit;font-size:13.5px;color:inherit;min-width:0}
.np-foot select{margin-left:auto;max-width:230px}
.np-foot button,.np-err button{border:0;background:none;padding:6px;font:inherit;color:#8a6400;text-decoration:underline;cursor:pointer}
.np-err{margin:0;padding:8px 16px;background:#fde2df;color:#8f261d;font-size:14px}.np-err button{color:inherit;font-weight:600}
@media (max-width:760px){
  .np{display:block;height:calc(100dvh - 190px);min-height:460px}
  .np-side,.np-page{height:100%;border:0}
  .np-page,.np.open .np-side{display:none}.np.open .np-page{display:flex}
  .np-back{display:inline-flex}
  .np-paper{padding:12px 18px 0}
  .np-row{padding:12px}
  ${N} .np-side>input{height:40px;font-size:16px}
  ${N} .np-foot :is(input,select){font-size:16px;height:40px}
  .np-foot select{margin-left:0;max-width:none;flex:1 1 100%}
}
`
