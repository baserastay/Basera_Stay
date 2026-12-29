'use client'
// Bookings tab → "Details": the messages to guests (GuestMessages.tsx) and what they say about each property. Each property is saved by itself.
import { useState } from 'react'
import type { PropertyItem, SiteContent } from '@/lib/types'
import { CARETAKER_WRONG, isPhoneText, phoneChars } from '@/lib/phones'
import { isMapLink } from '@/lib/mapLink'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { fillMessage, sampleBooking, stayMissing, type GuestMessage } from '@/lib/guestMessage'
import { api, Badge, center } from './BackendPanels'
import GuestMessages, { Bubble } from './GuestMessages'
import type { CalendarView } from './BookingCalendar'
import type { PropertyUpdate } from './BookingsPanel'

export type StayForm = { caretakerName: string; caretakerPhone: string; address: string; mapUrl: string; wifiName: string; wifiPassword: string; speaker: string; note: string }
const KEYS = ['caretakerName', 'caretakerPhone', 'address', 'mapUrl', 'wifiName', 'wifiPassword', 'speaker', 'note'] as const
const OWN = ['caretakerName', 'caretakerPhone', 'wifiName', 'wifiPassword'] as const // fields of the property itself: also used in new bookings
const formOf = (p: PropertyItem): StayForm => ({ caretakerName: p.caretakerName ?? '', caretakerPhone: p.caretakerPhone ?? '', wifiName: p.wifiName ?? '', wifiPassword: p.wifiPassword ?? '', address: p.stayInfo?.address ?? '', mapUrl: p.stayInfo?.mapUrl ?? '', speaker: p.stayInfo?.speaker ?? '', note: p.stayInfo?.note ?? '' })
const infoOf = (f: StayForm) => ({ address: f.address.trim(), mapUrl: f.mapUrl.trim(), speaker: f.speaker.trim(), note: f.note.trim() })
const withForm = (p: PropertyItem, f: StayForm): PropertyItem => ({ ...p, ...Object.fromEntries(OWN.map(k => [k, f[k]])), stayInfo: infoOf(f) })
const changedIn = (p: PropertyItem, d?: Partial<StayForm>) => { const old = formOf(p); return !!d && KEYS.some(k => d[k] !== undefined && d[k]!.trim() !== old[k].trim()) }
const problem = (f: StayForm, old: StayForm) => f.caretakerPhone.trim() && f.caretakerPhone !== old.caretakerPhone && !isPhoneText(f.caretakerPhone.trim()) ? `Caretaker number: ${CARETAKER_WRONG.toLowerCase()}.` : f.mapUrl.trim() && !isMapLink(f.mapUrl) ? 'The Google Maps link must start with https://' : ''

type Props = { content: SiteContent; view: CalendarView; setView: (f: (v: CalendarView) => CalendarView) => void; onProperty: (u: PropertyUpdate) => void; messages: GuestMessage[]; reloadMessages: () => Promise<void> }
export default function GuestDetails({ content, view, setView, onProperty, messages, reloadMessages }: Props) {
  const checkin = messages.find(m => m.id === 'checkin')!.text
  const props = [...content.properties].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''))
  // a button and a group per kind of property (Farmhouses, Hotels…)
  const kinds = stayTypesOf(content.stayTypes).list.map(k => ({ ...k, rows: props.filter(p => stayKind(p, content.stayTypes ?? null) === k.key) })).filter(k => k.rows.length), type = kinds.some(k => k.key === view.infoType) ? view.infoType! : ''
  const tab = (key: string, icon: string, label: string, soft: string) => <button key={key} ref={type === key ? center : undefined} type="button" aria-pressed={type === key} onClick={() => setView(v => ({ ...v, infoType: key }))}><span aria-hidden="true" style={{ background: type === key ? 'rgba(255,255,255,.18)' : soft }}>{icon}</span>{label}</button>
  const setDraft = (id: string, d?: Partial<StayForm>) => setView(v => { const { [id]: _old, ...rest } = v.stayDrafts ?? {}; return { ...v, stayDrafts: d ? { ...rest, [id]: d } : rest } })
  return <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    <div className="bh-pills" role="group" aria-label="Details" style={{ marginBottom: 16 }}>{([['Messages', undefined], ['Property details', 'property']] as const).map(([n, k]) => <button key={n} type="button" aria-pressed={view.infoPart === k} onClick={() => setView(v => ({ ...v, infoPart: k }))}>{n}</button>)}</div>
    {view.infoPart !== 'property' ? <GuestMessages {...{ content, view, setView, messages, reloadMessages }} /> : <>
    <p className="gd-hint">The messages take the caretaker, address, Wi-Fi and speaker of each property from here. Change them any time, then click Save. They are not shown on the website.</p>
    {kinds.length > 1 && <div role="group" aria-label="Property type" className="bh-types">{tab('', '▦', `All properties (${props.length})`, '#f3efe7')}{kinds.map(k => tab(k.key, k.icon || '•', `${k.label} (${k.rows.length})`, k.soft))}</div>}
    {kinds.filter(k => !type || k.key === type).map(k => <div key={k.key} className="bh-group" role="group" aria-label={k.label}>
    {!type && <h3><span aria-hidden="true">{k.icon}</span>{k.label}<em>{k.rows.length} {k.rows.length === 1 ? 'property' : 'properties'}</em></h3>}
    <div className="gd-list">{k.rows.map(p => <One key={p.id} p={p} open={view.stayOpen === p.id} toggle={() => setView(v => ({ ...v, stayOpen: v.stayOpen === p.id ? '' : p.id }))} draft={view.stayDrafts?.[p.id]} setDraft={d => setDraft(p.id, d)} onProperty={onProperty} checkin={checkin} />)}</div></div>)}</>}
  </>
}

function One({ checkin, p, open, toggle, draft, setDraft, onProperty }: { checkin: string; p: PropertyItem; open: boolean; toggle: () => void; draft?: Partial<StayForm>; setDraft: (d?: Partial<StayForm>) => void; onProperty: Props['onProperty'] }) {
  const [busy, setBusy] = useState(false), [news, setNews] = useState<{ ok: boolean; text: string } | null>(null)
  const old = formOf(p), f = { ...old, ...draft }, changed = changedIn(p, draft), missing = stayMissing(p), id = `gd-${p.id}`, site = p.mapQuery || p.location, today = new Date().toLocaleDateString('en-CA')
  // typed back to what is saved = nothing to save
  const set = (k: keyof StayForm, v: string) => { setNews(null); const d = { ...draft, [k]: v }; setDraft(KEYS.some(x => d[x] !== undefined && d[x] !== old[x]) ? d : undefined) }
  const save = async () => {
    const wrong = problem(f, old)
    if (wrong) return setNews({ ok: false, text: wrong })
    setBusy(true); setNews(null)
    // only what was changed: a booking may have saved another Wi-Fi in the meantime
    const own = Object.fromEntries(OWN.filter(k => f[k].trim() !== old[k].trim()).map(k => [k, f[k].trim()]))
    const r = await api<PropertyUpdate>(`/api/v1/admin/bookings/stay-details/${encodeURIComponent(p.id)}`, { method: 'PUT', body: JSON.stringify({ ...own, stayInfo: infoOf(f) }) })
    setBusy(false)
    if (!r.ok) return setNews({ ok: false, text: r.error })
    onProperty(r.data); setDraft(undefined); setNews({ ok: true, text: 'Saved ✓ The next check-in message uses these details.' })
  }
  const box = (k: keyof StayForm, label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label>{label}<input value={f[k]} maxLength={max} autoComplete="off" disabled={busy} onChange={e => set(k, k === 'caretakerPhone' ? phoneChars(e.target.value) : e.target.value)} {...extra} /></label>
  const area = (k: 'address' | 'note', label: string, max: number, placeholder: string) => <label className="wide">{label}<textarea rows={k === 'note' ? 3 : 2} value={f[k]} maxLength={max} disabled={busy} placeholder={placeholder} onChange={e => set(k, e.target.value)} /></label>
  return (
    <section className="gd-one" aria-label={`Guest details of ${p.code || p.title}`}>
      <h2><button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle}>
        <span><b>{p.code}</b> {p.title}</span>
        {changed ? <Badge text="Not saved yet" tone="amber" /> : <Badge text={missing.length ? `Missing: ${missing.join(', ')}` : 'Ready to send'} tone={missing.length ? 'red' : 'green'} />}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button></h2>
      {open && <div id={id} className="gd-in">
        <div className="gd-form">
          {box('caretakerName', 'Caretaker name', 100)}
          {box('caretakerPhone', 'Caretaker number', 60, { inputMode: 'tel' })}
          {area('address', 'Address in the message', 300, site ? `Empty = ${site}` : 'Plot, village, road, landmark, city, PIN code')}
          {box('mapUrl', 'Google Maps link', 1000, { inputMode: 'url', placeholder: 'Empty = the link of the website' })}
          {box('speaker', 'Bluetooth speaker name', 100, { placeholder: 'Empty = not in the message' })}
          {box('wifiName', 'Wi-Fi name', 100)}
          {box('wifiPassword', 'Wi-Fi password', 100, { autoCapitalize: 'none', spellCheck: false })}
          {area('note', 'Anything else to tell the guest', 1000, 'For example: gate code, parking, pool timing')}
          <p className="wide gd-hint">Caretaker and Wi-Fi are also used in new bookings and their PDF.</p>
          <div className="wide gd-save">
            <button type="button" className="ab ab-primary" disabled={busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save details'}</button>
            {changed && !busy && <button type="button" className="ab" onClick={() => { setDraft(undefined); setNews(null) }}>Undo changes</button>}
            {news && <p role={news.ok ? 'status' : 'alert'} className={news.ok ? 'ok' : ''}>{news.text}</p>}
          </div>
        </div>
        <div className="gd-view"><h3>Check-in message</h3><Bubble label="Message preview" text={fillMessage(checkin, withForm(p, f), sampleBooking(today), today)} /></div>
      </div>}
    </section>
  )
}

const CSS = `
.gd-hint{margin:0 0 14px;font-size:14px;line-height:1.5;color:#5b4f3e}.gd-list{display:grid;gap:12px}
.gd-one{border:1px solid #e4dccf;border-radius:16px;background:#fff}
.gd-one>h2{margin:0;font-size:16px;color:#1f3d2b}
.gd-one>h2 button{display:flex;align-items:center;gap:8px 14px;width:100%;min-height:60px;padding:10px 18px;border:0;border-radius:16px;background:none;font:inherit;font-weight:500;color:inherit;text-align:left;cursor:pointer}
.gd-one>h2 button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}.gd-one>h2 button>span:first-child{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}.gd-one>h2 b{margin-right:6px}
.gd-one>h2 svg{flex:none;transition:transform .15s}.gd-one>h2 button[aria-expanded=true] svg{transform:rotate(180deg)}
.gd-in{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:24px;padding:4px 18px 20px}
.gd-form{display:grid;grid-template-columns:1fr 1fr;gap:14px 16px;align-content:start}.gd-form .wide{grid-column:1/-1}
.gd-form label{display:block;min-width:0;font-size:14px;font-weight:600;color:#3b3328}
.gd-form :is(input,textarea){display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px 12px;border:1px solid #d9d0c1;border-radius:10px;background:#fff;font:400 15px/1.45 inherit;font-family:inherit;color:#2b2b2b;resize:vertical}.gd-form input{height:44px}
.gd-form :is(input,textarea):focus-visible{outline:3px solid #c9a24a;outline-offset:1px}.gd-form ::placeholder{color:#75694f;opacity:1}.gd-form .gd-hint{margin:0}
.gd-save{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.gd-save .ab{min-height:44px}.gd-save p{margin:0;font-size:14px;font-weight:600;color:#a3352a}.gd-save p.ok{color:#1f5f35}
.bh .gd-view h3{margin:0 0 6px;font-size:14px}
.gm-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:14px}.gm-top .ab{min-height:44px}.gm-top label{min-width:0;font-size:13.5px;font-weight:600;color:#3b3328}.gm-top select{display:block;width:100%;max-width:340px;height:44px;margin-top:4px;padding:0 10px;border:1px solid #d9d0c1;border-radius:10px;background:#fff;font:400 15px/1.2 inherit;font-family:inherit}
.gm-fields{display:grid;gap:10px}.gm-fields>div{display:flex;flex-wrap:wrap;gap:6px}.gm-fields span{flex-basis:100%;font-size:13px;font-weight:700;color:#1f3d2b}
.gm-fields button{min-height:34px;padding:0 11px;border:1px solid #bcd6c6;border-radius:999px;background:#f1f8f3;font:600 13px/1.2 inherit;font-family:inherit;color:#1f3d2b;cursor:pointer}.gm-fields button:hover{background:#e2f3e8}.gm-fields button:focus-visible,.gm-top select:focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
@media (max-width:860px){.gd-in{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.gm-fields button{min-height:40px}.gm-top>*{width:100%}.gm-top select{max-width:none;font-size:16px}.gd-form{grid-template-columns:minmax(0,1fr)}.gd-form :is(input,textarea){font-size:16px}.gd-one>h2 button{flex-wrap:wrap}.gd-one>h2 button>span:first-child{flex-basis:80%}.gd-one>h2 svg{margin-left:auto}}
`
