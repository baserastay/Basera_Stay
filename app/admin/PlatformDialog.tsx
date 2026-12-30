'use client'
// Add / edit a booking that came from another site (Airbnb, MakeMyTrip…). Used in Bookings and in Availability.
import { useEffect, useId, useRef, useState } from 'react'
import type { PropertyItem } from '@/lib/types'
import { isHotelStay } from '@/lib/urls'
import { addDays, adminDateError, CLEARED, isDate, liveDateError, localToday, MAX_DATE, MIN_DATE, outdated, stayProblems } from '@/lib/stayDates'
import { amountProblem, countProblem, numberOf, typedNumber } from '@/lib/amounts'
import { limitProblem } from '@/lib/bookingLimits'
import { isMobile, isName, MOBILE_WRONG, NAME_WRONG } from '@/lib/phones'
import { api } from './BackendPanels'
import { ask } from './askDialog'
import { markNoShow, platformKept, removePlatformBooking, undoCancel, undoNoShow } from './noShow'

const BASE = '/api/v1/admin/platform-bookings'
const PLATFORMS = ['Airbnb', 'MakeMyTrip', 'Goibibo', 'Booking.com', 'Agoda', 'MyTravaly', 'OYO', 'Website']
const PAYMENT = ['Paid to the platform', 'Pay at the property', 'Partly paid'] // same as server platform.js
export type PlatformBooking = { id?: string; propertyId: string; room: string; platform: string; reference: string; guestName: string; phone: string; email?: string; guests: number; checkIn: string; checkOut: string; amount: number | string; commission: number; notes: string; rooms?: number; paymentStatus?: string; bookedAt?: string | null; updatedAt?: string; status?: string; noShowKept?: number | null; synced?: string /* came in by itself through the Channel Manager */ }
/** Came in from a calendar link, which gives only the dates, and nobody has filled in the guest yet (names given in server channel.sync.js) */
export const detailsMissing = (b: { synced?: string; platform: string; guestName: string }) => !!b.synced && (b.guestName === `${b.platform} guest` || b.guestName.startsWith(`${b.platform} (dates `))
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

export default function PlatformDialog({ start, properties, replacesBlock, onSaved, onClose }: { start: Partial<PlatformBooking>; properties: PropertyItem[]; replacesBlock?: boolean /* these dates were blocked by hand for this booking */; onSaved: (b: PlatformBooking) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const uid = useId()
  const other = !!start.platform && !PLATFORMS.includes(start.platform)
  const waiting = detailsMissing({ synced: start.synced, platform: start.platform ?? '', guestName: start.guestName ?? '' }) // everything may stay empty for now
  const [f, setF] = useState({
    propertyId: start.propertyId ?? '', room: start.room ?? '', platform: other ? 'Other' : start.platform ?? '', otherName: other ? start.platform! : '', reference: start.reference ?? '', guestName: waiting ? '' : start.guestName ?? '', phone: start.phone ?? '', email: start.email ?? '',
    guests: start.guests ? String(start.guests) : '', checkIn: start.checkIn ?? '', checkOut: start.checkOut ?? '', amount: start.amount === undefined || (waiting && !Number(start.amount)) ? '' : String(start.amount), commission: start.commission ? String(start.commission) : '', notes: start.notes ?? '', rooms: String(start.rooms || 1), paymentStatus: start.paymentStatus ?? '',
  })
  const first = useRef(JSON.stringify(f))
  // commission typed in ₹ or in % of the booking amount. f.commission is always the rupees: only they are saved
  const [inPct, setInPct] = useState(false)
  const [pct, setPct] = useState('')
  const share = (amount: string, p: string) => (p ? String(Math.round((numberOf(amount) * (Number(p) || 0)) / 100)) : '')
  const typePct = (v: string) => { const p = /^\d{0,3}(\.\d{0,2})?/.exec(v.replace(',', '.').replace(/[^\d.]/g, ''))![0]; setPct(p); set({ commission: share(f.amount, p) }) }
  const showPct = (on: boolean) => { // changing the view never changes the rupees
    const a = numberOf(f.amount), c = numberOf(f.commission)
    if (on && !inPct && share(f.amount, pct) !== f.commission) setPct(a && c ? String(+((c / a) * 100).toFixed(2)) : '')
    setInPct(on)
  }
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [cleared, setCleared] = useState(false) // check-out emptied by a later check-in
  const set = (p: Partial<typeof f>) => {
    const gone = p.checkIn !== undefined && outdated(p.checkIn, f.checkOut)
    if (p.checkIn !== undefined || p.checkOut !== undefined) setCleared(gone)
    setF(x => ({ ...x, ...p, ...(gone && { checkOut: '' }) })); setErr('')
  }
  const dateErr = cleared && !f.checkOut ? CLEARED : liveDateError(f.checkIn, f.checkOut)
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal() }, [])
  const close = async () => {
    if (busy) return
    if (JSON.stringify(f) !== first.current && !(await ask({ title: 'Close without saving?', text: 'What you typed here is lost.', yes: 'Close', no: 'Keep editing' }))) return
    onClose()
  }
  /** the guest came after all: saved at once */
  const undoGone = async () => {
    if (JSON.stringify(f) !== first.current) return setErr('Save your changes first, then undo the no-show.')
    setBusy(true)
    const ok = await undoNoShow({ kind: 'platform', id: start.id!, guestName: start.guestName!, checkIn: start.checkIn!, checkOut: start.checkOut! })
    setBusy(false)
    if (ok) onSaved({ ...start, noShowKept: null } as PlatformBooking)
  }
  const undoCancelled = async () => {
    if (JSON.stringify(f) !== first.current) return setErr('Save your changes first, then undo the cancellation.')
    setBusy(true)
    const ok = await undoCancel({ kind: 'platform', id: start.id!, ref: start.reference ?? '', source: start.platform, guestName: start.guestName!, checkIn: start.checkIn!, checkOut: start.checkOut! })
    setBusy(false)
    if (ok) onSaved(start as PlatformBooking)
  }
  /** saved at once, with the saved amounts: typed changes must be saved first */
  const markGone = async () => {
    if (JSON.stringify(f) !== first.current) return setErr('Save your changes first, then mark that the guest did not come.')
    const amount = Number(start.amount) || 0
    setBusy(true)
    const ok = await markNoShow({ kind: 'platform', id: start.id!, guestName: start.guestName!, checkIn: start.checkIn!, checkOut: start.checkOut!, max: amount,
      suggested: platformKept(amount, start.commission ?? 0, start.paymentStatus) })
    setBusy(false)
    if (ok) onSaved(start as PlatformBooking)
  }
  const remove = async () => {
    setBusy(true)
    const ok = await removePlatformBooking({ id: start.id!, platform: start.platform!, guestName: start.guestName!, synced: start.synced }, setErr)
    setBusy(false)
    if (ok) onSaved(start as PlatformBooking)
  }
  const prop = properties.find(p => p.id === f.propertyId)
  const rooms = (prop?.roomTypes ?? []).map(r => r.name).filter(Boolean)
  const synced = !!start.synced, gone = start.status === 'cancelled' // synced: property, site, number and dates are decided there
  const keep = numberOf(f.amount) - numberOf(f.commission)
  const pctBad = inPct && Number(pct) > 100 ? 'The commission cannot be more than 100%.' : ''
  const wrong: Partial<Record<keyof typeof f, string>> = { amount: amountProblem(f.amount), commission: amountProblem(f.commission), guests: countProblem(f.guests), rooms: countProblem(f.rooms), guestName: f.guestName.length > 1 && !isName(f.guestName) ? `${NAME_WRONG}.` : '' }
  // more than the property has; a saved booking is only checked again when these numbers were changed (same on the server)
  const same = !!start.id && start.propertyId === f.propertyId && (start.room ?? '') === f.room && String(start.rooms || 1) === f.rooms && (start.guests ? String(start.guests) : '') === f.guests
  const tooMany = rooms.length > 0 && f.rooms && !countProblem(f.rooms) && !numberOf(f.rooms) ? 'At least 1 room.' : same ? '' : limitProblem(prop, { room: rooms.includes(f.room) ? f.room : '', rooms: rooms.length ? numberOf(f.rooms) || 1 : 1, people: numberOf(f.guests) })
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); e.stopPropagation()
    if (busy) return
    const badDate = stayProblems(f.checkIn, f.checkOut)[0]; if (badDate) return setErr(adminDateError(badDate))
    const bad = Object.values(wrong).find(Boolean); if (bad) return setErr(bad)
    if (!waiting || f.guestName.trim()) if (!isName(f.guestName)) return setErr(`${NAME_WRONG}.`)
    if (f.phone.trim() && !isMobile(f.phone)) return setErr(`${MOBILE_WRONG}, or leave it empty.`)
    if (tooMany) return setErr(tooMany)
    if (pctBad) return setErr(pctBad)
    if (keep < 0) return setErr('The commission cannot be more than the booking amount.')
    const { otherName, rooms: many, ...rest } = f
    const body = { ...rest, ...(waiting && { guestName: f.guestName.trim() || start.guestName!, amount: f.amount || '0' }), platform: f.platform === 'Other' ? otherName : f.platform, room: rooms.includes(f.room) ? f.room : '', rooms: rooms.length ? Number(many) : 1 }
    const send = (extra: object) => api<PlatformBooking>(start.id ? `${BASE}/${start.id}` : BASE, { method: start.id ? 'PUT' : 'POST', body: JSON.stringify({ ...body, ...extra }) })
    const own = { ...(replacesBlock && { replacesBlock: true }), ...(start.id && start.updatedAt && { seenAt: start.updatedAt }) }
    setBusy(true)
    let r = await send(own)
    if (!r.ok && r.status === 409) {
      if (!(await ask({ title: 'Possible double booking', text: <><p style={{ margin: '0 0 10px' }}>{r.error}</p><p style={{ margin: 0 }}>Save this booking anyway?</p></>, yes: 'Save anyway', no: 'Go back' }))) return setBusy(false)
      r = await send({ ...own, allowOverlap: true })
    }
    setBusy(false)
    if (r.ok) onSaved(r.data); else setErr(r.error)
  }
  const field = (k: keyof typeof f, label: string, rest: React.InputHTMLAttributes<HTMLInputElement> = {}, clean = (v: string) => v) => (
    <div><label htmlFor={uid + k}>{label}{rest.required ? ' *' : ''}</label><input id={uid + k} autoComplete="off" value={f[k]} onChange={e => set({ [k]: clean(e.target.value) })} aria-invalid={!!wrong[k]} {...rest} />{wrong[k] && <p role="alert" className="pfd-bad">{wrong[k]}</p>}</div>
  )
  return (
    <dialog ref={box} className="pfd" aria-labelledby={uid + 't'} onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); close() }}>
      <style dangerouslySetInnerHTML={{ __html: PFD_CSS }} />
      <form onSubmit={save}>
        <div className="pfd-head"><h2 id={uid + 't'}>{waiting && !gone ? 'Fill in the guest details' : start.id ? 'Edit platform booking' : 'Add platform booking'}</h2><button type="button" className="pfd-x" aria-label="Close" onClick={close}>✕</button></div>
        <div className="pfd-body">
          {gone && <div className="wide pfd-gone"><span>This booking is cancelled. It takes no dates.</span><button type="button" disabled={busy} onClick={undoCancelled}>Undo cancellation</button></div>}
          {!gone && start.id && start.noShowKept != null && <div className="wide pfd-gone"><span>The guest did not come. You kept <b>{rupees(start.noShowKept)}</b> and the dates are free again.</span>
            <button type="button" disabled={busy} onClick={undoGone}>Undo no-show</button></div>}
          {synced && <p className="wide pfd-note">{waiting ? `The dates came from ${start.platform} by themselves and are already blocked. Fill in what you know now, the rest later.` : `This booking came in by itself. Its property${start.reference ? ', dates and number' : ' and dates'} can only be changed on ${start.platform}.`}{start.bookedAt ? ` Received: ${new Date(start.bookedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.` : ''}</p>}
          <div className="wide"><label htmlFor={uid + 'p'}>Property *</label>
            <select id={uid + 'p'} required disabled={synced} value={f.propertyId} onChange={e => set({ propertyId: e.target.value, room: '' })}>
              <option value="" disabled>Choose…</option>
              {f.propertyId && !prop && <option value={f.propertyId}>Deleted property</option>}
              {properties.map(p => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}
            </select></div>
          {rooms.length > 0 && <div><label htmlFor={uid + 'r'}>Room category</label>
            <select id={uid + 'r'} value={f.room} onChange={e => set({ room: e.target.value })}><option value="">Not chosen</option>{Array.from(new Set(rooms)).map(r => <option key={r}>{r}</option>)}</select></div>}
          {rooms.length > 0 && field('rooms', 'Number of rooms', { required: true, inputMode: 'numeric' }, v => typedNumber(v, 3))}
          <div className={f.platform === 'Other' ? '' : 'wide'}><label htmlFor={uid + 's'}>Platform *</label>
            <select id={uid + 's'} required disabled={synced} value={f.platform} onChange={e => set({ platform: e.target.value })}><option value="" disabled>Choose…</option>{[...PLATFORMS, 'Other'].map(x => <option key={x}>{x}</option>)}</select></div>
          {f.platform === 'Other' && field('otherName', 'Platform name', { required: true, disabled: synced, minLength: 2, maxLength: 40 })}
          {field('checkIn', 'Check-in', { type: 'date', required: true, disabled: synced, min: MIN_DATE, max: MAX_DATE, 'aria-invalid': !!dateErr })}
          {field('checkOut', 'Check-out', { type: 'date', required: true, disabled: synced, min: addDays(f.checkIn, 1) || MIN_DATE, max: addDays(f.checkIn, 365) || MAX_DATE, 'aria-invalid': !!dateErr })}
          {dateErr ? <p role="alert" className="wide pfd-bad">{dateErr}</p> : !start.id && isDate(f.checkIn) && f.checkIn < localToday() && <p role="status" className="wide pfd-note">This check-in is in the past. That is fine for writing down an old booking.</p>}
          {field('guestName', 'Guest name', { required: !waiting, minLength: 2, maxLength: 100 })}
          {field('phone', 'Mobile number', { inputMode: 'tel', maxLength: 20 }, v => v.replace(/[^\d+\s-]/g, ''))}
          <div className="wide">{field('email', 'Email', { type: 'email', maxLength: 200 })}</div>
          {field('amount', 'Booking amount (₹)', { required: !waiting, inputMode: 'numeric', onChange: e => { const amount = typedNumber(e.target.value); set({ amount, ...(inPct && pct && { commission: share(amount, pct) }) }) } })}
          <div>
            <label htmlFor={uid + 'commission'}>Platform commission</label>
            <div className="pfd-unit">
              <input id={uid + 'commission'} autoComplete="off" inputMode={inPct ? 'decimal' : 'numeric'} placeholder="0" value={inPct ? pct : f.commission} onChange={e => (inPct ? typePct(e.target.value) : set({ commission: typedNumber(e.target.value) }))} aria-invalid={!!(pctBad || wrong.commission)} aria-describedby={inPct ? uid + 'rs' : undefined} />
              <div role="group" aria-label="Enter the commission in">{([[false, '₹', 'Rupees'], [true, '%', 'Percentage']] as const).map(([on, sign, name]) => <button key={sign} type="button" aria-label={name} title={name} aria-pressed={inPct === on} onClick={() => showPct(on)}>{sign}</button>)}</div>
            </div>
            {inPct && <p id={uid + 'rs'} className="pfd-note" style={{ marginTop: 6 }}>{pct && !numberOf(f.amount) ? 'Enter the booking amount first.' : `= ${rupees(numberOf(f.commission))}`}</p>}
            {(pctBad || wrong.commission) && <p role="alert" className="pfd-bad">{pctBad || wrong.commission}</p>}
          </div>
          <p className="wide pfd-keep">You keep <b style={keep < 0 ? { color: '#b42318' } : undefined}>{rupees(keep)}</b></p>
          {field('guests', 'Number of guests', { inputMode: 'numeric' }, v => typedNumber(v, 3))}
          {field('reference', 'Booking number on the platform', { maxLength: 60, disabled: synced && !!start.reference })}
          {tooMany && <p role="alert" className="wide pfd-bad">{tooMany}</p>}
          <div className="wide"><label htmlFor={uid + 'pay'}>Payment status</label><select id={uid + 'pay'} value={f.paymentStatus} onChange={e => set({ paymentStatus: e.target.value })}><option value="">Not known</option>{PAYMENT.map(x => <option key={x}>{x}</option>)}</select></div>
          <div className="wide">{field('notes', 'Notes', { maxLength: 1000 })}</div>
          <p className="wide pfd-note">{prop && isHotelStay(prop) ? 'Hotel: choose the room category. It closes on the website when all its rooms are booked.' : 'These nights are shown as booked on the website as soon as you save.'}</p>
        </div>
        <div className="pfd-foot">
          {err && <p role="alert">{err}</p>}
          {start.id && !gone && start.noShowKept == null && <button type="button" disabled={busy} onClick={markGone}>Guest did not come</button>}
          {start.id && !(gone && synced) && <button type="button" className="del" disabled={busy} onClick={remove}>Remove booking</button>}
          <button type="button" onClick={close}>Cancel</button><button className="go" disabled={busy}>{busy ? 'Saving…' : 'Save booking'}</button>
        </div>
      </form>
    </dialog>
  )
}

export const PFD_CSS = `
.pfd{border:none;padding:0;margin:auto;width:min(600px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);border-radius:18px;box-shadow:0 25px 60px rgba(0,0,0,.3);background:#fff;color:#2b2b2b;overflow:hidden}
.pfd::backdrop{background:rgba(20,20,20,.55)}
.pfd *{box-sizing:border-box}
.pfd form{display:flex;flex-direction:column;max-height:calc(100dvh - 24px)}
.pfd-head{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;border-bottom:1px solid #ece4d6}
.pfd h2{margin:0;padding:0;border:none;font-size:19px;color:#1f3d2b}.pfd h2::before,.pfd h2::after{content:none}
.pfd-body{padding:20px 24px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.pfd-body>*{min-width:0}.pfd .wide{grid-column:1/-1}
.pfd label{display:block;font-size:13px;font-weight:600;color:#3f3526;margin-bottom:6px}
.pfd input,.pfd select{width:100%;height:44px;padding:0 12px;border:1px solid #cfc4b0;border-radius:10px;font:inherit;font-size:16px;background:#fffdf9;color:inherit}
.pfd :is(input,select,button):focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
.pfd-unit{display:flex;gap:8px}.pfd-unit input{flex:1;min-width:0}.pfd-unit>div{display:flex;flex:none;border:1px solid #cfc4b0;border-radius:10px;overflow:hidden}
.pfd-unit button{width:44px;height:42px;padding:0;border:none;border-radius:0;background:#fffdf9;color:#3f3526;font:inherit;font-size:16px;font-weight:700;cursor:pointer}.pfd-unit button[aria-pressed=true]{background:#1f3d2b;color:#fff}.pfd-unit button:focus-visible{outline-offset:-3px}
.pfd-keep{margin:0;padding:10px 14px;border-radius:10px;background:#eef3ec;font-size:14px}.pfd-keep b{font-size:17px;margin-left:6px;color:#1f5f35}
.pfd-gone{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:10px;background:#fbe7c6;color:#6b4510;font-size:14px}.pfd-gone button{min-height:42px;padding:0 14px;border:1px solid #d9b777;border-radius:10px;background:#fff;color:#3b3328;font:inherit;font-weight:600;cursor:pointer}
.pfd-bad{margin:0;color:#b42318;font-size:14px;font-weight:600}
.pfd-note{margin:0;font-size:13px;color:#6b5e4b}
.pfd-foot{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;padding:16px 24px;border-top:1px solid #ece4d6}
.pfd-foot p{flex-basis:100%;margin:0;color:#b42318;font-size:14px;font-weight:600}
.pfd-foot button{min-height:44px;padding:0 18px;border-radius:10px;border:1px solid #d9cdb8;background:#fff;color:#3b3328;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.pfd-foot .del{margin-right:auto;color:#b42318;border-color:#f3d1cc}
.pfd-foot:has(.del) button{padding:0 12px;font-size:14.5px;white-space:nowrap}
@media (max-width:640px){.pfd-foot:has(.del) button{flex:1 1 40%;margin:0;padding:0 8px}}
.pfd-foot .go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.pfd-x{width:44px;height:44px;margin:-10px -10px -10px 0;border:none;background:none;font-size:17px;color:#6b5e4b;cursor:pointer;border-radius:10px}
@media (max-width:480px){.pfd-body{grid-template-columns:1fr;padding:16px}.pfd-head,.pfd-foot{padding:14px 16px}.pfd-foot button{flex:1}}
`
