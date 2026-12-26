'use client'
// Booking ID box: property code and month of check-in are fixed, only the number is typed (FM001-JAN-001).
// Same behaviour as the property code: next free number by itself, a used number says who has it. Rules: server booking.ref.js.
import { useCallback, useEffect, useId, useState } from 'react'
import { api } from './BackendPanels'
import { padDigits } from './CodeInput'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const G = '#1f3d2b'
type Used = { id: string; ref: string; guestName: string }
/** "FM001", "2027-01-10" → "FM001-JAN-"; '' while something is missing */
export const idPrefix = (code: string | undefined, checkIn: string) => {
  const m = MONTHS[Number(checkIn.slice(5, 7)) - 1]
  return m && /^(FM|HL|AB)\d{3,4}$/.test(code ?? '') ? `${code}-${m}-` : ''
}

export function useBookingId(prefix: string, booking?: { id: string; ref: string }) {
  const [used, setUsed] = useState<Used[]>([])
  const [typed, setTyped] = useState<string | null>(null) // null = by itself (new booking) / not changed (edit)
  const reload = useCallback(() => { api<Used[]>('/api/v1/admin/bookings/refs').then(r => { if (r.ok) setUsed(r.data) }) }, [])
  useEffect(reload, [reload])
  const others = used.filter(u => u.id !== booking?.id), nums = new Set(others.filter(u => prefix && u.ref.startsWith(prefix)).map(u => Number(u.ref.slice(prefix.length))))
  let n = Math.max(0, ...Array.from(nums)) + 1
  if (n > 9999) for (n = 1; nums.has(n);) n++
  // the booking already has a fitting ID: that one is its suggestion
  const own = booking && prefix && booking.ref.startsWith(prefix) ? booking.ref : '', suggested = own || (prefix ? prefix + padDigits(String(n)) : '')
  const full = !prefix ? (typed === null ? booking?.ref ?? '' : '') : typed !== null ? (Number(typed) ? prefix + padDigits(typed.replace(/^0+/, '')) : '') : booking ? booking.ref : suggested
  const takenBy = typed !== null && full ? others.find(u => u.ref === full)?.guestName : undefined
  const problem = typed === null || !prefix ? '' : !full ? `Booking ID: enter a number, e.g. ${suggested}` : takenBy ? `Booking ID ${full} is already used by ${takenBy}.` : ''
  return { prefix, old: booking?.ref, fits: !booking || !!own, typed, setTyped, suggested, full, problem, reload, send: prefix && typed !== null && full && full !== booking?.ref ? full : undefined }
}

export default function BookingIdInput({ id: b, missing, onChange }: { id: ReturnType<typeof useBookingId>; missing: '' | 'property' | 'date'; onChange: () => void }) {
  const uid = useId(), change = (v: string | null) => { b.setTyped(v); onChange() }
  const link = (text: string, v: string | null) => <button type="button" onClick={() => change(v)} style={{ border: `1px dashed ${G}`, background: '#fff', color: G, borderRadius: 999, padding: '5px 12px', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>{text}</button>
  const num = (ref: string) => ref.slice(b.prefix.length), locked = !!b.old && b.typed === null
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '8px 0 0', fontSize: 13, color: '#6b5e4b' }
  const boxed: React.CSSProperties = { padding: '10px 12px', fontSize: 15, letterSpacing: '.04em' }
  return (
    <div style={{ marginTop: 16 }}>
      {b.prefix && !locked
        ? <label htmlFor={uid} style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#3f3526', margin: '0 0 6px' }}>Booking ID</label>
        : <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#3f3526', margin: '0 0 6px' }}>Booking ID</span>}
      {b.prefix && !locked ? <>
        <div style={{ display: 'flex', maxWidth: 340, border: `1px solid ${b.problem ? '#b91c1c' : '#e4dccf'}`, borderRadius: 10, background: '#fffdf9', overflow: 'hidden' }}>
          <span style={{ ...boxed, display: 'flex', alignItems: 'center', background: '#f3ede3', color: G, fontWeight: 700, borderRight: '1px solid #e4dccf', whiteSpace: 'nowrap' }}>{b.prefix}</span>
          <input id={uid} className="code-in" inputMode="numeric" autoComplete="off" maxLength={4} aria-invalid={!!b.problem} aria-describedby={uid + 'h'} value={b.typed ?? num(b.suggested)}
            onChange={e => change(e.target.value.replace(/\D/g, '').slice(0, 4))} onBlur={() => { if (b.typed && b.full) b.setTyped(num(b.full)) }}
            style={{ ...boxed, flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontFamily: 'inherit' }} />
        </div>
        <div id={uid + 'h'} role={b.problem ? 'alert' : undefined} style={row}>
          {b.problem ? <><span style={{ color: '#b91c1c', fontWeight: 600 }}>⚠ {b.problem}</span>{link(`Use ${b.suggested}`, b.old ? num(b.suggested) : null)}</>
            : <span>{b.typed === null ? 'Next free number. You can type another one.' : `✓ ${b.full} is free.`}</span>}
          {b.old && link(`Keep ${b.old}`, null)}
        </div>
      </> : b.old ? <>
        <div style={{ ...row, margin: 0 }}><b style={{ fontSize: 16, color: G }}>{b.old}</b>{b.prefix && link(b.fits ? 'Change' : `Use ${b.suggested}`, num(b.suggested))}</div>
        {b.prefix && !b.fits && !b.old.startsWith('BS-') && <p role="status" style={{ ...row, color: '#8a5a12', fontWeight: 600 }}>⚠ This booking is now {b.prefix.slice(0, -1)}. The ID stays {b.old} unless you change it.</p>}
      </> : <p style={{ ...row, margin: 0, fontSize: 14 }}>{missing === 'property' ? 'Made by itself when you choose the property and check-in date, e.g. FM001-JAN-001.' : missing === 'date' ? 'Choose the check-in date below: the ID is made from the property and the month.' : 'Made when you save.'}</p>}
    </div>
  )
}
