// "Guest did not come": frees the dates and keeps only the money the owner really kept. Used in Bookings, Availability and the report.
import { ask, askText, tell } from './askDialog'
import { api, fmtDay, type ApiResult } from './BackendPanels'

const URLS = { direct: '/api/v1/admin/bookings', platform: '/api/v1/admin/platform-bookings' }
type Stay = { kind: 'direct' | 'platform'; id: string; guestName: string; checkIn: string; checkOut: string }
const send = (b: Stay, body: object) => api(`${URLS[b.kind]}/${b.id}/no-show`, { method: 'PATCH', body: JSON.stringify(body) })
const done = (r: ApiResult<unknown>) => { if (!r.ok) tell('That did not work', r.error); return r.ok }

/** a guest can only be missing from the check-in day on */
export const canBeNoShow = (checkIn: string) => checkIn <= new Date().toLocaleDateString('en-CA')
/** suggested = what was already received; max = the full booking amount. true = saved */
export async function markNoShow(b: Stay & { suggested: number; max: number }): Promise<boolean> {
  const v = await askText({
    title: 'Guest did not come?', rows: [['Guest', b.guestName], ['Stay', `${fmtDay(b.checkIn)} to ${fmtDay(b.checkOut)}`]],
    text: 'The dates become available on the website again. The report counts only the amount you keep. You can undo this later.', yes: 'Mark as no-show', no: 'Go back',
    input: {
      label: 'Amount you keep (₹)', value: String(b.suggested), hint: 'Money received and not refunded. Enter 0 if you returned everything.',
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
