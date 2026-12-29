'use client'
// Bookings tab → "Details" → "Messages": the texts sent to guests on WhatsApp. Changed, added and saved here, used in "By booking date".
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SiteContent } from '@/lib/types'
import { fillMessage, GROUPS, guestMessages, sampleBooking, fieldProblem, type GuestMessage } from '@/lib/guestMessage'
import { api, Badge, type ApiResult } from './BackendPanels'
import { ask } from './askDialog'
import type { CalendarView } from './BookingCalendar'

const API = '/api/v1/admin/bookings/messages'
export type MessageDraft = { name: string; text: string }
export const NEW = 'new'
type Saved = { id: string; name: string; text: string }
/** The messages as they are saved now; null = still loading */
export function useGuestMessages(on: boolean): [ApiResult<GuestMessage[]> | null, () => Promise<void>] {
  const [res, setRes] = useState<ApiResult<GuestMessage[]> | null>(null)
  // a bad connection for a moment: what was loaded stays on the screen
  const load = useCallback(() => api<Saved[]>(API).then(r => setRes(old => (r.ok ? { ok: true, data: guestMessages(r.data) } : old?.ok && r.status !== 401 ? old : r))), [])
  useEffect(() => { if (!on) return; load(); const again = () => { load() }; window.addEventListener('focus', again); return () => window.removeEventListener('focus', again) }, [on, load])
  return [res, load]
}
/** The message the way WhatsApp shows it: *bold* */
export const Bubble = ({ text, label }: { text: string; label?: string }) => <pre className="gm-bubble" aria-label={label}>{text.split(/(\*[^*\n]+\*)/).map((t, i) => (i % 2 ? <b key={i}>{t.slice(1, -1)}</b> : t))}</pre>

type Props = { content: SiteContent; view: CalendarView; setView: (f: (v: CalendarView) => CalendarView) => void; messages: GuestMessage[]; reloadMessages: () => Promise<void> }
export default function GuestMessages({ content, view, setView, messages, reloadMessages }: Props) {
  const drafts = view.msgDrafts ?? {}, adding = !!drafts[NEW], props = [...content.properties].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''))
  const [like, setLike] = useState(''), property = props.find(p => p.id === like) ?? props[0]
  const setDraft = (id: string, d?: MessageDraft) => setView(v => { const { [id]: _old, ...rest } = v.msgDrafts ?? {}; return { ...v, msgDrafts: d ? { ...rest, [id]: d } : rest } })
  const open = (id: string) => setView(v => ({ ...v, msgOpen: id })), shared = { drafts, setDraft, open, messages, reloadMessages, property }
  return <>
    <p className="gd-hint">Write each message once and save it. In “By booking date” it is ready for every guest, with the name, amounts and property details filled in. You press send in WhatsApp.</p>
    <div className="gm-top">
      <button type="button" className="ab ab-primary" disabled={adding} onClick={() => { setDraft(NEW, { name: '', text: 'Hello {Guest name},\n\n\n\n*Team Basera Stay* 🌿' }); open(NEW) }}>+ Add new message</button>
      {props.length > 1 && <label>Show the preview for<select value={property?.id} onChange={e => setLike(e.target.value)}>{props.map(p => <option key={p.id} value={p.id}>{p.code} {p.title}</option>)}</select></label>}
    </div>
    <div className="gd-list">
      {adding && <One key={NEW} {...shared} m={{ id: NEW, name: '', text: '', own: true, changed: false }} isOpen={view.msgOpen === NEW} />}
      {messages.map(m => <One key={m.id} {...shared} m={m} isOpen={view.msgOpen === m.id} />)}
    </div>
  </>
}

function One({ m, isOpen, drafts, setDraft, open, messages, reloadMessages, property }: { m: GuestMessage; isOpen: boolean; drafts: Record<string, MessageDraft>; setDraft: (id: string, d?: MessageDraft) => void; open: (id: string) => void; messages: GuestMessage[]; reloadMessages: () => Promise<void>; property?: SiteContent['properties'][number] }) {
  const box = useRef<HTMLTextAreaElement>(null), [busy, setBusy] = useState(false), [news, setNews] = useState<{ ok: boolean; text: string } | null>(null)
  const isNew = m.id === NEW, f = drafts[m.id] ?? { name: m.name, text: m.text }, changed = isNew || f.name.trim() !== m.name || f.text.trim() !== m.text.trim(), id = `gm-${m.id}`, today = new Date().toLocaleDateString('en-CA')
  const set = (d: Partial<MessageDraft>) => { setNews(null); const x = { ...f, ...d }; setDraft(m.id, !isNew && x.name === m.name && x.text === m.text ? undefined : x) }
  const insert = (field: string) => {
    const el = box.current, a = el?.selectionStart ?? f.text.length, z = el?.selectionEnd ?? a, add = `{${field}}`
    set({ text: f.text.slice(0, a) + add + f.text.slice(z) })
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + add.length, a + add.length) })
  }
  const save = async () => {
    const name = f.name.trim(), text = f.text.trim(), odd = fieldProblem(text)
    if (!name) return setNews({ ok: false, text: 'Give the message a name, e.g. “Check-out reminder”.' })
    if (messages.some(x => x.id !== m.id && x.name.toLowerCase() === name.toLowerCase())) return setNews({ ok: false, text: `There is already a message with the name “${name}”.` })
    if (!text) return setNews({ ok: false, text: 'Write the message first.' })
    if (odd) return setNews({ ok: false, text: odd })
    setBusy(true); setNews(null)
    const r = await api<Saved>(isNew ? API : `${API}/${m.id}`, { method: isNew ? 'POST' : 'PUT', body: JSON.stringify({ name, text }) })
    if (!r.ok) { setBusy(false); return setNews({ ok: false, text: r.error }) }
    await reloadMessages(); setBusy(false); setDraft(m.id, undefined) // the new text is there before the typed one goes
    if (isNew) open(r.data.id); else setNews({ ok: true, text: 'Saved ✓ Bookings use this text now.' })
  }
  const remove = async () => {
    if (!(await ask(m.own ? { title: `Delete “${m.name}”?`, text: 'Its button in the bookings goes too. This cannot be undone.', yes: 'Delete message', no: 'Keep', danger: true } : { title: 'Use the original text again?', text: 'Your own text of this message is lost.', yes: 'Use original text', no: 'Keep mine', danger: true }))) return
    setBusy(true); const r = await api(`${API}/${m.id}`, { method: 'DELETE' }); setBusy(false)
    if (!r.ok) return setNews({ ok: false, text: r.error })
    await reloadMessages(); setDraft(m.id, undefined); if (!m.own) setNews({ ok: true, text: 'The original text is back.' })
  }
  return (
    <section className="gd-one" aria-label={`Message ${m.name || 'new'}`}>
      <h2><button type="button" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => open(isOpen ? '' : m.id)}>
        <span><b>{f.name.trim() || (isNew ? 'New message' : m.name)}</b></span>
        <Badge text={changed ? 'Not saved yet' : m.own ? 'Added by you' : m.changed ? 'Changed by you' : 'Original text'} tone={changed ? 'amber' : m.own || m.changed ? 'green' : 'gray'} />
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button></h2>
      {isOpen && <div id={id} className="gd-in">
        <div className="gd-form">
          {m.own && <label className="wide">Name of the message<input value={f.name} maxLength={40} disabled={busy} placeholder="For example: Check-out reminder" onChange={e => set({ name: e.target.value })} /></label>}
          <label className="wide">Message<textarea ref={box} aria-label="Message" rows={16} value={f.text} maxLength={3000} disabled={busy} onChange={e => set({ text: e.target.value })} /></label>
          <div className="wide gm-fields" role="group" aria-label="Add a field">
            {f.text.length > 2500 && <p className="gd-hint" role="status"><b>{f.text.length} of 3,000 characters used.</b></p>}
            <p className="gd-hint">Click a field to add it where the cursor is. It is filled in for each guest. A line whose field is empty is left out. *Stars* make bold text.</p>
            {GROUPS.map(([g, list]) => <div key={g}><span>{g}</span>{list.map(x => <button key={x} type="button" disabled={busy} onClick={() => insert(x)}>{x}</button>)}</div>)}
          </div>
          <div className="wide gd-save">
            <button type="button" className="ab ab-primary" disabled={busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save message'}</button>
            {changed && !busy && <button type="button" className="ab" onClick={() => { setDraft(m.id, undefined); setNews(null) }}>{isNew ? 'Discard' : 'Undo changes'}</button>}
            {!isNew && !busy && (m.own || m.changed) && <button type="button" className="ab ab-del" onClick={remove}>{m.own ? 'Delete message' : 'Use original text'}</button>}
            {news && <p role={news.ok ? 'status' : 'alert'} className={news.ok ? 'ok' : ''}>{news.text}</p>}
          </div>
        </div>
        <div className="gd-view"><h3>Example of what the guest gets</h3><Bubble label="Message preview" text={fillMessage(f.text, property, sampleBooking(today), today)} /></div>
      </div>}
    </section>
  )
}
