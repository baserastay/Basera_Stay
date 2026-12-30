// "Guest did not come": frees the dates and keeps only the money the owner really kept. Used in Bookings: on every row, on the page of an offline booking and in the window of a platform booking.
import { useState } from 'react'
import { ask, askText, tell } from './askDialog'
import { api, fmtDay, type ApiResult } from './BackendPanels'

const URLS = { direct: '/api/v1/admin/bookings', platform: '/api/v1/admin/platform-bookings' }
type Stay = { kind: 'direct' | 'platform'; id: string; guestName: string; checkIn: string; checkOut: string }
const send = (b: Stay, body: object) => api(`${URLS[b.kind]}/${b.id}/no-show`, { method: 'PATCH', body: JSON.stringify(body) })
const done = (r: ApiResult<unknown>) => { if (!r.ok) tell('That did not work', r.error); return r.ok }

/** suggested = what was already received ('' = not known: must be typed); max = the full booking amount. true = saved */
export async function markNoShow(b: Stay & { suggested: number | ''; max: number }): Promise<boolean> {
  // a guest can only be missing from the check-in day on (India time, same on the server)
  if (b.checkIn > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) {
    await tell('The stay has not begun yet', `“Guest did not come” can be used from the check-in day on (${fmtDay(b.checkIn)}). If the guest already said no, use “${b.kind === 'direct' ? 'Cancel booking' : 'Remove booking'}” to free the dates now.`)
    return false
  }
  const v = await askText({
    title: 'Guest did not come?', rows: [['Guest', b.guestName], ['Stay', `${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}`]],
    text: 'The dates become available on the website again. The report counts only the amount you keep. You can undo this later.' + (b.kind === 'platform' ? ' Nothing changes on the platform itself.' : ''), yes: 'Mark as no-show', no: 'Go back',
    input: {
      label: 'Amount you keep (₹)', value: b.suggested === '' ? '' : String(Math.max(0, Math.min(b.suggested, b.max))), hint: b.max ? 'Money received and not refunded. Enter 0 if you returned everything.' : 'This booking has no amount, so only 0 is possible. To keep money, go back and save the booking amount first.',
      check: x => (!/^\d{1,9}$/.test(x.trim()) ? 'Enter a whole number, 0 or more.' : Number(x) > b.max ? `This cannot be more than the booking amount (₹${b.max.toLocaleString('en-IN')}).` : ''),
    },
  })
  return v === null ? false : done(await send(b, { kept: Number(v) }))
}
/** the guest came after all: the dates are booked again (asks when they were given to someone else meanwhile) */
export async function undoNoShow(b: Stay): Promise<boolean> {
  const r = await send(b, { kept: null })
  if (r.ok || r.status !== 409) return done(r)
  if (!(await ask({ title: 'Possible double booking', text: <><p style={{ margin: '0 0 10px' }}>{r.error}</p><p style={{ margin: 0 }}>Undo the no-show anyway?</p></>, yes: 'Undo anyway', no: 'Go back' }))) return false
  return done(await send(b, { kept: null, allowOverlap: true }))
}
/** what the owner most likely has of a platform booking: '' = not known */
export const platformKept = (amount: number, commission: number, pay?: string): number | '' => (!amount || pay === 'Pay at the property' ? 0 : pay === 'Partly paid' ? '' : amount - commission)

/** Asks, then deletes. true = deleted */
export async function removePlatformBooking(b: { id: string; platform: string; guestName: string; synced?: string }, onError: (m: string) => void): Promise<boolean> {
  if (!(await ask({ title: 'Remove this booking?', rows: [['Platform', b.platform], ['Guest', b.guestName]], text: b.synced ? 'Its dates become available on the website and the connected booking sites. It stays in the list as cancelled. It is not cancelled on the platform itself.' : 'Its dates become available on the website and it leaves the monthly report. This cannot be undone. It is not cancelled on the platform itself.', yes: 'Remove booking', no: 'Keep', danger: true }))) return false
  const r = await api(`${URLS.platform}/${b.id}`, { method: 'DELETE' })
  if (!r.ok) onError(r.error)
  return r.ok
}

type OneStay = Stay & { ref: string; source?: string }
const setStatus = (b: OneStay, body: object) => api(`${URLS[b.kind]}/${b.id}/status`, { method: 'PATCH', body: JSON.stringify(body) })
/** Asks, then cancels: the booking stays in the list as cancelled. true = saved */
export async function cancelBooking(b: OneStay): Promise<boolean> {
  const rows: [string, string][] = [['Booking', b.kind === 'platform' ? [b.source, b.ref].filter(Boolean).join(', ') : b.ref], ['Guest', b.guestName], ['Stay', `${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}`]]
  const text = `Its dates become available on the website${b.kind === 'direct' ? ' and the guests’ ID link stops working' : ''}. You can undo this later.${b.kind === 'platform' ? ` It is not cancelled on ${b.source} itself.` : ''}`
  if (!(await ask({ title: 'Cancel this booking?', rows, text, yes: 'Cancel booking', no: 'Keep booking', danger: true }))) return false
  return done(await setStatus(b, { status: 'cancelled' }))
}
/** the booking counts again and takes its dates (asks when they were given to someone else meanwhile) */
export async function undoCancel(b: OneStay): Promise<boolean> {
  const r = await setStatus(b, { status: 'confirmed' })
  if (r.ok || r.status !== 409) return done(r)
  if (!(await ask({ title: 'Possible double booking', text: <><p style={{ margin: '0 0 10px' }}>{r.error}</p><p style={{ margin: 0 }}>Undo the cancellation anyway?</p></>, yes: 'Undo anyway', no: 'Go back' }))) return false
  return done(await setStatus(b, { status: 'confirmed', allowOverlap: true }))
}

const ICONS = { cancel: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>, gone: <><circle cx="9" cy="7" r="4" /><path d="M2 20c0-3.7 3-6 7-6s7 2.3 7 6M17 8l5 5m0-5-5 5" /></>, undo: <path d="M4 9h10a5 5 0 0 1 0 10h-3M4 9l4-4M4 9l4 4" /> }
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>

type RowStay = Stay & { ref: string; source: string; status: string; noShowKept?: number | null; amount: number; commission: number; received: number; details?: { paymentStatus?: string; synced?: string } | null }
/** the same on a row of a list, for offline and platform bookings: cancel until the stay is over, and "Guest did not come". A cancelled one only has its undo */
export function RowActions({ b, onDone }: { b: RowStay; onDone: () => void }) {
  const [busy, setBusy] = useState<'' | 'cancel' | 'gone'>(''), gone = b.noShowKept != null
  const run = async (which: 'cancel' | 'gone', what: () => Promise<boolean>) => { setBusy(which); const ok = await what(); setBusy(''); if (ok) onDone() }
  const noShow = () => (gone ? undoNoShow(b) : markNoShow({ ...b, max: b.amount, suggested: b.kind === 'direct' ? b.received : platformKept(b.amount, b.commission, b.details?.paymentStatus) }))
  if (b.status === 'cancelled') return <button type="button" className="ab ra-undo" disabled={!!busy} aria-busy={!!busy} title={`The booking of ${b.guestName} counts again`} onClick={() => void run('cancel', () => undoCancel(b))}><Icon name="undo" />Undo cancellation</button>
  return <>
    {!gone && b.checkOut >= new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) && <button type="button" className="ab ra-cancel" disabled={!!busy} aria-busy={busy === 'cancel'} title={`Cancel the booking of ${b.guestName}`} onClick={() => void run('cancel', () => cancelBooking(b))}><Icon name="cancel" />Cancel</button>}
    <button type="button" className={gone ? 'ab ra-undo' : 'ab ra-gone'} disabled={!!busy} aria-busy={busy === 'gone'} title={gone ? `${b.guestName} came after all` : `${b.guestName} did not come`} onClick={() => void run('gone', noShow)}><Icon name={gone ? 'undo' : 'gone'} />{gone ? 'Undo no-show' : 'Guest did not come'}</button>
  </>
}
