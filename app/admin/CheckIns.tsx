'use client'
// Bookings tab → "By booking date" → check-ins today, tomorrow and later: who comes, their check-in details on WhatsApp, reminder to pay, the admin's own messages, money received.
import SourceIcon from './SourceIcon'
import { useCallback, useEffect, useId, useState } from 'react'
import type { SiteContent } from '@/lib/types'
import { eachPhone, waLink } from '@/lib/phones'
import { isViewer } from '@/lib/viewer'
import { fillMessage, stayMissing, type GuestMessage, type MessageBooking } from '@/lib/guestMessage'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { api, fmt, fmtDay, Badge, Notice, Tile, type ApiResult } from './BackendPanels'
import { propertyColor, type CalendarView, type Stay } from './BookingCalendar'
import { PAY_MODES } from './BookingsPanel'
import { Bubble } from './GuestMessages'
import { RowActions } from './noShow'
import { detailsMissing, rupees } from './PlatformDialog'
import PlatformEmail from './PlatformEmail'

export type Arrival = Stay & MessageBooking & { phone: string; morePhones: string[]; people: number; checkInTime: string; checkOutTime: string; detailsSentAt: string | null; detailsDoneAt: string | null /* marked as sent */; paid: number; balance: number; remindedAt: string | null; remindedVia: string; remindedDoneAt: string | null }
export type ArrivalTab = 'in' | 'next' | 'later'
export const dayPlus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const clock = (t: string) => new Date(`2000-01-01T${t}`).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

/** WhatsApp does not say whether a message was sent: "opened" until the admin marks it as sent (saved at once, can be undone) */
export function SentMark({ b, what, openedAt, doneAt, onDone }: { b: { id: string; guestName: string; kind?: string }; what: 'details' | 'reminder'; openedAt: string; doneAt: string | null; onDone: (error?: string) => void }) {
  const [busy, setBusy] = useState(false), name = what === 'details' ? 'Check-in details' : 'Payment reminder'
  const mark = async () => {
    setBusy(true)
    const r = await api(`/api/v1/admin/${b.kind === 'platform' ? 'platform-bookings' : 'bookings'}/${b.id}/sent`, { method: 'PATCH', body: JSON.stringify({ what, sent: !doneAt }) })
    setBusy(false); onDone(r.ok ? undefined : r.error)
  }
  return <span className="bbd-sent"><Badge text={doneAt ? `✓ ${name} sent ${fmt(doneAt)}` : `${name} opened in WhatsApp ${fmt(openedAt)}`} tone={doneAt ? 'green' : 'amber'} />
    <button type="button" className={doneAt ? 'bbd-fill' : 'ab'} disabled={busy} aria-label={`${doneAt ? 'Undo: not sent' : 'Mark as sent'}, ${name.toLowerCase()} for ${b.guestName}`} onClick={mark}>{busy ? 'Saving…' : doneAt ? 'Undo' : 'Mark as sent'}</button></span>
}

/** WhatsApp links carry only text: the QR picture goes to the clipboard and is pasted into the chat */
export function CopyQr({ src, onDone }: { src: string; onDone: (ok: boolean, text: string) => void }) {
  const png = async () => {
    const img = new Image(); img.src = src; await img.decode()
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0)
    return new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('no picture'))), 'image/png'))
  }
  const copy = async () => {
    // the promise goes in as it is: Safari allows the clipboard only right after the click
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); onDone(true, 'QR code copied. Paste it into the WhatsApp chat.') }
    catch { onDone(false, 'The QR code could not be copied. Click “Open QR” and save the picture.') }
  }
  return <><button type="button" className="ab" onClick={copy}>Copy QR</button><a className="ab" href={src} target="_blank" rel="noreferrer">Open QR</a></>
}

type Props = { content: SiteContent; setView: (f: (v: CalendarView) => CalendarView) => void; version: number; open: (b: Stay) => void; tab: ArrivalTab; messages: GuestMessage[] }
export default function CheckIns({ content, setView, version, open, tab, messages }: Props) {
  const [res, setRes] = useState<ApiResult<Arrival[]> | null>(null)
  const load = useCallback(() => { api<Arrival[]>(`/api/v1/admin/bookings/arrivals?from=${dayPlus(0)}`).then(r => setRes(old => (!r.ok && old?.ok && r.status !== 401 ? old : r))) }, [])
  // back from WhatsApp or another tab: amounts and dates must be the ones of now
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load) }, [load, version])
  if (!res) return <Skeleton kind="lines" />
  if (!res.ok) return <Notice {...res} onRetry={load} />
  const today = dayPlus(0), next = dayPlus(1), rows = res.data.filter(b => (tab === 'in' ? b.checkIn === today : tab === 'next' ? b.checkIn === next : b.checkIn > next))
  const owing = rows.filter(b => b.balance > 0), sent = rows.filter(b => b.detailsDoneAt).length, waiting = rows.filter(b => b.detailsSentAt && !b.detailsDoneAt).length, name = tab === 'in' ? `Check-in today, ${fmtDay(today)}` : tab === 'next' ? `Check-in tomorrow, ${fmtDay(next)}` : 'Future bookings, property by property'
  const groups = Array.from(new Map(rows.map(b => [b.propertyId, b])).values()).sort((a, b) => a.propertyCode.localeCompare(b.propertyCode))
  const fill = (id: string) => setView(v => ({ ...v, booked: 'info', infoPart: 'property', infoType: '', stayOpen: id })), editText = (id: string) => setView(v => ({ ...v, booked: 'info', infoPart: undefined, msgOpen: id }))
  return <>
    <h2 className="bbd-title" style={{ marginBottom: 14 }}>{name}</h2>
    {!rows.length ? <EmptyState plain icon="🧳" title={tab === 'in' ? 'Nobody checks in today.' : tab === 'next' ? 'Nobody checks in tomorrow.' : 'No bookings after tomorrow yet.'} /> : <>
      <div className="bh-stats">
        <Tile label={tab === 'later' ? 'Future bookings' : 'Check-ins'} value={rows.length} sub={`in ${groups.length} ${groups.length === 1 ? 'property' : 'properties'}`} />
        <Tile label="Balance to collect" value={rupees(owing.reduce((n, b) => n + b.balance, 0))} sub={owing.length ? `from ${count(owing.length, 'offline booking')}` : 'Nothing left to collect'} />
        <Tile label="Check-in details sent" value={`${sent} of ${rows.length}`} sub={waiting ? `${waiting} opened in WhatsApp, not marked as sent` : 'Counted when you mark them as sent'} />
      </div>
      {groups.map(g => { const list = rows.filter(b => b.propertyId === g.propertyId); return (
        <div key={g.propertyId} className="bh-group">
          <h3><i style={{ background: propertyColor(content.properties, g.propertyId) }} />{g.propertyCode} <span>{g.propertyTitle}</span><em>{count(list.length, 'booking')}</em></h3>
          <ul className="bbd-due" aria-label={`${g.propertyCode} check-ins`}>{list.map(b => <Guest key={b.id} b={b} content={content} today={today} reload={load} onOpen={() => open(b)} onFill={() => fill(b.propertyId)} messages={messages} onEditText={editText} />)}</ul>
        </div>) })}
    </>}
  </>
}

function Guest({ messages, onEditText, b, content, today, reload, onOpen, onFill }: { messages: GuestMessage[]; onEditText: (id: string) => void; b: Arrival; content: SiteContent; today: string; reload: () => void; onOpen: () => void; onFill: () => void }) {
  const [show, setShow] = useState<'' | 'message' | 'pay'>(''), [news, setNews] = useState<{ ok: boolean; text: string } | null>(null), id = useId()
  const p = content.properties.find(x => x.id === b.propertyId), checkin = messages.find(m => m.id === 'checkin')!, payment = messages.find(m => m.id === 'payment')!, missing = p ? stayMissing(p, checkin.text) : [], direct = b.kind === 'direct', phones = eachPhone([b.phone, ...b.morePhones])
  // a site that sends only dates gives no real name
  const guest = { ...b, guestName: detailsMissing({ synced: b.details?.synced, platform: b.source, guestName: b.guestName }) ? 'Guest' : b.guestName }, say = (m: GuestMessage) => fillMessage(m.text, p, guest, today)
  // not offered: a message with nothing left to say for this guest
  const can = messages.filter(m => (m.id === 'payment' ? b.balance > 0 : p) && say(m)), [shown, setShown] = useState('checkin'), look = can.find(m => m.id === shown) ?? can[0]
  const note = async (e: React.MouseEvent, url: string, done: string) => {
    if (isViewer()) e.preventDefault()
    const r = await api(url, { method: 'POST' }); setNews({ ok: r.ok, text: r.ok ? done : r.error }); reload()
  }
  const details = (e: React.MouseEvent) => note(e, `/api/v1/admin/${direct ? 'bookings' : 'platform-bookings'}/${b.id}/details-sent`, 'WhatsApp opened with the check-in details. Press send in the chat, then click “Mark as sent” here.')
  const marked = (error?: string) => { setNews(error ? { ok: false, text: error } : null); reload() }
  const copy = async () => { try { await navigator.clipboard.writeText(say(look)); setNews({ ok: true, text: 'Message copied.' }) } catch { setNews({ ok: false, text: 'Copying did not work. Select the text and copy it.' }) } }
  const toggle = (k: 'message' | 'pay') => { setNews(null); setShow(s => (s === k ? '' : k)) }
  return (
    <li aria-label={b.guestName}>
      <div className="bbd-who"><button type="button" onClick={onOpen}>{b.guestName}</button>
        <span><SourceIcon kind={b.kind} source={b.source} />{[direct ? 'Offline' : b.source, b.ref, b.room, b.people > 0 && count(b.people, 'guest')].filter(Boolean).join(', ')}</span>
        <span>{fmtDay(b.checkIn)}{b.checkInTime && `, ${clock(b.checkInTime)}`}{b.checkOut !== b.checkIn && ` to ${fmtDay(b.checkOut)}`}</span>
        {phones.length > 0 && <span>{phones.map((n, i) => <span key={n} style={{ display: 'inline' }}>{i > 0 && ', '}<a href={`tel:${n.replace(/[^\d+]/g, '')}`}>{n}</a></span>)}</span>}</div>
      <div className={b.balance > 0 ? 'bbd-left' : 'bbd-left paid'}>{direct ? <><b>{b.balance > 0 ? `${rupees(b.balance)} left` : 'Paid in full'}</b><span>Paid {rupees(b.paid)} of {rupees(b.amount)}</span></> : <><b>{rupees(b.amount)}</b><span>{b.details?.paymentStatus || `Booked on ${b.source}`}</span></>}</div>
      <div className="bbd-acts">
        {can.includes(checkin) && phones.map((n, i) => <a key={n} className={i ? 'ab' : 'ab ab-primary'} href={waLink(n, say(checkin))} target="_blank" rel="noreferrer" onClick={details}>{i ? `Send details to ${n}` : 'Send check-in details'}</a>)}
        {can.includes(payment) && phones[0] && <a className="ab" href={waLink(phones[0], say(payment))} target="_blank" rel="noreferrer" onClick={e => note(e, `/api/v1/admin/bookings/${b.id}/reminder/whatsapp`, 'WhatsApp opened with the payment reminder. Press send in the chat, then click “Mark as sent” here.')}>Payment reminder</a>}
        {b.balance > 0 && b.money?.qr && <CopyQr src={b.money.qr} onDone={(ok, text) => setNews({ ok, text })} />}
        {b.balance > 0 && <button type="button" className="ab" aria-expanded={show === 'pay'} aria-controls={id} onClick={() => toggle('pay')}>Collect payment</button>}
        {phones[0] && can.filter(m => m.own).map(m => <a key={m.id} className="ab" href={waLink(phones[0], say(m))} target="_blank" rel="noreferrer" onClick={e => { if (isViewer()) e.preventDefault(); else setNews({ ok: true, text: `WhatsApp opened with “${m.name}”. Press send in the chat.` }) }}>{m.name}</a>)}
        {look && <button type="button" className="ab" aria-expanded={show === 'message'} aria-controls={id} onClick={() => toggle('message')}>{show === 'message' ? 'Hide messages' : 'See messages'}</button>}
        {!direct && p && b.details?.email && <PlatformEmail id={b.id} email={b.details.email} sentAt={b.details.emailedAt} onSent={reload} />}
        <RowActions b={{ ...b, received: direct ? b.paid : b.received }} onDone={reload} />
      </div>
      {(b.detailsSentAt || b.remindedAt || missing.length > 0 || !phones.length) && <div className="bbd-foot">
        {b.detailsSentAt && <SentMark b={b} what="details" openedAt={b.detailsSentAt} doneAt={b.detailsDoneAt} onDone={marked} />}
        {b.remindedAt && b.balance > 0 && (b.remindedVia === 'email' ? <Badge text={`Payment reminder emailed ${fmt(b.remindedAt)}`} tone="gray" /> : <SentMark b={b} what="reminder" openedAt={b.remindedAt} doneAt={b.remindedDoneAt} onDone={marked} />)}
        {!phones.length && <span>No phone number in this booking. Click the name to add it, or copy the message.</span>}
        {missing.length > 0 && <span>Not in the message, because it is not filled in: {missing.join(', ')}. <button type="button" className="bbd-fill" onClick={onFill}>Fill in</button></span>}
      </div>}
      <div id={id} hidden={!show} className="bbd-more">
        {show === 'message' && look && <>{can.length > 1 && <div className="bh-pills" role="group" aria-label="Which message" style={{ marginBottom: 10 }}>{can.map(m => <button key={m.id} type="button" aria-pressed={m.id === look.id} onClick={() => setShown(m.id)}>{m.name}</button>)}</div>}<Bubble text={say(look)} /><div className="bbd-acts" style={{ marginTop: 10 }}><button type="button" className="ab" onClick={copy}>Copy message</button><button type="button" className="ab" onClick={() => onEditText(look.id)}>Change the text</button><button type="button" className="ab" onClick={onFill}>Change property details</button></div></>}
        {show === 'pay' && b.balance > 0 && <Collect b={b} today={today} onStale={reload} onDone={t => { setShow(''); setNews({ ok: true, text: t }); reload() }} />}
      </div>
      {news && <p role={news.ok ? 'status' : 'alert'} className={news.ok ? 'ok' : ''}>{news.text}</p>}
    </li>
  )
}

/** Money received from the guest: the same as "Add payment" inside the booking */
function Collect({ b, today, onDone, onStale }: { b: Arrival; today: string; onStale: () => void; onDone: (text: string) => void }) {
  const [amount, setAmount] = useState(String(b.balance)), [mode, setMode] = useState('UPI'), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { setAmount(String(b.balance)) }, [b.balance]) // paid somewhere else meanwhile
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(amount)
    if (busy) return
    if (!/^\d+$/.test(amount) || !n) return setErr('Enter the amount received, in whole rupees.')
    if (n > b.balance) return setErr(`Only ${rupees(b.balance)} is left to pay.`)
    setBusy(true); const r = await api(`/api/v1/admin/bookings/${b.id}/payments`, { method: 'POST', body: JSON.stringify({ amount: n, date: today, mode }) }); setBusy(false)
    if (r.ok) onDone(`${rupees(n)} received by ${mode}.${n < b.balance ? ` ${rupees(b.balance - n)} is left.` : ' Paid in full ✓'}`); else { setErr(r.error); onStale() /* paid or cancelled somewhere else: show how it is now */ }
  }
  return (
    <form className="bbd-pay" noValidate onSubmit={add}>
      <label>Amount received (₹)<input inputMode="numeric" value={amount} onChange={e => { setErr(''); setAmount(e.target.value.replace(/[,\s₹]/g, '')) }} /></label>
      <label>Paid by<select value={mode} onChange={e => setMode(e.target.value)}>{PAY_MODES.map(m => <option key={m}>{m}</option>)}</select></label>
      <button className="ab ab-primary" disabled={busy}>{busy ? 'Saving…' : 'Mark as received'}</button>
      {err && <p role="alert">{err}</p>}
    </form>
  )
}
