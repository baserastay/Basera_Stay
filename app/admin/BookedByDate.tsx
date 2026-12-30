'use client'
// Bookings tab → "By booking date": check-ins today, tomorrow and later (CheckIns.tsx), bookings by the day they were made (one month, or only today), and guests who still have to pay.
import { useCallback, useEffect, useState } from 'react'
import type { SiteContent } from '@/lib/types'
import { eachPhone, waLink } from '@/lib/phones'
import { fillMessage, type GuestMessage, type MessageBooking } from '@/lib/guestMessage'
import { isViewer } from '@/lib/viewer'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { api, fmt, fmtDay, Badge, Notice, Tile, type ApiResult } from './BackendPanels'
import { propertyColor, type CalendarView, type Stay } from './BookingCalendar'
import { Rows } from './BookingsHome'
import CheckIns, { CopyQr, SentMark } from './CheckIns'
import { rupees } from './PlatformDialog'

type Booked = Stay & { bookedOn: string }
type Due = { id: string; ref: string; propertyId: string; propertyCode: string; guestName: string; phone: string; morePhones: string[]; email: string; checkIn: string; checkOut: string; total: number; paid: number; balance: number; remindedAt: string | null; remindedVia: string; remindedDoneAt: string | null; upi: boolean } & MessageBooking
type Sent = { sent?: boolean; reason?: string; to?: string; cc?: string[]; refused?: string[] }
export type BookedTab = 'in' | 'next' | 'later' | 'month' | 'today' | 'due'

const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const today = () => new Date().toLocaleDateString('en-CA')
const move = (m: string, n: number) => { const [y, k] = m.split('-').map(Number); return new Date(y, k - 1 + n, 1).toLocaleDateString('en-CA').slice(0, 7) }
const monthName = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const isOff = (b: Stay) => b.status === 'cancelled' || b.noShowKept != null

type Props = { content: SiteContent; view: CalendarView; setView: (f: (v: CalendarView) => CalendarView) => void; version: number; reload: () => void; open: (b: Stay) => void; onOpen: (id: string) => void; messages: GuestMessage[] }
export default function BookedByDate(p: Props) {
  const tab = (p.view.booked ?? 'in') as BookedTab, now = today(), month = tab === 'today' ? now.slice(0, 7) : p.view.bookedMonth ?? now.slice(0, 7)
  const go = (booked: BookedTab) => p.setView(v => ({ ...v, booked }))
  return <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    <div className="bh-pills" role="group" aria-label="Booking date view" style={{ marginBottom: 16 }}>
      {([['in', 'Check-in today'], ['next', 'Check-in tomorrow'], ['later', 'Future bookings'], ['month', 'Month'], ['today', 'Booked today'], ['due', 'Payment reminders']] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => go(k)}>{n}</button>)}
    </div>
    {tab === 'in' || tab === 'next' || tab === 'later' ? <CheckIns key={tab} {...p} tab={tab} /> : tab === 'due' ? <Reminders {...p} /> : <Made key={tab + month} {...p} month={month} day={tab === 'today' ? now : ''} />}
  </>
}

/** Bookings made in one month, or on one day of it */
function Made({ content, setView, version, reload, open, month, day }: Props & { month: string; day: string }) {
  const [res, setRes] = useState<ApiResult<Booked[]> | null>(null), [again, setAgain] = useState(0)
  useEffect(() => { let on = true; api<Booked[]>(`/api/v1/admin/platform-bookings/booked?month=${month}`).then(r => { if (on) setRes(r) }); return () => { on = false } }, [month, version, again])
  const rows = res?.ok ? res.data.filter(b => !day || b.bookedOn === day) : [], live = rows.filter(b => !isOff(b)), off = rows.length - live.length
  const online = live.filter(b => b.kind === 'platform').length, owing = live.filter(b => b.kind === 'direct' && b.amount > b.received)
  const num = (n: string | number) => (res?.ok ? n : '…'), to = (m: string) => setView(v => ({ ...v, bookedMonth: m })), current = today().slice(0, 7)
  return <>
    {day ? <h2 className="bbd-title">Booked today, {fmtDay(day)}</h2> : <div className="bbd-nav">
      <button type="button" className="ab" aria-label="Previous month" onClick={() => to(move(month, -1))}>←</button>
      <h2 className="bbd-title" aria-live="polite">{monthName(month)}</h2>
      <button type="button" className="ab" aria-label="Next month" disabled={month >= current} onClick={() => to(move(month, 1))}>→</button>
      {month !== current && <button type="button" className="ab" onClick={() => to(current)}>This month</button>}
    </div>}
    {res && !res.ok ? <Notice {...res} onRetry={() => setAgain(n => n + 1)} /> : <>
      <div className="bh-stats">
        <Tile label={day ? 'Bookings made today' : 'Bookings made'} value={num(live.length)} sub={`${live.length - online} offline, ${online} online${off ? `. Not counted: ${off} cancelled or no-show` : ''}`} />
        <Tile label="Booking amount" value={num(rupees(live.reduce((n, b) => n + b.amount, 0)))} sub="Before platform commission" />
        <Tile label="Balance to collect" value={num(rupees(owing.reduce((n, b) => n + b.amount - b.received, 0)))} sub={owing.length ? `from ${count(owing.length, 'offline booking')}` : 'Nothing left to collect'} />
      </div>
      {!res ? <Skeleton kind="lines" /> : !rows.length ? <EmptyState plain icon="📅" title={day ? 'No bookings made today yet.' : `No bookings were made in ${monthName(month)}.`} />
        : Array.from(new Set(rows.map(b => b.bookedOn))).map(d => { const list = rows.filter(b => b.bookedOn === d); return (
          <div key={d} className="bh-group">
            {!day && <h3>Booked on {fmtDay(d)}<em>{count(list.length, 'booking')}</em></h3>}
            <Rows rows={list} label={`Booked on ${fmtDay(d)}`} onOpen={open} onChanged={reload} colorOf={id => propertyColor(content.properties, id)} />
          </div>) })}
    </>}
  </>
}

/** Guests with money left to pay: one click sends the reminder with the amount and the payment link */
function Reminders({ version, onOpen, messages, content }: Props) {
  const text = (b: Due) => fillMessage(messages.find(m => m.id === 'payment')!.text, content.properties.find(p => p.id === b.propertyId), b, today())
  const [res, setRes] = useState<ApiResult<Due[]> | null>(null)
  const [busy, setBusy] = useState(''), [news, setNews] = useState<{ id: string; ok: boolean; text: string } | null>(null)
  const load = useCallback(() => { api<Due[]>('/api/v1/admin/bookings/due').then(r => setRes(old => (!r.ok && old?.ok && r.status !== 401 ? old : r))) }, [])
  // back from WhatsApp or another tab: the amounts in the messages must be the ones of now
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load) }, [load, version])
  const email = async (b: Due) => {
    setBusy(b.id); setNews(null)
    const r = await api<Sent>(`/api/v1/admin/bookings/${b.id}/reminder/email`, { method: 'POST' })
    setBusy('')
    setNews({ id: b.id, ok: r.ok && !!r.data.sent, text: !r.ok ? r.error : !r.data.sent ? `Not emailed: ${r.data.reason}` : `Reminder emailed to ${[r.data.to, ...(r.data.cc ?? [])].join(', ')}.${r.data.refused?.length ? ` Not accepted: ${r.data.refused.join(', ')}. Check these addresses.` : ''}` })
    load()
  }
  const whatsapp = async (e: React.MouseEvent, b: Due) => {
    if (isViewer()) e.preventDefault()
    const r = await api(`/api/v1/admin/bookings/${b.id}/reminder/whatsapp`, { method: 'POST' })
    setNews({ id: b.id, ok: r.ok, text: r.ok ? 'WhatsApp opened with the reminder. Press send in the chat, then click “Mark as sent” here.' : r.error })
    load()
  }
  if (!res) return <Skeleton kind="lines" />
  if (!res.ok) return <Notice {...res} onRetry={load} />
  const rows = res.data, now = today(), groups = [['Stay is over', rows.filter(b => b.checkOut < now)], ['Upcoming and current stays', rows.filter(b => b.checkOut >= now)]] as const
  return <>
    <div className="bh-stats">
      <Tile label="Balance to collect" value={rupees(rows.reduce((n, b) => n + b.balance, 0))} sub={rows.length ? `from ${count(rows.length, 'offline booking')}` : 'Every offline booking is paid in full'} />
    </div>
    {!rows.length ? <EmptyState plain icon="✅" title="Nobody has a balance to pay." /> : <p className="bbd-hint">The guest gets the amount left, the booking details and the payment link. An email goes out at once; WhatsApp opens with the message ready and you press send. Change the WhatsApp text in Details → Messages.</p>}
    {groups.filter(g => g[1].length).map(([name, list]) => (
      <div key={name} className="bh-group">
        <h3>{name}<em>{count(list.length, 'guest')}</em></h3>
        <ul className="bbd-due" aria-label={name}>{list.map(b => (
          <li key={b.id} aria-label={b.guestName}>
            <div className="bbd-who"><button type="button" onClick={() => onOpen(b.id)}>{b.guestName}</button><span>{b.propertyCode}, {b.ref}</span><span>{fmtDay(b.checkIn)} to {fmtDay(b.checkOut)}</span></div>
            <div className="bbd-left"><b>{rupees(b.balance)} left</b><span>Paid {rupees(b.paid)} of {rupees(b.total)}</span></div>
            <div className="bbd-acts">
              {eachPhone([b.phone, ...b.morePhones]).map((n, i) => <a key={n} className={i ? 'ab' : 'ab ab-primary'} href={waLink(n, text(b))} target="_blank" rel="noreferrer" onClick={e => whatsapp(e, b)}>{i ? `WhatsApp to ${n}` : 'Remind on WhatsApp'}</a>)}
              {b.email && <button type="button" className="ab" disabled={!!busy} onClick={() => email(b)}>{busy === b.id ? 'Sending…' : 'Remind by email'}</button>}
              {b.money?.qr && <CopyQr src={b.money.qr} onDone={(ok, text) => setNews({ id: b.id, ok, text })} />}
            </div>
            {(b.remindedAt || !b.upi) && <div className="bbd-foot">
              {b.remindedAt && (b.remindedVia === 'email' ? <Badge text={`Payment reminder emailed ${fmt(b.remindedAt)}`} tone="gray" /> : <SentMark b={b} what="reminder" openedAt={b.remindedAt} doneAt={b.remindedDoneAt} onDone={error => { setNews(error ? { id: b.id, ok: false, text: error } : null); load() }} />)}
              {!b.upi && <span>No UPI ID or QR code in this booking, so the reminder has no payment link. Open the booking and click Edit to add it.</span>}
            </div>}
            {news?.id === b.id && <p role="status" className={news.ok ? 'ok' : ''}>{news.text}</p>}
          </li>))}</ul>
      </div>))}
  </>
}

const CSS = `
.bbd-nav{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:14px}.bbd-nav .ab{min-width:44px;min-height:44px}
.bh .bbd-title{margin:0;font-size:20px;color:#1f3d2b}.bh>.bbd-title{margin-bottom:14px}
.bbd-hint{margin:0 0 4px;font-size:14px;line-height:1.5;color:#5b4f3e}
.bbd-due{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.bbd-due li{display:flex;flex-wrap:wrap;align-items:center;gap:14px 24px;padding:18px 20px;border:1px solid #ece4d6;border-radius:14px;background:#fff}
.bbd-who{flex:1 1 260px;min-width:0}.bbd-left{flex:0 0 170px}.bbd-who,.bbd-left{display:grid;gap:5px;justify-items:start;line-height:1.45}
.bbd-due :is(.bbd-who,.bbd-left)>span{display:block;font-size:14px;color:#6b5e4b;overflow-wrap:anywhere}
.bbd-who button{padding:2px 0;border:0;background:none;font:inherit;font-size:17px;font-weight:700;line-height:1.3;color:#1f3d2b;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.bbd-who button::after{content:' ›';color:#a08a5f}.bbd-who button:hover{text-decoration:underline;text-underline-offset:3px}
.bbd-who button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
.bbd-left b{font-size:17px;color:#a3352a}.bbd-left.paid b{color:#1f5f35}.bbd-who a{color:#1f3d2b;font-weight:600}
.bbd-more{flex-basis:100%;min-width:0}.bbd-more[hidden]{display:none}
.bbd-fill{padding:2px 4px;border:0;background:none;font:inherit;font-weight:700;color:#1f3d2b;text-decoration:underline;cursor:pointer}.bbd-fill:focus-visible{outline:3px solid #c9a24a}
.bbd-pay{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px;padding:14px;border-radius:12px;background:#f6faf7;border:1px solid #d5e4da}.bbd-pay label{flex:0 1 200px;font-size:14px;font-weight:600;color:#3b3328}.bbd-pay :is(input,select){display:block;width:100%;height:44px;box-sizing:border-box;margin-top:6px;padding:0 12px;border:1px solid #d9d0c1;border-radius:10px;background:#fff;font:400 16px/1.2 inherit;font-family:inherit}.bbd-pay :is(input,select):focus-visible{outline:3px solid #c9a24a;outline-offset:1px}.bbd-pay .ab{min-height:44px}
.bbd-acts{display:flex;flex-wrap:wrap;gap:8px}.bbd-acts .ab{min-height:44px;text-decoration:none}
.bbd-foot{flex-basis:100%;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13px;color:#7a4e0d}
.bbd-sent{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px 8px}.bbd-sent>span{white-space:normal!important}.bbd-sent .ab{min-height:40px;padding:0 12px;font-size:13px}.bbd-sent .bbd-fill{min-height:40px;padding:0 6px;font-size:13px}
.bbd-due p{flex-basis:100%;margin:0;padding:10px 12px;border-radius:10px;background:#fbe7c6;color:#7a4e0d;font-size:14px}.bbd-due p.ok{background:#d9f2e0;color:#1f5f35}
/* wide screens: amounts and buttons start at the same place in every card */
@media (min-width:1180px){.bbd-due li>.bbd-acts{flex:0 0 600px}}
@media (max-width:640px){.bbd-left{flex:1 1 100%}.bbd-acts{width:100%}.bbd-acts .ab{flex:1 1 140px}}
`
