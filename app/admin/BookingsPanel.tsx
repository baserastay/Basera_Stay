'use client'
// Admin → Bookings: enter a confirmed booking, get its PDF and links, see the IDs guests uploaded. Uses /api/v1/admin/bookings.
import { cleanEmail } from '@/lib/email'
import { CARETAKER_WRONG, isMobile, isName, isPhoneText, MOBILE_WRONG, NAME_WRONG, phoneChars, waLink } from '@/lib/phones'
import { amountProblem, countProblem, numberOf, typedNumber } from '@/lib/amounts'
import { cleanId, ID_LATER, ID_TYPES, idProblem } from '@/lib/guestId'
import { limitProblem } from '@/lib/bookingLimits'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { LineBox } from './SortableRows'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { PropertyItem, SiteContent, StrictRules } from '@/lib/types'
import { codeLetters } from '@/lib/propertyCodes'
import { commonStrictRules, ruleKey, DEMO_DETAILS, hasDemo } from '@/lib/strictRules'
import { amountOf, extraCost, extrasTotal, MAX_QTY, type BookingExtra } from '@/lib/extras'
import { addDays, adminDateError, CLEARED, isDate, liveDateError, localToday, MAX_DATE, MIN_DATE, nightsBetween, outdated, stayProblems } from '@/lib/stayDates'
import { quote, rupees } from '@/lib/pricing'
import { CopyQr } from './CheckIns'
import CaretakerMessage from './CaretakerMessage'
import { cleanUpi, isUpi, UPI_WRONG } from '@/lib/upi'
import { mayLeave, useLeaveGuard } from './leaveGuard'
import { ask, tell } from './askDialog'
import BookingIdInput, { idPrefix, useBookingId } from './BookingIdInput'
import type { BookingJump, BookingStart } from './OverviewBookings'
import { thisMonth } from './BookingCalendar'
import BookingsHome from './BookingsHome'
import { cancelBooking, markNoShow, platformKept, removePlatformBooking, undoCancel, undoNoShow } from './noShow'
import { detailsMissing, PAYMENT, PLATFORMS, type PlatformBooking } from './PlatformDialog'
import PlatformEmail from './PlatformEmail'
import { api, card, input, fmt, fmtDay, Notice, Pager, Badge, useDebounced, type ApiResult } from './BackendPanels'

const G = '#1f3d2b'
const BASE = '/api/v1/admin/bookings'
// usual timing per kind of property (FM farm, AB Airbnb, HL hotel); can be changed in each booking
const USUAL = { FM: ['13:00', '11:00'], AB: ['14:00', '11:00'], HL: ['12:00', '11:00'] } as const

export const PAY_MODES = ['UPI', 'Cash', 'Bank transfer', 'Card', 'Other'] // same as server booking.validation.js
type Payment = { id?: string; amount: number; date: string; mode: string; by?: string }
type Form = {
  payments: (Omit<Payment, 'amount'> & { amount: string })[] // money received after the token
  propertyId: string; bookingDate: string; guestName: string; phone: string; email: string; checkIn: string; checkInTime: string; checkOut: string; checkOutTime: string
  visitors: string; staying: string; idType: string; aadhaar: string /* number of that ID */; finalAmount: string; tokenAmount: string; extras: BookingExtra[]; wifiName: string; wifiPassword: string
  caretakerName: string; caretakerPhone: string; upiId: string; upiName: string; moreEmails: string[]; morePhones: string[]; rules: string[]; propertyRules: string[]; notes: string; room: string; rooms: string; status: 'confirmed' | 'cancelled'
  platform: string /* OFFLINE, '' = still to be chosen, a name of PLATFORMS or 'Other' */; otherName: string; reference: string; commission: string; paymentStatus: string; siteNotes: string
}
const OFFLINE = 'offline'
type Booking = Omit<Form, 'platform' | 'otherName' | 'reference' | 'commission' | 'paymentStatus' | 'siteNotes' | 'rooms' | 'payments' | 'visitors' | 'staying' | 'finalAmount' | 'tokenAmount' | 'aadhaar'> & {
  platformId?: string | null /* from another site: then the next ones are filled */; platform?: string; reference?: string; commission?: number; paymentStatus?: string; siteNotes?: string; synced?: string | null; siteEmailedAt?: string | null
  rooms?: number; id: string; ref: string; propertyCode: string; propertyTitle: string; visitors: number; staying: number; finalAmount: number; extrasAmount: number; total: number /* final + extras */; tokenAmount: number; payments: Payment[]; paid: number; balance: number; aadhaar?: string
  idCount: number; openDates: string[]; noShowKept?: number | null; emailedAt?: string | null; createdBy: string; createdAt: string; updatedAt: string; links: { pdf: string; ids: string; pay: string }
}
type GuestId = { id: string; name: string; phone: string; email: string; idType: string; hasPhotos: boolean; hasBack: boolean; front: string; back: string; createdAt: string }
type Detail = Booking & { guestIds: GuestId[]; drive: { folder: string; name: string; problem: string } | null; photosDeleteOn: string; messages: { whatsapp: string; subject: string; emailText: string; emailHtml: string }; map: { url: string; exact: boolean }; payTo: { qr?: string; upiId: string; upiName: string } }
/** Wi-Fi / caretaker entered in a booking were saved in its property too (content version from → version) */
export type PropertyUpdate = { id: string; fields: Partial<PropertyItem>; unblocked?: string[] /* no longer blocked by hand */; room?: string /* … in this room category, not in the whole property */; strictRules?: Partial<StrictRules> /* fixed rules changed in a booking */; version: string; from: string } | null
type EmailResult = { sent: boolean; reason?: string; to?: string; cc?: string[]; refused?: string[] /* addresses the mail server did not take */ } | null

const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`
const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const today = localToday
const emptyForm = (): Form => ({
  propertyId: '', bookingDate: today(), guestName: '', phone: '', email: '', checkIn: '', checkInTime: '13:00', checkOut: '', checkOutTime: '11:00', visitors: '', staying: '', idType: ID_LATER /* the guests upload their IDs with the link */, aadhaar: '',
  finalAmount: '', tokenAmount: '', payments: [], extras: [], wifiName: '', wifiPassword: '', caretakerName: '', caretakerPhone: '', upiId: '', upiName: '', moreEmails: [], morePhones: [], rules: [], propertyRules: [], notes: '', room: '', rooms: '1', status: 'confirmed',
  platform: OFFLINE, otherName: '', reference: '', commission: '', paymentStatus: '', siteNotes: '',
})
const FIELDS = Object.keys(emptyForm()) as (keyof Form)[]
/** only the dates are known so far */
const isWaiting = (b: Booking) => detailsMissing({ synced: b.synced ?? '', platform: b.platform ?? '', guestName: b.guestName })
const formOf = (b: Detail, c: SiteContent): Form => {
  const p = c.properties.find(x => x.id === b.propertyId), fixed = new Set(p ? commonStrictRules(c.strictRules)[codeLetters(p)].map(ruleKey) : [])
  // a booking from before there were two lists: the property's own rules go to their section
  const own = new Set((p?.strictRules ?? []).map(ruleKey)), split = !b.propertyRules, mine = split ? b.rules.filter(r => own.has(ruleKey(r)) && !fixed.has(ruleKey(r))) : b.propertyRules
  const v = Object.fromEntries(FIELDS.map(k => [k, (b as Partial<Record<keyof Form, unknown>>)[k] ?? ''])) as unknown as Form
  const other = !!b.platform && !PLATFORMS.includes(b.platform), site = b.platformId ? { platform: other ? 'Other' : b.platform!, otherName: other ? b.platform! : '', commission: b.commission ? String(b.commission) : '', ...(isWaiting(b) && { guestName: '' }) } : { platform: OFFLINE }
  return { ...v, ...site, upiId: b.payTo.upiId, upiName: b.payTo.upiName, idType: b.idType || 'Aadhaar', moreEmails: b.moreEmails ?? [], morePhones: b.morePhones ?? [], rules: split ? b.rules.filter(r => !mine.includes(r)) : b.rules, propertyRules: mine, rooms: String(b.rooms || 1), visitors: b.visitors ? String(b.visitors) : '', staying: String(b.staying), finalAmount: b.platformId && !b.finalAmount ? '' : String(b.finalAmount), tokenAmount: String(b.tokenAmount), payments: b.payments.map(p => ({ ...p, amount: String(p.amount) })) }
}

// Rules in the form. "Fixed" = also in the next bookings; ✕ = not in this booking. A saved rule stays visible after ✕, so its tick can still be changed.
type RuleRow = { text: string; fixed: boolean; at?: number /* place in the saved list */; orig?: string /* text when the form opened */; off?: boolean }
type RuleLists = { rules: RuleRow[]; propertyRules: RuleRow[] }
const LISTS = ['rules', 'propertyRules'] as const
const savedRules = (p: PropertyItem | undefined, c: SiteContent) => ({ rules: p ? commonStrictRules(c.strictRules)[codeLetters(p)] : [], propertyRules: p?.strictRules ?? [] })
/** used = rules of the booking being edited; without it a new booking gets every saved rule */
const ruleRows = (saved: string[], used?: string[]): RuleRow[] => {
  if (!used) return saved.map((text, at) => ({ text, fixed: true, at, orig: text }))
  const left = new Set(saved.keys()), rows = used.map((text): RuleRow => {
    const at = Array.from(left).find(i => ruleKey(saved[i]) === ruleKey(text))
    if (at === undefined) return { text, fixed: false }
    left.delete(at); return { text, fixed: true, at, orig: text }
  })
  return [...rows, ...Array.from(left).map(at => ({ text: saved[at], fixed: true, at, orig: saved[at], off: true }))]
}
const usedRules = (rows: RuleRow[]) => rows.filter(r => !r.off && r.text.trim()).map(r => r.text.trim())
/** the saved list after the ticks; the same list when no tick or fixed text was changed */
const nextRules = (saved: string[], rows: RuleRow[]) => {
  const list = saved.flatMap((s, i) => { const r = rows.find(x => x.at === i); return !r ? [s] : !r.fixed ? [] : [r.text === r.orig ? s : r.text.trim()] })
  for (const r of rows) if (r.fixed && r.at === undefined && r.text.trim() && !list.some(x => ruleKey(x) === ruleKey(r.text))) list.push(r.text.trim())
  return list.filter(Boolean)
}
const ruleNews = (rows: RuleRow[]) => ([
  ['added', rows.filter(r => r.fixed && r.at === undefined && r.text.trim()).length], ['changed', rows.filter(r => r.fixed && r.at !== undefined && r.text !== r.orig).length], ['removed', rows.filter(r => !r.fixed && r.at !== undefined).length],
] as [string, number][]).filter(x => x[1]).map(([w, n]) => `${n} ${w}`).join(', ')
/** everything the admin set for this property (Properties → edit); what is still empty starts with demo details */
const fromProperty = (p: PropertyItem, c: SiteContent): Partial<Form> => {
  const L = codeLetters(p)
  return {
    propertyId: p.id, room: '', rooms: '1', checkInTime: USUAL[L][0], checkOutTime: USUAL[L][1], extras: (p.paidExtras ?? []).map(x => ({ ...x })), wifiName: p.wifiName || DEMO_DETAILS.wifiName, wifiPassword: p.wifiPassword || DEMO_DETAILS.wifiPassword,
    caretakerName: p.caretakerName || DEMO_DETAILS.caretakerName, caretakerPhone: p.caretakerPhone || DEMO_DETAILS.caretakerPhone, upiId: p.upiId ?? '', upiName: p.upiName ?? '', rules: [...commonStrictRules(c.strictRules)[L]], propertyRules: [...(p.strictRules ?? [])],
  }
}

/** A confirmed booking that takes dates of a property: own ("direct", ref = FM001-JAN-001) or from another site ("platform", ref = its name) */
export type BookingDates = { kind: 'direct' | 'platform'; total: number; received: number; createdBy: string; createdAt: string; platform: PlatformBooking | null; id: string; ref: string; propertyId: string; guestName: string; checkIn: string; checkOut: string; openDates: string[] }
/** Nights a stay takes; the check-out day stays free. A day visit takes its one day (same as server booking.dates.js) */
export function nightsOf(checkIn: string, checkOut: string): string[] {
  const out = [checkIn], d = new Date(checkIn + 'T00:00:00Z')
  for (;;) {
    d.setUTCDate(d.getUTCDate() + 1)
    const k = d.toISOString().slice(0, 10)
    if (k >= checkOut || out.length > 400) return out
    out.push(k)
  }
}
/** Runs a save; when the dates are already taken (409) the admin is warned and decides */
async function saveWithWarning<T>(send: (extra: { allowOverlap?: true }) => Promise<ApiResult<T>>): Promise<ApiResult<T> | null> {
  const r = await send({})
  if (r.ok || r.status !== 409) return r
  return (await ask({ title: 'Possible double booking', text: <><p style={{ margin: '0 0 10px' }}>{r.error}</p><p style={{ margin: 0 }}>Save this booking anyway?</p></>, yes: 'Save anyway', no: 'Go back' })) ? send({ allowOverlap: true }) : null
}
/** Confirmed bookings, reloaded each time `active` turns true (empty while loading or without the backend) */
const loadBookingDates = () => api<BookingDates[]>(`${BASE}/dates`)
/** active: false = not needed now; another value (e.g. the next tab) loads again */
export function useBookingDates(active: boolean | string): [BookingDates[], (v: BookingDates[]) => void] {
  const [list, setList] = useState<BookingDates[]>([])
  useEffect(() => {
    if (!active) return
    let on = true
    loadBookingDates().then(r => { if (on && r.ok) setList(r.data) })
    return () => { on = false }
  }, [active])
  return [list, setList]
}

const lbl: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 600, color: '#3f3526', margin: '0 0 6px' }
const inp: React.CSSProperties = { ...input, width: '100%', boxSizing: 'border-box' }
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 16 }

const partId = (title: string) => 'bf-' + title.toLowerCase().replace(/[^a-z]+/g, '-')
/** n + done: a numbered part of the booking form; without them a plain card (booking page) */
function Section({ title, hint, n, done, children }: { title: string; hint?: string; n?: number; done?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={title} id={n ? partId(title) : undefined} tabIndex={n ? -1 : undefined} className={n ? 'bf-part' : undefined} style={{ ...card, marginBottom: 16 }}>
      <div className={n ? 'bf-head' : undefined}>
        {n && <span className={'bf-n' + (done ? ' ok' : '')} aria-hidden="true">{done ? '✓' : n}</span>}
        <div><h2 style={{ margin: 0, fontSize: 18, color: G }}>{title}</h2>{hint && <p style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.5, color: '#6b5e4b' }}>{hint}</p>}</div>
      </div>
      <div style={{ marginTop: n ? 18 : 14 }}>{children}</div>
    </section>
  )
}
/** bad: what is wrong with the value, shown under the box */
function F({ label, value, onChange, type = 'text', required, bad, ...rest }: { label: string; value: string; onChange: (v: string) => void; bad?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = useId()
  return <div><label style={lbl} htmlFor={id}>{label}{required ? ' *' : ''}</label><input id={id} style={inp} type={type} value={value} required={required} autoComplete="off" onChange={e => onChange(e.target.value)} {...(bad && { 'aria-invalid': true, 'aria-describedby': id + 'e' })} {...rest} />{bad && <p id={id + 'e'} role="alert" style={wrongText}>{bad}</p>}</div>
}
const wrongText: React.CSSProperties = { margin: '6px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }
const digits = (v: string) => v.replace(/\D/g, '')
const tel = (v: string) => v.replace(/[^\d+\s-]/g, '')
/** More emails or numbers below the first one: as many as needed (server: at most 30) */
function More({ list, onChange, name, add, clean = v => v, ...rest }: { list: string[]; onChange: (l: string[]) => void; name: string; add: string; clean?: (v: string) => string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'list' | 'onChange' | 'name'>) {
  const box = useRef<HTMLDivElement>(null), [fresh, setFresh] = useState(false)
  useEffect(() => { if (fresh) { box.current?.querySelector<HTMLInputElement>('div:last-of-type > input')?.focus(); setFresh(false) } }, [fresh])
  return (
    <div ref={box} className="bf-more">
      {list.map((v, i) => (
        <div key={i}>
          <input style={inp} aria-label={`${name} ${i + 1}`} placeholder={name} value={v} autoComplete="off" onChange={e => onChange(list.map((x, k) => (k === i ? clean(e.target.value) : x)))} {...rest} />
          <button type="button" className="ab" aria-label={`Remove ${name} ${i + 1}`} onClick={() => onChange(list.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      {list.length < 30 && <button type="button" className="ab" onClick={() => { onChange([...list, '']); setFresh(true) }}>{add}</button>}
    </div>
  )
}

const warn: React.CSSProperties = { background: '#fbe7c6', color: '#7a4e0d', padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600 }
const FORM_CSS = `
.bf{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:0 24px;align-items:start}
.bf-title{margin:14px 0 4px;font-size:26px;color:#1f3d2b}
.bf-sub{margin:0 0 20px;font-size:14px;color:#6b5e4b}
.bf .bf-part{padding:24px!important;scroll-margin-top:190px;outline:none}
.bf-head{display:flex;gap:14px;align-items:flex-start;padding-bottom:16px;border-bottom:1px solid #f0e9dc;border-radius:0!important}
.bf-n{flex:none;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#f7f1e4;color:#7a5c1e;font-size:15px;font-weight:700}
.bf-n.ok{background:#e2f0e6;color:#1f5f35}
.bf-head>div{min-height:34px;display:flex;flex-direction:column;justify-content:center}
.bf input:not([type=checkbox]),.bf select,.bf textarea{min-height:46px;padding:10px 14px!important;border-color:#ddd3c2!important;scroll-margin:200px 0 120px;transition:border-color .15s,box-shadow .15s}
.bf input:not([type=checkbox]):not([readonly]),.bf select,.bf textarea{background-color:#fff!important}
.bf input:not([type=checkbox]):hover,.bf select:hover,.bf textarea:hover{border-color:#c9b48a!important}
.bf input:not([type=checkbox]):focus,.bf select:focus,.bf textarea:focus{border-color:#1f3d2b!important;box-shadow:0 0 0 3px rgba(201,162,74,.28);outline:none}
.bf input::placeholder,.bf textarea::placeholder{color:#85796a}
.bf .ab{min-height:46px}
.bf-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px;margin-bottom:16px}
.bf-box{background:#faf7f2;border:1px solid #ece4d6;border-radius:12px;padding:16px;display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:12px}
.bf-bal{background:#faf7f2;border:1px solid #ece4d6;border-radius:12px;padding:10px 16px}
.bf-ex{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;padding:12px;border:1px solid #ece4d6;border-radius:12px}
.bf-ex.on{background:#f3f9f4;border-color:#b9d8c2}
.bf-take{flex-basis:100%;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:14px;color:#3f3526}
.bf-take .bad{color:#a3352a;font-weight:600}
.bf-qty{display:inline-flex;align-items:center;border:1px solid #cfc3ae;border-radius:10px;background:#fff;overflow:hidden}
.bf-qty button{width:40px;height:40px;border:0;background:none;font:inherit;font-size:20px;color:#1f3d2b;cursor:pointer}
.bf-qty button:hover:not(:disabled){background:#f3ede3}
.bf-qty button:disabled{color:#b5aa98;cursor:default}
.bf-qty button:focus-visible{outline:2px solid #1f3d2b;outline-offset:-2px}
.bf-qty output{min-width:28px;text-align:center;font-weight:700}
.bf-extot{margin:14px 0 0;background:#eef5f0;color:#1f5f35;padding:10px 14px;border-radius:10px;font-size:14px}
.bf-price{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;margin-bottom:16px;padding:12px 16px;border-radius:12px;background:#eef5f0;color:#1f5f35;font-size:14px}
.bf-price>div{display:grid;gap:3px}.bf-price b{font-size:15px}
.bf-unit{display:flex;gap:8px}.bf-unit input{flex:1;min-width:0}.bf-unit button{min-width:46px}
.bf-side{position:sticky;top:190px;max-height:calc(100vh - 206px);overflow-y:auto;background:#fff;border:1px solid #ece4d6;border-radius:16px;box-shadow:0 1px 3px rgba(60,45,20,.06)}
.bf-photo{height:120px;background:#eee6d8 center/cover}
.bf-in{padding:16px 18px 6px}
.bf-in h2{margin:0;font-size:16px;line-height:1.35;color:#1f3d2b}
.bf-in>p{margin:4px 0 0;font-size:13px;color:#6b5e4b}
.bf-in dl{margin:14px 0 0;display:grid;grid-template-columns:auto 1fr;gap:7px 0;font-size:14px}
.bf-in dt{color:#6b5e4b}
.bf-in dd{margin:0;text-align:right;font-weight:600;color:#2b2b2b}
.bf-in dl .sum{border-radius:0!important;padding-top:9px;border-top:1px solid #ece4d6}
.bf-more{display:grid;gap:8px;margin-top:8px;justify-items:start}.bf-more>div{display:flex;gap:8px;width:100%}.bf-more input{flex:1;min-width:0}.bf-more>div .ab{flex:none;min-width:44px}
.bf-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:16px}
.bf-nav{border-radius:0!important;list-style:none;margin:14px 0 0;padding:10px 0 0;border-top:1px solid #ece4d6}
.bf-nav button{display:flex;align-items:center;gap:10px;width:100%;min-height:32px;padding:3px 6px;margin-left:-6px;border:0;border-radius:8px;background:none;font:inherit;font-size:14px;color:#3b3328;text-align:left;cursor:pointer}
.bf-nav button:hover{background:#f7f3ec}
.bf-nav button:focus-visible{outline:2px solid #1f3d2b}
.bf-nav i{flex:none;width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:12px;font-weight:700;border:1.5px solid #cfc3ae;box-sizing:border-box}
.bf-nav .ok i{background:#1f5f35;border-color:#1f5f35;color:#fff}
.bf-act{position:sticky;bottom:0;background:#fff;padding:12px 18px 18px;display:grid;gap:8px}
.bf-act p{margin:0;color:#a3352a;font-weight:600;font-size:14px}
.bf-act .ab{width:100%;min-height:46px}
@media (max-height:980px){.bf-photo{display:none}}
@media (max-width:960px){
  .bf .bf-part{scroll-margin-top:230px}
  .bf{display:block}
  .bf-side{display:contents}
  .bf-photo,.bf-nav{display:none}
  .bf-in{background:#fff;border:1px solid #ece4d6;border-radius:16px;padding:18px;margin-bottom:16px}
  .bf-act{z-index:5;grid-template-columns:1fr auto;border-top:1px solid #e4dccf;margin:0 -12px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));box-shadow:0 -6px 18px rgba(60,45,20,.08)}
  .bf-act p{grid-column:1/-1}
}
@media (max-width:640px){
  .bf .bf-part{padding:18px 16px!important}
  .bf input:not([type=checkbox]),.bf select,.bf textarea{font-size:16px!important}
  .bf .bf-part{scroll-margin-top:150px}
  .bf-box{padding:14px 12px;gap:10px;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr)}
  .bf-box input{padding:10px 8px!important}
}
@media (max-width:380px){.bf-box{grid-template-columns:minmax(0,1fr)}}
@media (prefers-reduced-motion:reduce){.bf *{transition:none!important}}
`
/** Commission of the platform, typed in ₹ or in % of the booking amount. The value is always the rupees: only they are saved */
function Commission({ amount, value, onChange }: { amount: string; value: string; onChange: (v: string) => void }) {
  const id = useId(), [inPct, setInPct] = useState(false), [pct, setPct] = useState('')
  const share = (a: string, p: string) => (p ? String(Math.round((numberOf(a) * (Number(p) || 0)) / 100)) : '')
  const typePct = (v: string) => { const p = /^\d{0,3}(\.\d{0,2})?/.exec(v.replace(',', '.').replace(/[^\d.]/g, ''))![0]; setPct(p); onChange(share(amount, p)) }
  const show = (on: boolean) => { const a = numberOf(amount), c = numberOf(value); if (on && !inPct) setPct(a && c ? String(+((c / a) * 100).toFixed(2)) : ''); setInPct(on) } // changing the view never changes the rupees
  const before = useRef(amount)
  useEffect(() => { if (before.current !== amount && inPct && pct) onChange(share(amount, pct)); before.current = amount }, [amount]) // eslint-disable-line react-hooks/exhaustive-deps -- only another amount changes the share
  const bad = inPct && Number(pct) > 100 ? 'The commission cannot be more than 100%.' : amountProblem(value)
  return (
    <div>
      <label style={lbl} htmlFor={id}>Platform commission</label>
      <div className="bf-unit"><input id={id} style={inp} autoComplete="off" inputMode={inPct ? 'decimal' : 'numeric'} placeholder="0" aria-invalid={!!bad} value={inPct ? pct : value} onChange={e => (inPct ? typePct(e.target.value) : onChange(typedNumber(e.target.value)))} />
        {([[false, '₹', 'Rupees'], [true, '%', 'Percentage']] as const).map(([on, sign, name]) => <button key={sign} type="button" className={inPct === on ? 'ab ab-primary' : 'ab'} aria-label={name} title={name} aria-pressed={inPct === on} onClick={() => show(on)}>{sign}</button>)}</div>
      {inPct && <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6b5e4b' }}>{pct && !numberOf(amount) ? 'Enter the booking amount first.' : `= ${rs(numberOf(value))}`}</p>}
      {bad && <p role="alert" style={wrongText}>{bad}</p>}
    </div>
  )
}
function BookingForm({ content, start, booking, onDone, onCancel, onProperty }: { onProperty: (u: PropertyUpdate) => void; content: SiteContent; start?: BookingStart /* clicked in a calendar */; booking?: Detail; onDone: (id: string) => void; onCancel: () => void }) {
  const [f, setF] = useState<Form>(() => {
    if (booking) return formOf(booking, content)
    const e = emptyForm(), p = start && content.properties.find(x => x.id === start.propertyId)
    return { ...e, ...(p && fromProperty(p, content)), ...(start?.site !== undefined && { platform: !start.site || PLATFORMS.includes(start.site) ? start.site : 'Other', otherName: start.site }), ...(start && { checkIn: start.checkIn, checkOut: start.checkOut ?? '', room: start.room ?? '', bookingDate: start.checkIn && start.checkIn < e.bookingDate ? start.checkIn : e.bookingDate }) }
  })
  const [lists, setLists] = useState<RuleLists>(() => { const s = savedRules(content.properties.find(p => p.id === f.propertyId), content); return { rules: ruleRows(s.rules, booking && f.rules), propertyRules: ruleRows(s.propertyRules, booking && f.propertyRules) } })
  // typed = other than at the start. Choosing the property only fills in what is saved in it: that is a start too, not typing
  const now = JSON.stringify([f, lists]), first = useRef(now), restart = useRef(false)
  if (restart.current) { restart.current = false; first.current = now }
  const typed = now !== first.current
  useLeaveGuard(typed)
  const cancel = async () => { if (await mayLeave(true)) onCancel() }
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const uid = useId()
  const set = (p: Partial<Form>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const props = content.properties
  const [taken] = useBookingDates(true)
  const prop = props.find(p => p.id === f.propertyId)
  const letters = prop ? codeLetters(prop) : 'FM', kinds = { FM: 'farmhouses', AB: 'Airbnbs', HL: 'hotels' }[letters]
  const saved = savedRules(prop, content), used = { rules: usedRules(lists.rules), propertyRules: usedRules(lists.propertyRules) }
  const change = (k: keyof RuleLists) => { const now = nextRules(saved[k], lists[k]); return prop && JSON.stringify(now) !== JSON.stringify(saved[k]) ? { was: saved[k], now } : undefined }
  const setRule = (k: keyof RuleLists, i: number, p: Partial<RuleRow>) => { setLists(l => ({ ...l, [k]: l[k].map((r, x) => (x === i ? { ...r, ...p } : r)) })); setErr('') }
  const pick = (p: PropertyItem) => {
    if (!typed) restart.current = true
    const s = savedRules(p, content)
    // same kind of property: the fixed rules are the same list, so what was typed there stays
    setLists(l => ({ rules: prop && codeLetters(prop) === codeLetters(p) ? l.rules : ruleRows(s.rules), propertyRules: ruleRows(s.propertyRules) }))
    setKeepUpi(null); set(fromProperty(p, content))
  }
  // UPI: "Fixed" = saved in the property for its next bookings. Another UPI than the saved one is only for this booking until the switch is turned on.
  const [keepUpi, setKeepUpi] = useState<boolean | null>(null) // null = not touched
  const upi = cleanUpi(f.upiId), savedUpi = prop?.upiId ?? '', badUpi = !!upi && !isUpi(upi), upiFixed = keepUpi ?? (!savedUpi || upi === savedUpi)
  const upiNews = !prop || badUpi ? '' : upiFixed
    ? upi === savedUpi ? (upi ? `Saved for ${prop.code}. Its next bookings start with this UPI.` : '') : upi ? `After you save, the next bookings of ${prop.code} start with ${upi}${savedUpi ? ` in place of ${savedUpi}` : ''}.` : `After you save, ${prop.code} has no saved UPI any more.`
    : !upi ? `No payment link in this booking. The next ones start with ${savedUpi} again.` : upi === savedUpi ? `In this booking, but not in the next ones: ${prop.code} will have no saved UPI.` : `Only in this booking.${savedUpi ? ` The next ones start with ${savedUpi} again.` : ''}`
  const hotel = !!prop && codeLetters(prop) === 'HL', cats = Array.from(new Set([...(prop?.roomTypes ?? []).map(r => r.name), f.room].filter(Boolean)))
  const bid = useBookingId(idPrefix(prop?.code ?? booking?.propertyCode, f.checkIn), booking)
  // only a warning: e.g. a day visit and a night stay on one date can both be right
  const replaces = !booking && !!start?.replacesBlock && start.propertyId === f.propertyId
  const clash = (() => {
    if (!prop || hotel || !f.checkIn || !f.checkOut || f.checkOut < f.checkIn) return ''
    const mine = new Set(nightsOf(f.checkIn, f.checkOut))
    const other = taken.find(b => b.id !== (booking?.platformId ?? booking?.id) && b.propertyId === prop.id && nightsOf(b.checkIn, b.checkOut).some(n => mine.has(n)))
    if (other) return `Already booked: ${other.ref}, ${other.guestName}, ${fmtDay(other.checkIn)} to ${fmtDay(other.checkOut)}.`
    return !replaces && prop.bookedDates.some(n => mine.has(n)) ? 'Some of these dates are already blocked in this property’s calendar.' : ''
  })()
  const [cleared, setCleared] = useState(false) // check-out emptied by a later check-in
  const dateErr = cleared && !f.checkOut ? CLEARED : liveDateError(f.checkIn, f.checkOut), bookedLate = !!f.bookingDate && isDate(f.checkIn) && !dateErr && f.bookingDate > f.checkIn
  const past = !booking && !dateErr && isDate(f.checkIn) && f.checkIn < today()
  const setCheckIn = (checkIn: string) => { const gone = outdated(checkIn, f.checkOut); setCleared(gone); set({ checkIn, ...(gone && { checkOut: '' }) }) }
  // a saved booking is only checked again when its property, rooms or people were changed (same on the server)
  const sameStay = !!booking && booking.propertyId === f.propertyId && (booking.room || '') === f.room && String(booking.rooms || 1) === f.rooms && String(booking.visitors || '') === f.visitors && (hotel || String(booking.staying) === f.staying)
  const countsOk = ![f.visitors, f.staying, f.rooms].some(countProblem), people = Math.max(numberOf(f.visitors), hotel ? 0 : numberOf(f.staying))
  const tooMany = !countsOk ? '' : !hotel && f.visitors && numberOf(f.staying) > numberOf(f.visitors) ? 'People staying cannot be more than people coming.'
    : f.visitors && !people ? 'At least 1 person.' : hotel && cats.length > 0 && f.rooms && !numberOf(f.rooms) ? 'At least 1 room.'
    : sameStay || f.status === 'cancelled' ? '' : limitProblem(prop, { room: hotel ? f.room : '', rooms: hotel ? numberOf(f.rooms) || 1 : 1, people })
  // from another site: what was paid there is known from the payment status (same on the server)
  const site = f.platform !== OFFLINE, siteName = f.platform === 'Other' ? f.otherName.trim() : f.platform, there = siteName || 'the platform', synced = !!booking?.synced, waiting = !!booking && isWaiting(booking)
  const token = !site || f.paymentStatus === 'Partly paid' ? f.tokenAmount : f.paymentStatus === 'Pay at the property' ? '0' : f.finalAmount || '0', keep = numberOf(f.finalAmount) - numberOf(f.commission)
  const later = f.payments.reduce((n, p) => n + numberOf(p.amount), 0), extra = extrasTotal(f.extras), toPay = numberOf(f.finalAmount) + extra, balance = toPay - numberOf(token) - later
  const badMoney = [f.finalAmount, token, ...(site ? [f.commission] : []), ...f.payments.map(p => p.amount)].map(amountProblem).find(Boolean) ?? ''
  const setExtra = (i: number, p: Partial<BookingExtra>) => set({ extras: f.extras.map((y, k) => (k === i ? { ...y, ...p } : y)) })
  const unclear = f.extras.find(x => x.qty && amountOf(x.price) === null) // taken, but no amount to add
  const setPay = (i: number, p: Partial<Form['payments'][number]>) => set({ payments: f.payments.map((y, k) => (k === i ? { ...y, ...p } : y)) })
  const priced = tooMany ? null : quote(prop, { checkIn: f.checkIn, checkOut: f.checkOut, people, room: f.room, rooms: numberOf(f.rooms) || 1 }) // Admin → Pricing
  const idWrong = idProblem(f.idType, f.aadhaar)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (bid.problem) { setErr(bid.problem); return goPart('Property') }
    if (!(waiting && !f.guestName.trim()) && !isName(f.guestName)) { setErr(`${NAME_WRONG}.`); return goPart('Guest') }
    if (!(site && !f.phone.trim()) && !isMobile(f.phone)) { setErr(`${MOBILE_WRONG}.`); return goPart('Guest') }
    if (idWrong) { setErr(`${idWrong}.`); return goPart('Guest') }
    if (!countsOk) { setErr('Number of people and rooms: enter whole numbers.'); return goPart('Stay') }
    if (badMoney) { setErr(badMoney); return goPart('Payment') }
    if (unclear) { setErr(`Write the charge of “${unclear.name || 'the extra amenity'}” as one amount, e.g. ₹500.`); return goPart('Extra amenities (paid)') }
    if (site && keep < 0) { setErr('The commission cannot be more than the booking amount.'); return goPart('Payment') }
    if (balance < 0) return setErr(`The money received cannot be more than the ${extra ? 'total to pay' : 'final amount'}.`)
    if (tooMany) { setErr(tooMany); return goPart('Stay') }
    if (badUpi) { setErr(`${UPI_WRONG}.`); return goPart('UPI for payment') }
    if (f.morePhones.some(p => p.trim() && !isMobile(p))) { setErr('Every mobile number needs at least 10 digits.'); return goPart('Guest') }
    if (!isPhoneText(f.caretakerPhone)) { setErr(`Caretaker number: ${CARETAKER_WRONG.toLowerCase()}.`); return goPart('Wi-Fi and caretaker') }
    if (f.payments.some((p, i) => p.date > today() && p.date !== booking?.payments[i]?.date)) { setErr('A payment date is in the future. Enter the day the money was received.'); return goPart('Payment') }
    const badDate = stayProblems(f.checkIn, f.checkOut)[0]; if (badDate) { setErr(adminDateError(badDate)); return goPart('Stay') }
    if (f.bookingDate > f.checkIn) return setErr('The booking date cannot be after the check-in date.')
    if (!used.rules.length && !used.propertyRules.length) return setErr('Add at least one rule.')
    setBusy(true)
    const { platform: _p, otherName: _o, reference, commission, paymentStatus, siteNotes, ...own } = f
    const fromSite = site && { platform: siteName, reference, commission: commission || '0', paymentStatus, siteNotes, guestName: f.guestName.trim() || `${siteName} guest`, finalAmount: f.finalAmount || '0', tokenAmount: token, visitors: f.visitors || f.staying || '0', staying: f.staying || '0' }
    const body = (extra: object) => JSON.stringify({ ...own, ...fromSite, room: hotel ? f.room : '', rooms: hotel && cats.length ? Number(f.rooms) : 1, ref: bid.send, ...(hotel && { staying: f.visitors || '0' }), ...used, keepRules: { common: change('rules'), own: change('propertyRules') }, ...(prop && { keepUpi: upiFixed }), ...(booking && { seenAt: booking.updatedAt }), ...(replaces && { replacesBlock: true }), ...extra })
    if (booking) {
      const r = await saveWithWarning(x => api<Detail & { propertyUpdate: PropertyUpdate }>(`${BASE}/${booking.id}`, { method: 'PUT', body: body(x) }))
      setBusy(false)
      if (!r) return
      if (!r.ok) { setErr(r.error); bid.reload() } else { onProperty(r.data.propertyUpdate); onDone(booking.id) }
    } else {
      const r = await saveWithWarning(x => api<{ booking: Detail; propertyUpdate: PropertyUpdate }>(BASE, { method: 'POST', body: body(x) }))
      setBusy(false)
      if (!r) return
      if (!r.ok) { setErr(r.error); bid.reload() } else { onProperty(r.data.propertyUpdate); onDone(r.data.booking.id) }
    }
  }
  const ok: Record<string, boolean> = {
    Property: !!f.propertyId && (!site || siteName.length > 1) && !!f.bookingDate && !bid.problem,
    Guest: isName(f.guestName) && (site && !f.phone.trim() ? true : isMobile(f.phone)) && (site && !f.email ? true : /.@./.test(f.email)) && !idWrong,
    Stay: !!(f.checkIn && f.checkOut && f.checkInTime && f.checkOutTime && (site || (f.visitors && (hotel || f.staying)))) && countsOk && !tooMany && !stayProblems(f.checkIn, f.checkOut).length,
    'Extra amenities (paid)': !!prop && f.extras.every(x => x.name.trim() && x.price.trim()) && !unclear,
    Payment: !!f.finalAmount && !!token && !(site && keep < 0) && !badMoney && balance >= 0 && f.payments.every(p => p.amount && p.date),
    'UPI for payment': !!upi && !badUpi,
    'Wi-Fi and caretaker': !!(f.wifiName.trim() && f.wifiPassword.trim() && f.caretakerName.trim() && isPhoneText(f.caretakerPhone)),
    Rules: used.rules.length + used.propertyRules.length > 0 && LISTS.every(k => lists[k].every(r => r.off || r.text.trim())),
  }
  const parts = Object.keys(ok), part = (title: string) => ({ title, n: parts.indexOf(title) + 1, done: ok[title] })
  const goPart = (title: string) => { const e = document.getElementById(partId(title)); e?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); e?.focus({ preventScroll: true }) }
  const photo = prop && (prop.coverImage || prop.images?.[0]), nights = f.checkIn && f.checkOut ? nightsBetween(f.checkIn, f.checkOut) : -1
  return (
    <form onSubmit={submit}>
      <style>{FORM_CSS}</style>
      <button type="button" className="ab" onClick={cancel}>← Back</button>
      <h1 className="bf-title">{booking ? `Edit booking ${booking.ref}` : 'New booking'}</h1>
      <p className="bf-sub">Fields with * must be filled.</p>
      {synced && <p role="status" style={{ ...warn, margin: '0 0 16px' }}>{waiting ? `The dates came from ${there} by themselves and are already blocked. Fill in what you know now, the rest later.` : `This booking came from ${there} by itself. Its property${booking?.reference ? ', dates and number' : ' and dates'} can only be changed there.`}</p>}
      <div className="bf"><div>

      <Section {...part('Property')} hint="Choosing a property fills its timing, charges, Wi-Fi, caretaker and rules below. You can change them for this booking.">
        {(!booking || site) && <div style={{ ...grid, marginBottom: 16 }}>
          <div>
            <label style={lbl} htmlFor={uid + 'src'}>Booking from *</label>
            <select id={uid + 'src'} style={inp} required disabled={synced} value={f.platform} onChange={e => set({ platform: e.target.value })}>
              <option value="" disabled>Choose the platform…</option>{!booking && <option value={OFFLINE}>Offline (direct)</option>}{[...PLATFORMS, 'Other'].map(x => <option key={x}>{x}</option>)}
            </select>
          </div>
          {f.platform === 'Other' && <F label="Platform name" required minLength={2} maxLength={40} disabled={synced} value={f.otherName} onChange={v => set({ otherName: v })} />}
          {site && <F label="Booking number on the platform" maxLength={60} disabled={synced && !!booking?.reference} value={f.reference} onChange={v => set({ reference: v })} />}
        </div>}
        <div style={grid}>
          <div>
            <label style={lbl} htmlFor={uid + 'p'}>Property name and code *</label>
            <select id={uid + 'p'} style={inp} required disabled={synced} value={f.propertyId} onChange={e => { const p = props.find(x => x.id === e.target.value); if (p) pick(p) }}>
              <option value="" disabled>Choose…</option>
              {booking && !props.some(p => p.id === booking.propertyId) && <option value={booking.propertyId}>{booking.propertyCode} · {booking.propertyTitle} (deleted)</option>}
              {props.map(p => <option key={p.id} value={p.id}>{p.code} · {p.title}{p.hidden ? ' (hidden)' : ''}</option>)}
            </select>
          </div>
          <F label="Booking date" type="date" required max={f.checkIn || undefined} value={f.bookingDate} onChange={v => set({ bookingDate: v })} />
        </div>
        <BookingIdInput id={bid} missing={!prop && !booking ? 'property' : !f.checkIn ? 'date' : ''} onChange={() => setErr('')} />
      </Section>

      <Section {...part('Guest')}>
        <div className="bf-two">
          <F label="Guest name" required={!waiting} minLength={2} maxLength={100} value={f.guestName} bad={f.guestName.length > 1 && !isName(f.guestName) ? `${NAME_WRONG}.` : undefined} onChange={v => set({ guestName: v })} />
          <div>
            {f.idType === ID_LATER ? <><span style={lbl}>ID number</span><p style={{ margin: '0 0 8px', fontSize: 14, lineHeight: 1.5, color: '#6b5e4b' }}>Not needed here. The guests upload their IDs with the guest ID link.</p></>
              : f.idType === 'Aadhaar' ? <F label="Aadhaar number" required inputMode="numeric" placeholder="12 digits" bad={f.aadhaar.length === 12 && idWrong ? `${idWrong}.` : undefined} value={digits(f.aadhaar).replace(/(\d{4})(?=\d)/g, '$1 ')} onChange={v => set({ aadhaar: cleanId('Aadhaar', v) })} />
              : <F label={`${f.idType} number`} required maxLength={40} autoCapitalize="characters" value={f.aadhaar} onChange={v => set({ aadhaar: cleanId(f.idType, v) })} />}
            <label style={{ ...lbl, margin: '10px 0 6px' }} htmlFor={uid + 'idt'}>ID type</label>
            <select id={uid + 'idt'} style={inp} value={f.idType} onChange={e => set({ idType: e.target.value, aadhaar: '' })}>{[...ID_TYPES, ID_LATER].map(t => <option key={t}>{t}</option>)}</select>
          </div>
          <div>
            <F label="Mobile number (WhatsApp)" required={!site} inputMode="tel" maxLength={20} value={f.phone} bad={digits(f.phone).length > 9 && !isMobile(f.phone) ? `${MOBILE_WRONG}.` : undefined} onChange={v => set({ phone: tel(v) })} />
            <More list={f.morePhones} onChange={morePhones => set({ morePhones })} name="Another mobile number" add="+ Add number" clean={tel} inputMode="tel" maxLength={20} />
          </div>
          <div>
            <F label="Email" type="email" required={!site} maxLength={254} value={f.email} onChange={v => set({ email: cleanEmail(v) })} />
            <More list={f.moreEmails} onChange={moreEmails => set({ moreEmails })} name="CC email" add="+ Add email (CC)" clean={cleanEmail} type="email" maxLength={254} />
          </div>
        </div>
        <p style={{ margin: '12px 0 0', fontSize: 13, color: '#6b5e4b' }}>The first email is the “To” of the mail, all others get it in CC. Every number gets its own WhatsApp button after you save.</p>
        {f.idType !== ID_LATER && <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b5e4b' }}>🔒 The ID number is stored encrypted. The PDF shows only its last 4 digits.</p>}
      </Section>

      <Section {...part('Stay')}>
        <div className="bf-pair">
          <div className="bf-box">
          <F label="Check-in date" type="date" required disabled={synced} min={MIN_DATE} max={MAX_DATE} aria-invalid={!!dateErr} value={f.checkIn} onChange={setCheckIn} />
          <F label="Check-in time" type="time" required value={f.checkInTime} onChange={v => set({ checkInTime: v })} />
          </div>
          <div className="bf-box">
          <F label="Check-out date" type="date" required disabled={synced} min={addDays(f.checkIn, 1) || MIN_DATE} max={addDays(f.checkIn, 365) || MAX_DATE} aria-invalid={!!dateErr} value={f.checkOut} onChange={v => { setCleared(false); set({ checkOut: v }) }} />
          <F label="Check-out time" type="time" required value={f.checkOutTime} onChange={v => set({ checkOutTime: v })} />
          </div>
        </div>
        <div style={grid}>
          {/* hotel guests all stay the night: one number */}
          <F label={hotel ? 'Number of people' : 'People coming'} required={!site} inputMode="numeric" value={f.visitors} bad={countProblem(f.visitors)} onChange={v => set({ visitors: typedNumber(v, 3) })} />
          {!hotel && <F label="People staying" required={!site} aria-invalid={!!tooMany || !!countProblem(f.staying)} inputMode="numeric" value={f.staying} bad={countProblem(f.staying)} onChange={v => set({ staying: typedNumber(v, 3) })} />}
          {hotel && cats.length > 0 && <><div><label style={lbl} htmlFor="bf-room">Room category</label><select id="bf-room" style={inp} value={f.room} onChange={e => set({ room: e.target.value })}><option value="">Not chosen</option>{cats.map(r => <option key={r}>{r}</option>)}</select></div>
            <F label="Number of rooms" required inputMode="numeric" value={f.rooms} bad={countProblem(f.rooms)} onChange={v => set({ rooms: typedNumber(v, 3) })} /></>}
        </div>
        {dateErr && <p role="alert" style={{ margin: '12px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>{dateErr}</p>}
        {bookedLate && <p role="alert" style={{ margin: '12px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>The booking date ({fmtDay(f.bookingDate)}) is after the check-in. Correct one of them.</p>}
        {past && <p role="status" style={{ ...warn, margin: '12px 0 0' }}>⚠ This check-in is in the past. That is fine for writing down an old booking; otherwise correct the date.</p>}
        {tooMany && <p role="alert" style={{ margin: '12px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>{tooMany}</p>}
        {clash && <p role="alert" style={{ margin: '14px 0 0', background: '#fbe7c6', color: '#8a5a12', padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>⚠ {clash} Check before saving.</p>}
        <p style={{ margin: '12px 0 0', fontSize: 13, color: '#6b5e4b' }}>{hotel ? 'Hotel: choose the room category. It closes on the website when all its rooms are booked.' : 'These nights are shown as booked on the website while the booking is confirmed.'}</p>
      </Section>

      <Section {...part('Extra amenities (paid)')} hint="Tick “Add to bill” for what this guest takes: its charge is added to the amount to pay. The others are only shown in the PDF as a price list. The list itself is also saved in the property for the next booking.">
        {f.extras.map((x, i) => { const each = amountOf(x.price), on = !!x.qty, name = x.name.trim() || `extra amenity ${i + 1}`; return (
          <div key={i} role="group" aria-label={`Extra ${i + 1}`} className={'bf-ex' + (on ? ' on' : '')}>
            <input style={{ ...inp, flex: '2 1 160px', width: 'auto', minWidth: 0 }} aria-label={`Extra amenity ${i + 1}`} placeholder="Amenity" required maxLength={200} value={x.name} onChange={e => setExtra(i, { name: e.target.value })} />
            <input style={{ ...inp, flex: '1 1 110px', width: 'auto', minWidth: 0 }} aria-label={`Charge for extra amenity ${i + 1}`} aria-invalid={on && each === null} placeholder="Charge, e.g. ₹500" required maxLength={100} value={x.price} onChange={e => setExtra(i, { price: e.target.value })} />
            <input style={{ ...inp, flex: '1 1 150px', width: 'auto', minWidth: 0 }} aria-label={`Time for extra amenity ${i + 1}`} placeholder="Time (optional)" maxLength={60} value={x.time ?? ''} onChange={e => setExtra(i, { time: e.target.value })} />
            <button type="button" className="ab ab-del" aria-label={`Remove extra amenity ${i + 1}`} onClick={() => set({ extras: f.extras.filter((_, k) => k !== i) })}>✕</button>
            <div className="bf-take">
              <label className="tg-pill"><input type="checkbox" aria-label={`Add to bill: ${name}`} checked={on} onChange={e => setExtra(i, { qty: e.target.checked ? 1 : undefined })} />Add to bill</label>
              {on && <>
                <span className="bf-qty" role="group" aria-label={`How many: ${name}`}>
                  <button type="button" aria-label={`One less: ${name}`} disabled={x.qty === 1} onClick={() => setExtra(i, { qty: x.qty! - 1 })}>−</button><output>{x.qty}</output><button type="button" aria-label={`One more: ${name}`} disabled={x.qty! >= MAX_QTY} onClick={() => setExtra(i, { qty: x.qty! + 1 })}>+</button>
                </span>
                {each === null ? <span role="alert" className="bad">Write the charge as one amount, e.g. ₹500</span> : <span>{rs(each)} × {x.qty} = <b>{rs(extraCost(x))}</b></span>}
              </>}
            </div>
          </div>
        ) })}
        <button type="button" className="ab" onClick={() => set({ extras: [...f.extras, { name: '', price: '' }] })}>+ Add amenity</button>
        {extra > 0 && <p role="status" className="bf-extot">Extra amenities added to the bill: <b>{rs(extra)}</b></p>}
      </Section>

      <Section {...part('Payment')}>
        {priced && <div role="group" aria-label="Price from Pricing" className="bf-price">
          <div>{priced.lines.map(l => <span key={l.text}>{l.text} = {rupees(l.amount)}</span>)}<b>Price from Pricing: {rupees(priced.total)}</b></div>
          {numberOf(f.finalAmount) === priced.total ? <span>✓ Used as final amount</span> : <button type="button" className="ab" onClick={() => set({ finalAmount: String(priced.total) })}>Use {rupees(priced.total)}</button>}
        </div>}
        <div className={extra > 0 ? 'bf-two' : undefined} style={extra > 0 ? undefined : grid}>
          <F label="Final amount (₹)" required={!waiting} inputMode="numeric" value={f.finalAmount} bad={amountProblem(f.finalAmount)} onChange={v => set({ finalAmount: typedNumber(v) })} />
          {extra > 0 && <div className="bf-bal"><span style={{ ...lbl, margin: 0 }}>Extra amenities</span><b style={{ display: 'block', padding: '4px 0 0', fontSize: 20 }}>+ {rs(extra)}</b><span style={{ fontSize: 13, color: '#6b5e4b' }}>Total to pay {rs(toPay)}</span></div>}
          {site && f.paymentStatus !== 'Partly paid' ? <div className="bf-bal"><span style={{ ...lbl, margin: 0 }}>Paid on {there}</span><b style={{ display: 'block', padding: '4px 0 0', fontSize: 20 }}>{rs(numberOf(token))}</b></div>
            : <F label={site ? `Paid on ${there} (₹)` : 'Token amount received (₹)'} required inputMode="numeric" value={f.tokenAmount} bad={amountProblem(f.tokenAmount)} onChange={v => set({ tokenAmount: typedNumber(v) })} />}
          <div className="bf-bal"><span style={{ ...lbl, margin: 0 }}>Remaining balance</span><output aria-label="Remaining balance" style={{ display: 'block', padding: '4px 0 0', fontSize: 20, fontWeight: 700, color: balance > 0 ? '#a3352a' : balance < 0 ? '#b91c1c' : '#1f5f35' }}>{badMoney ? '—' : balance < 0 ? `Received is more than ${extra ? 'the total' : 'final'}` : rs(balance)}</output></div>
        </div>
        {site && <div className="bf-two" style={{ marginTop: 16 }}>
          <div>
            <label style={lbl} htmlFor={uid + 'ps'}>Payment status</label>
            <select id={uid + 'ps'} style={inp} value={f.paymentStatus} onChange={e => set({ paymentStatus: e.target.value })}><option value="">Not known (counts as paid)</option>{PAYMENT.map(x => <option key={x}>{x}</option>)}</select>
          </div>
          <Commission amount={f.finalAmount} value={f.commission} onChange={commission => set({ commission })} />
          <p style={{ gridColumn: '1/-1', margin: 0, fontSize: 14, color: keep < 0 ? '#a3352a' : '#3f3526' }}>Final earning after commission: <b>{rs(keep)}</b>. Only admins see the commission and this amount, never the guest.</p>
        </div>}
        <h3 style={{ margin: '18px 0 4px', fontSize: 15, color: '#2b2b2b' }}>Payments received for the balance</h3>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: '#6b5e4b' }}>Leave this empty until the guest pays. You can add each payment later in the booking.</p>
        {f.payments.map((p, i) => (
          <div key={i} role="group" aria-label={`Payment ${i + 1}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <input style={{ ...inp, flex: '1 1 120px', width: 'auto', minWidth: 0 }} aria-label="Amount (₹)" placeholder="Amount (₹)" required inputMode="numeric" aria-invalid={!!amountProblem(p.amount)} value={p.amount} onChange={e => setPay(i, { amount: typedNumber(e.target.value) })} />
            <input style={{ ...inp, flex: '1 1 140px', width: 'auto', minWidth: 0 }} aria-label="Date" type="date" required value={p.date} onChange={e => setPay(i, { date: e.target.value })} />
            <select style={{ ...inp, flex: '1 1 120px', width: 'auto', minWidth: 0 }} aria-label="Paid by" value={p.mode} onChange={e => setPay(i, { mode: e.target.value })}>{PAY_MODES.map(m => <option key={m}>{m}</option>)}</select>
            <button type="button" className="ab ab-del" aria-label={`Remove payment ${i + 1}`} onClick={() => set({ payments: f.payments.filter((_, k) => k !== i) })}>✕</button>
            {amountProblem(p.amount) && <p role="alert" style={{ ...wrongText, margin: 0, flexBasis: '100%' }}>{amountProblem(p.amount)}</p>}
          </div>
        ))}
        <button type="button" className="ab" onClick={() => set({ payments: [...f.payments, { amount: '', date: today(), mode: 'UPI' }] })}>+ Add payment</button>
      </Section>

      <Section {...part('UPI for payment')} hint="Where this guest pays the balance. The email and the WhatsApp message get a Make Payment link that opens a page with the amount, a QR code and this UPI. Leave it empty for no payment link.">
        <div className="bf-two">
          <div>
            <F label="UPI ID or UPI number" maxLength={100} placeholder="name@okaxis or 98765 43210" autoCapitalize="none" spellCheck={false} aria-invalid={badUpi} value={f.upiId} onChange={v => set({ upiId: v })} />
            {badUpi && <p role="alert" style={{ margin: '8px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>{UPI_WRONG}.</p>}
          </div>
          <F label="Name on the account (optional)" maxLength={60} placeholder="Shown to the guest" value={f.upiName} onChange={v => set({ upiName: v })} />
        </div>
        {prop && (upi || savedUpi) && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px', marginTop: 14 }}>
          <label className="tg-pill"><input type="checkbox" checked={upiFixed} onChange={e => { setKeepUpi(e.target.checked); setErr('') }} />Fixed for {prop.code}</label>
          <span role="status" style={{ flex: '1 1 240px', fontSize: 13, lineHeight: 1.5, color: '#6b5e4b', overflowWrap: 'anywhere' }}>{upiNews}</span>
        </div>}
        {!!upi && !badUpi && !upi.includes('@') && <p style={{ margin: '12px 0 0', fontSize: 13, lineHeight: 1.5, color: '#6b5e4b' }}>With a number the guest copies it and types the amount. With a UPI ID the guest also gets a QR code and a button with the amount filled in.</p>}
      </Section>

      <Section {...part('Wi-Fi and caretaker')} hint="What you change here is also saved in the property, so the next booking starts with it.">
        <div className="bf-two">
          <F label="Wi-Fi name" required maxLength={100} value={f.wifiName} onChange={v => set({ wifiName: v })} />
          <F label="Wi-Fi password" required maxLength={100} value={f.wifiPassword} onChange={v => set({ wifiPassword: v })} />
          <F label="Caretaker name" required maxLength={100} value={f.caretakerName} onChange={v => set({ caretakerName: v })} />
          <F label="Caretaker number" required inputMode="tel" maxLength={60} value={f.caretakerPhone} onChange={v => set({ caretakerPhone: phoneChars(v) })} />
        </div>
        {hasDemo(f) && <p style={{ ...warn, margin: '14px 0 0' }}>⚠ Demo details are filled in. Enter the real ones before you send the PDF to a guest. You only do it once per property.</p>}
      </Section>

      <Section {...part('Rules')} hint="Tick “Fixed” and the rule comes in the next bookings too. Without the tick it is only in this booking. The PDF shows both lists as one.">
        {LISTS.map((k, n) => {
          const who = k === 'rules' ? `all ${kinds}` : prop?.code || 'this property', title = k === 'rules' ? `Fixed rules for ${who}` : `Rules only for ${who}`, name = k === 'rules' ? 'Fixed rule' : 'Property rule', news = prop && change(k) ? ruleNews(lists[k]) : ''
          return (
            <div key={k} role="group" aria-label={title} style={{ border: '1px solid #ece4d6', borderRadius: 12, padding: 16, marginTop: n ? 14 : 0 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, color: '#2b2b2b' }}>{title}</h3>
              {!lists[k].length && <p style={{ margin: '0 0 12px', fontSize: 14, color: '#6b5e4b' }}>No rules here yet.</p>}
              {lists[k].map((r, i) => {
                const low = `${name.toLowerCase()} ${i + 1}`
                return (
                  <div key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px', marginBottom: 12 }}>
                    <LineBox style={{ ...inp, flex: '1 1 260px', width: 'auto', ...(r.off && { textDecoration: 'line-through', color: '#6b5e4b', background: '#f3efe7' }) }} aria-label={`${name} ${i + 1}`} required={!r.off} readOnly={r.off} maxLength={500}
                      placeholder={k === 'rules' ? 'e.g. Loud music only until 10 PM' : 'e.g. The terrace is closed at night'} value={r.text} onText={v => setRule(k, i, { text: v })} />
                    {prop && <label className="tg-pill">
                      <input type="checkbox" aria-label={`Fixed: ${low}`} checked={r.fixed} onChange={e => setRule(k, i, { fixed: e.target.checked })} />Fixed</label>}
                    {r.off ? <button type="button" className="ab" aria-label={`Put back ${low}`} onClick={() => setRule(k, i, { off: false })}>Put back</button>
                      : <button type="button" className="ab ab-del" aria-label={`Remove ${low}`} title="Remove from this booking" onClick={() => (r.at === undefined ? setLists(l => ({ ...l, [k]: l[k].filter((_, x) => x !== i) })) : setRule(k, i, { off: true, text: r.orig ?? r.text }))}>✕</button>}
                    {(r.off || (!r.fixed && r.at !== undefined)) && <span style={{ flexBasis: '100%', fontSize: 13, color: '#6b5e4b' }}>{r.off ? (r.fixed ? 'Not in this booking. It comes back in the next one.' : 'Not in this booking and not in the next ones.') : 'In this booking, but not in the next ones.'}</span>}
                  </div>
                )
              })}
              <button type="button" className="ab" onClick={() => setLists(l => ({ ...l, [k]: [...l[k], { text: '', fixed: false }] }))}>+ Add {name.toLowerCase()}</button>
              {news && <p role="status" style={{ margin: '14px 0 0', background: '#eef5f0', color: '#1f5f35', padding: '10px 14px', borderRadius: 10, fontSize: 14 }}>After you save, the next bookings of {who} change: {news}. Bookings made before stay the same.</p>}
            </div>
          )
        })}
        <label style={{ ...lbl, marginTop: 18 }} htmlFor={uid + 'n'}>Additional information (optional)</label>
        <textarea id={uid + 'n'} style={{ ...inp, minHeight: 80, resize: 'vertical' }} maxLength={3000} value={f.notes} onChange={e => set({ notes: e.target.value })} />
        {site && <><label style={{ ...lbl, marginTop: 18 }} htmlFor={uid + 'sn'}>Notes only for you (optional)</label>
          <textarea id={uid + 'sn'} style={{ ...inp, minHeight: 60, resize: 'vertical' }} maxLength={1000} value={f.siteNotes} onChange={e => set({ siteNotes: e.target.value })} /></>}
      </Section>

      </div>
      <aside className="bf-side" aria-label="Booking summary">
        {photo && <div className="bf-photo" style={{ backgroundImage: `url("${photo}")` }} />}
        <div className="bf-in">
          <h2>{prop ? `${prop.code} · ${prop.title}` : 'No property chosen yet'}</h2>
          <p>{f.guestName.trim() || 'Guest name not filled yet'}</p>
          <dl>
            {site && <><dt>From</dt><dd>{siteName || '–'}</dd></>}<dt>Booking ID</dt><dd>{bid.full || '–'}</dd>
            <dt>Check-in</dt><dd>{f.checkIn ? fmtDay(f.checkIn) : '–'}</dd>
            <dt>Check-out</dt><dd>{f.checkOut ? fmtDay(f.checkOut) : '–'}</dd>
            <dt>Nights</dt><dd>{nights > 0 ? nights : '–'}</dd>
            <dt>People</dt><dd>{f.visitors || '–'}</dd>
            <dt className="sum">Final</dt><dd className="sum">{f.finalAmount ? rs(Number(f.finalAmount)) : '–'}</dd>
            {extra > 0 && <><dt>Extras</dt><dd>+ {rs(extra)}</dd><dt>Total to pay</dt><dd>{rs(toPay)}</dd></>}
            <dt>Received</dt><dd>{numberOf(token) || later ? rs(numberOf(token) + later) : '–'}</dd>
            <dt>Left to pay</dt><dd style={{ color: balance > 0 ? '#a3352a' : '#1f5f35' }}>{f.finalAmount && balance >= 0 ? rs(balance) : '–'}</dd>
          </dl>
          <ul className="bf-nav">{parts.map(t => <li key={t}><button type="button" aria-label={`${t}, ${ok[t] ? 'filled' : 'not finished'}`} className={ok[t] ? 'ok' : ''} onClick={() => goPart(t)}><i aria-hidden="true">{ok[t] ? '✓' : ''}</i>{t}</button></li>)}</ul>
        </div>
        <div className="bf-act">
        {err && <p role="alert">{err}</p>}
        <button className="ab ab-primary" disabled={busy}>{busy ? 'Saving…' : booking ? 'Save booking' : 'Create booking and PDF'}</button>
        <button type="button" className="ab" onClick={cancel}>Cancel</button>
        </div>
      </aside></div>
    </form>
  )
}

// ---- one booking: who and when on top, then what to send, money and IDs; all details beside it ----
const DETAIL_CSS = `
.gm-bubble{margin:0;padding:14px;border-radius:12px;background:#e5f6df;font:inherit;font-size:15px;line-height:1.55;color:#262626;white-space:pre-wrap;overflow-wrap:anywhere}
.bd-hero{background:#fff;border:1px solid #ece4d6;border-radius:16px;margin:14px 0 16px;overflow:hidden}
.bd-top{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px 22px 16px}
main .bd-top h1{margin:0;font-size:26px;line-height:1.25;color:#1f3d2b;overflow-wrap:anywhere}
.bd-top h1 span{font-weight:600;color:#7a5c1e}
.bd-top p{margin:6px 0 0;font-size:15px;color:#5b4f3e}
.bd-stay{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid #ece4d6;background:#faf7f2}
.bd-stay div{padding:14px 22px}
.bd-stay div+div{border-left:1px solid #ece4d6}
.bd-stay span{display:block;font-size:13px;color:#5b4f3e}
.bd-stay b{display:block;margin:2px 0;font-size:18px;color:#2b2b2b;font-variant-numeric:tabular-nums}
.bd-acts{display:flex;flex-wrap:wrap;gap:8px;padding:14px 22px;border-top:1px solid #ece4d6}
.bd-acts .ab-del{margin-left:auto}
.bd-cols{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);gap:16px;align-items:start}
.bd-send{display:flex;flex-wrap:wrap;gap:8px}
.bd-send .ab{flex:1 1 100px;height:44px;text-decoration:none;white-space:nowrap}
.bd-send .ab-primary{flex-basis:100%;height:48px;font-size:15px}
.bd-see{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px;padding:12px 14px;background:#faf7f2}
.bd-see>span{flex:1 1 170px;font-size:14px;font-weight:600;color:#3f3526}
.bd-see .ab{flex:1 1 76px;height:40px;text-decoration:none}
@media(max-width:480px){.bd-see>span{flex-basis:100%}}
.bd-copy{display:grid;gap:14px;margin-top:20px;padding-top:18px;border-top:1px solid #ece4d6}
.bd-copy h3{margin:0;font-size:15px;color:#1f3d2b}
.bd-cr label{display:block;font-size:13px;font-weight:600;color:#3f3526;margin-bottom:5px}
.bd-cr>div{display:flex;gap:8px}
.bd-cr input{flex:1;min-width:0;height:42px;box-sizing:border-box;padding:0 12px;border:1px solid #e4dccf;background:#faf7f2;font:inherit;font-size:14px;color:#3f3526;text-overflow:ellipsis}
.bd-cr .ab{flex:none;width:92px;height:42px}
.bd-bar{height:8px;background:#efe8dc;overflow:hidden;margin:2px 0 16px}
.bd-bar i{display:block;height:100%;background:#2f7a4b}
.bd-sums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:12px}
.bd-sums span{font-size:13px;color:#5b4f3e}
.bd-sums b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.bd-pay{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto;gap:10px;align-items:end;margin-top:16px;padding:14px;background:#faf7f2;border-radius:12px}
.bd-pay input,.bd-pay select{height:42px!important;padding-top:0!important;padding-bottom:0!important;background-color:#fff!important}
.bd-pay .ab{height:42px}
.bd-dl{margin:0;font-size:14px}
.bd-dl>div{padding:9px 0;border-top:1px solid #f1eadf}
.bd-dl>div:first-child{border-top:0;padding-top:0}
.bd-dl dt{font-size:13px;color:#6b5e4b}
.bd-dl dd{margin:1px 0 0;font-weight:600;color:#2b2b2b;overflow-wrap:anywhere;white-space:pre-wrap}
.bd-idhead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:18px 0 10px}
.bd-idhead p{margin:0;font-size:14px;color:#5b4f3e}
main.ed-sq:not(#_) :is(.bd-stay,.bd-stay div,.bd-acts,.bd-copy,.bd-dl>div,.bd-hero~.bd-cols li){border-radius:0!important}
@media (max-width:1000px){.bd-cols{grid-template-columns:minmax(0,1fr);gap:0}.bd-dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));column-gap:28px}.bd-dl>div:first-child{padding-top:9px;border-top:1px solid #f1eadf}}
@media (max-width:640px){.bd-top,.bd-acts{padding-left:16px;padding-right:16px}main .bd-top h1{font-size:22px}
  .bd-stay{grid-template-columns:repeat(2,minmax(0,1fr))}.bd-stay div{padding:12px 16px}.bd-stay div:nth-child(3){border-left:0}.bd-stay div:nth-child(n+3){border-top:1px solid #ece4d6}
  .bd-acts .ab{flex:1 1 40%;height:44px;margin:0}
  .bd-sums b{font-size:17px}.bd-pay{grid-template-columns:repeat(2,minmax(0,1fr))}.bd-pay>:first-child,.bd-pay .ab{grid-column:1/-1}
  .bd-pay input,.bd-pay select,.bd-cr input{font-size:16px!important}.bd-cr .ab{width:78px}}
`

/** Money received so far; the admin adds each later payment here */
function Payments({ b, closed, onSaved }: { b: Detail; closed: boolean /* no-show: only shown */; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(b.balance || '')), [date, setDate] = useState(today()), [mode, setMode] = useState('UPI')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const uid = useId()
  useEffect(() => { setAmount(String(b.balance || '')) }, [b.balance])
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (amountProblem(amount)) return setErr(amountProblem(amount))
    if (!Number(amount)) return setErr('Enter the amount received.')
    if (!date || date > today()) return setErr('Enter the day the money was received (not in the future).')
    if (Number(amount) > b.balance) return setErr(`Only ${rs(b.balance)} is left to pay.`)
    setBusy(true); const r = await api(`${BASE}/${b.id}/payments`, { method: 'POST', body: JSON.stringify({ amount: Number(amount), date, mode }) }); setBusy(false)
    if (r.ok) setErr(''); else setErr(r.error)
    onSaved()
  }
  const remove = async (p: Payment) => {
    if (!(await ask({ title: 'Remove this payment?', rows: [['Amount', rs(p.amount)], ['Received', `${fmtDay(p.date)}, ${p.mode}`]], yes: 'Remove payment', no: 'Keep', danger: true }))) return
    const r = await api(`${BASE}/${b.id}/payments/${p.id}`, { method: 'DELETE' }); if (!r.ok) tell('That did not work', r.error); onSaved()
  }
  const line = (key: string, name: string, info: string, n: number, del?: React.ReactNode) => <li key={key} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px', padding: '10px 0', borderBottom: '1px solid #ece4d6', fontSize: 14 }}><span style={{ flex: '1 1 200px', minWidth: 0 }}><b>{name}</b> <span style={{ color: '#6b5e4b' }}>{info}</span></span><b style={{ fontVariantNumeric: 'tabular-nums' }}>{rs(n)}</b>{del}</li>
  return (
    <Section title="Payments" hint={closed ? undefined : 'Add each payment when the guest pays. The PDF is updated at once. Guest takes a bonfire or barbecue later? Click Edit and tick “Add to bill”.'}>
      <div className="bd-sums">
        {([[b.extrasAmount ? 'Total to pay' : 'Final amount', b.total, '#2b2b2b'], ['Received', b.paid, '#1f5f35'], ...(closed ? [] : [['Left to pay', b.balance, b.balance ? '#a3352a' : '#1f5f35']])] as [string, number, string][]).map(([k, n, color]) => <div key={k}><span>{k}</span><b style={{ color }}>{rs(n)}</b></div>)}
      </div>
      {b.extrasAmount > 0 && <p style={{ margin: '0 0 12px', fontSize: 14, color: '#5b4f3e' }}>Final amount {rs(b.finalAmount)} + extra amenities {rs(b.extrasAmount)} ({b.extras.filter(x => x.qty).map(x => `${x.name}${x.qty! > 1 ? ` × ${x.qty}` : ''}`).join(', ')})</p>}
      {!closed && <div className="bd-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((b.paid / (b.total || 1)) * 100))}%` }} /></div>}
      <ul aria-label="Payments received" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {line('token', b.platform ? `Paid on ${b.platform}` : 'Token', b.platform ? '' : fmtDay(b.bookingDate), b.tokenAmount)}
        {b.payments.map(p => line(p.id!, p.mode, [fmtDay(p.date), p.by && `added by ${p.by}`].filter(Boolean).join(', '), p.amount, !closed && <button type="button" className="ab ab-del" aria-label={`Remove payment of ${rs(p.amount)}`} onClick={() => remove(p)}>Remove</button>))}
      </ul>
      {!closed && (b.balance > 0 ? <form onSubmit={add} noValidate className="bd-pay">
        <div><label style={lbl} htmlFor={uid + 'a'}>Amount received (₹)</label><input id={uid + 'a'} style={inp} inputMode="numeric" value={amount} onChange={e => { const v = typedNumber(e.target.value); setAmount(v); setErr(amountProblem(v)) }} /></div>
        <div><label style={lbl} htmlFor={uid + 'd'}>Date</label><input id={uid + 'd'} style={inp} type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} /></div>
        <div><label style={lbl} htmlFor={uid + 'm'}>Paid by</label><select id={uid + 'm'} style={inp} value={mode} onChange={e => setMode(e.target.value)}>{PAY_MODES.map(m => <option key={m}>{m}</option>)}</select></div>
        <button className="ab ab-primary" disabled={busy}>Add payment</button>
      </form> : <p style={{ margin: '14px 0 0', color: '#1f5f35', fontWeight: 600, fontSize: 14 }}>Paid in full ✓</p>)}
      {err && <p role="alert" style={{ margin: '10px 0 0', color: '#a3352a', fontWeight: 600, fontSize: 14 }}>{err}</p>}
    </Section>
  )
}

/** A text to copy and paste somewhere else */
function CopyRow({ label, value, button, html }: { label: string; value: string; button: string /* what it copies, for screen readers */; html?: string /* pasted into Gmail etc. with its buttons and bold text */ }) {
  const [done, setDone] = useState(false)
  const uid = useId()
  const copy = async () => { try { if (html && navigator.clipboard.write && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([value], { type: 'text/plain' }) })]); else await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2000) } catch { tell('Copy this text', value) } }
  return (
    <div className="bd-cr">
      <label htmlFor={uid}>{label}</label>
      <div>
        <input id={uid} readOnly value={value.replace(/\s*\n\s*/g, ' ')} onFocus={e => e.target.select()} />
        <button type="button" className="ab" aria-label={`${button}: ${label}`} onClick={copy}><span aria-live="polite">{done ? 'Copied ✓' : 'Copy'}</span></button>
      </div>
    </div>
  )
}

/** One side of an ID. Older photos are only in Google Drive: shown when this browser is logged in there, else just the link */
function IdPhoto({ side, name, here, drive }: { side: string; name: string; here: string; drive: string }) {
  const [bad, setBad] = useState(false), file = drive.match(/\/d\/([^/]+)/)?.[1]
  return (
    <div style={{ minWidth: 0 }}>
      <a href={here || drive} target="_blank" rel="noreferrer" title="Open in full size" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 170, borderRadius: 10, overflow: 'hidden', background: '#f3ede3', border: '1px solid #e4dccf', color: '#6b5e4b', fontSize: 13.5, textAlign: 'center', textDecoration: 'none' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {bad ? <span style={{ padding: 10 }}>{drive ? 'This photo is in Google Drive. Tap to open it.' : 'The photo could not be loaded.'}</span> : <img src={here || `https://drive.google.com/thumbnail?id=${file}&sz=w800`} referrerPolicy="no-referrer" alt={`${side} of ${name}'s ID`} loading="lazy" onError={() => setBad(true)} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />}
      </a>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4, fontSize: 13.5, color: '#4a4136' }}><span style={{ textTransform: 'capitalize' }}>{side}</span>{drive && <a href={drive} target="_blank" rel="noreferrer" aria-label={`${side} of ${name}'s ID in Google Drive`} style={{ color: '#1e4e8c' }}>Drive ↗</a>}</div>
    </div>
  )
}

function BookingDetail({ id, created, onBack, onEdit }: { id: string; created: boolean; onBack: () => void; onEdit: (b: Detail) => void }) {
  const [res, setRes] = useState<ApiResult<Detail> | null>(null)
  const [mail, setMail] = useState<EmailResult>(null)
  const [busy, setBusy] = useState(false)
  const [qrNews, setQrNews] = useState('')
  const load = useCallback(() => { api<Detail>(`${BASE}/${id}`).then(setRes) }, [id])
  useEffect(() => { load() }, [load])
  if (!res) return <Skeleton />
  if (!res.ok) return <><button className="ab" style={{ marginBottom: 14 }} onClick={onBack}>← All bookings</button><Notice {...res} onRetry={load} /></>
  const b = res.data
  const off = b.status === 'cancelled', gone = b.noShowKept != null, dead = off || gone // dead: the guests' ID link does not work
  const m = b.messages
  const wa = (phone: string) => waLink(phone, m.whatsapp), cc = b.moreEmails ?? [], phones = b.morePhones ?? []
  const sendMail = async () => {
    setBusy(true); setMail(null)
    const r = await api<EmailResult>(`${BASE}/${id}/email`, { method: 'POST' })
    setBusy(false); setMail(r.ok ? r.data : { sent: false, reason: r.error }); load()
  }
  const removeId = async (g: GuestId) => {
    if (!(await ask({ title: `Delete the ID of ${g.name}?`, text: 'This cannot be undone.', yes: 'Delete ID', no: 'Keep', danger: true }))) return
    const r = await api(`${BASE}/${id}/ids/${g.id}`, { method: 'DELETE' }); if (!r.ok) tell('That did not work', r.error); load()
  }
  const remove = async () => {
    if (b.platformId) { if (await removePlatformBooking({ id: b.platformId, platform: b.platform!, guestName: b.guestName, synced: b.synced ?? undefined }, m => tell('That did not work', m))) onBack(); return }
    if (!(await ask({ title: 'Delete this booking?', rows: [['Booking', b.ref], ['Guest', b.guestName], ['Guest IDs', `${b.guestIds.length} (deleted too)`]], text: 'This cannot be undone.', yes: 'Delete booking', no: 'Keep', danger: true }))) return
    const r = await api(`${BASE}/${id}`, { method: 'DELETE' }); if (!r.ok) tell('That did not work', r.error); else onBack()
  }
  // the row of the other site is the one that takes the dates
  const own = b.platformId ? { ...b, kind: 'platform' as const, id: b.platformId, ref: b.reference ?? '', source: b.platform } : { ...b, kind: 'direct' as const }
  const setCancelled = async () => { setBusy(true); await (off ? undoCancel : cancelBooking)(own); setBusy(false); load() }
  const hotel = b.propertyCode.startsWith('HL'), people = Math.max(b.visitors, b.staying)
  // dates, money and property are on top of the page
  const rows: [string, React.ReactNode][] = [
    ...(b.platformId ? [['Payment status', b.paymentStatus || 'Not known'], ['Platform commission', rs(b.commission ?? 0)], ['Final earning after commission', rs(b.finalAmount - (b.commission ?? 0))], ['Notes only for you', b.siteNotes]] as [string, React.ReactNode][] : []),
    ['Mobile', [b.phone, ...phones].filter(Boolean).join('\n')], ['Email', [b.email, ...cc].filter(Boolean).join('\n')], b.idType === ID_LATER ? ['ID of the guest', 'The guests upload it with the guest ID link.'] : [b.idType || 'Aadhaar', !b.idType || b.idType === 'Aadhaar' ? b.aadhaar?.replace(/(\d{4})(?=\d)/g, '$1 ') : b.aadhaar],
    ...(hotel ? [['Number of people', b.visitors || b.staying], ['Rooms', b.room ? `${b.room} × ${b.rooms || 1}` : 'Category not chosen']] as [string, React.ReactNode][] : [['People coming', b.visitors], ['People staying', people ? String(b.staying) : '']] as [string, React.ReactNode][]),
    ...(gone ? [['No-show, you kept', rs(b.noShowKept!)] as [string, string]] : []), ['Extra amenities in the bill', b.extras.filter(x => x.qty).map(x => `${[x.name, x.time].filter(Boolean).join(', ')}: ${rs(amountOf(x.price) ?? 0)} × ${x.qty} = ${rs(extraCost(x))}`).join('\n')], ['Extra amenities, not taken', b.extras.filter(x => !x.qty).map(x => [x.name, x.price, x.time].filter(Boolean).join(', ')).join('\n')],
    ['Wi-Fi name', b.wifiName], ['Wi-Fi password', b.wifiPassword], ['Caretaker', [b.caretakerName, b.caretakerPhone].filter(Boolean).join(', ')], ['UPI for payment', [b.payTo.upiId, b.payTo.upiName].filter(Boolean).join(', ')], ['Additional information', b.notes],
    ['Booking date', fmtDay(b.bookingDate)], ['Added by', [b.createdBy, fmt(b.createdAt)].filter(Boolean).join(', ')],
  ]
  const nights = Math.round((Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 864e5)
  return (
    <div>
      <style>{DETAIL_CSS}</style>
      <button className="ab" onClick={onBack}>← All bookings</button>
      <div className="bd-hero">
        <div className="bd-top">
          <div><h1><span>{b.ref} · </span>{b.guestName}</h1><p>{b.propertyCode} · {b.propertyTitle}</p>{b.platform && <p>Booked on <b>{b.platform}</b>{b.reference && `, ${b.reference}`}</p>}</div>
          <Badge text={gone ? 'no-show' : b.status} tone={gone ? 'amber' : off ? 'red' : 'green'} />
        </div>
        <div className="bd-stay">
          <div><span>Check-in</span><b>{fmtDay(b.checkIn)}</b><span>{clock(b.checkInTime)}</span></div>
          <div><span>Check-out</span><b>{fmtDay(b.checkOut)}</b><span>{clock(b.checkOutTime)}</span></div>
          <div><span>Stay</span><b>{nights > 0 ? `${nights} night${nights === 1 ? '' : 's'}` : 'Day visit'}</b><span>{people ? `${people} ${people === 1 ? 'person' : 'people'}` : 'Number of guests not given'}</span></div>
          {dead ? <div><span>{gone ? 'You kept' : 'Received'}</span><b>{rs(gone ? b.noShowKept! : b.paid)}</b><span>of {rs(b.total)}</span></div>
            : <div><span>Left to pay</span><b style={{ color: b.balance ? '#a3352a' : '#1f5f35' }}>{b.balance ? rs(b.balance) : 'Nothing'}</b><span>of {rs(b.total)}</span></div>}
        </div>
        <div className="bd-acts">
          <button className="ab" onClick={() => onEdit(b)}>Edit</button>
          <button className="ab" disabled={busy} onClick={setCancelled}>{off ? 'Undo cancellation' : 'Cancel booking'}</button>
          {!off && <button className="ab" disabled={busy} onClick={async () => { await (gone ? undoNoShow(own) : markNoShow({ ...own, suggested: b.platformId ? platformKept(b.finalAmount, b.commission ?? 0, b.paymentStatus) : b.paid, max: b.total })); load() }}>{gone ? 'Undo no-show' : 'Guest did not come'}</button>}
          {!(off && b.synced) && <button className="ab ab-del" onClick={remove}>Delete</button>}
        </div>
      </div>
      {created && <p role="status" style={{ margin: '0 0 12px', background: '#d9f2e0', color: '#1f5f35', padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>Booking saved and PDF ready. Nothing is sent yet: use the WhatsApp and email buttons below.</p>}
      {mail && <p role="status" style={{ margin: '0 0 12px', background: mail.sent ? '#d9f2e0' : '#fbe7c6', color: mail.sent ? '#1f5f35' : '#8a5a12', padding: '10px 14px', borderRadius: 10, fontSize: 14 }}>{mail.sent ? `PDF emailed to ${mail.to}${mail.cc?.length ? `, CC ${mail.cc.join(', ')}` : ''}.${mail.refused?.length ? ` Not accepted: ${mail.refused.join(', ')}. Check these addresses.` : ''}` : `Not emailed: ${mail.reason}`}</p>}

      {!dead && b.openDates.length > 0 && <p role="alert" style={{ margin: '0 0 12px', background: '#fbe7c6', color: '#8a5a12', padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>⚠ Opened on the website although booked: {b.openDates.map(d => fmtDay(d)).join(', ')}. Close them in the property’s calendar.</p>}
      {hasDemo(b) && <p role="alert" style={{ ...warn, margin: '0 0 12px' }}>⚠ This booking still has demo Wi-Fi or caretaker details. Click Edit and enter the real ones before you send the PDF.</p>}
      {!dead && b.platformId && (isWaiting(b) ? <p role="alert" style={{ ...warn, margin: '0 0 12px' }}>⚠ Only the dates came from {b.platform}. Click Edit and fill in the guest and the amount.</p>
        : !b.finalAmount ? <p role="alert" style={{ ...warn, margin: '0 0 12px' }}>⚠ This booking has no amount yet, so the messages say nothing about the price. Click Edit to add it.</p>
        : !b.paymentStatus && <p role="status" style={{ ...warn, margin: '0 0 12px' }}>The payment status is not known, so the messages say that the amount is paid on {b.platform}. Does the guest pay at the property? Click Edit and change it.</p>)}
      <div className="bd-cols"><div>
      <Section title="Send to guest" hint="WhatsApp opens with the message and links ready; you press send.">
        <div className="bd-send">
          <a className="ab ab-primary" href={wa(b.phone)} target="_blank" rel="noreferrer">{b.phone ? 'Send on WhatsApp' : 'Send on WhatsApp (choose the chat)'}</a>
          {phones.map(p => <a key={p} className="ab" href={wa(p)} target="_blank" rel="noreferrer">WhatsApp to {p}</a>)}
          {b.email && <button className="ab" disabled={busy} onClick={sendMail}>{busy ? 'Please wait…' : 'Send email'}</button>}
          {b.platformId && b.email && !dead && b.checkOut >= today() && <PlatformEmail id={b.platformId} email={b.email} sentAt={b.siteEmailedAt} label="Email without price" onSent={load} />}
        </div>
        {cc.length > 0 && <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b5e4b', overflowWrap: 'anywhere' }}>Email goes to {b.email}, CC {cc.join(', ')}</p>}
        {!dead && !b.map.exact && <p style={{ ...warn, margin: '12px 0 0' }}>📍 {b.propertyCode || 'This property'} has no exact Google Maps link. {b.map.url ? <>Guests get <a href={b.map.url} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>directions to its address</a>, which can be some way off.</> : 'Guests get no location.'} Add the link in Properties &amp; Availability → Edit → Google Maps link.</p>}
        {!dead && b.balance > 0 && !b.payTo.upiId && !b.payTo.qr && <p style={{ ...warn, margin: '12px 0 0' }}>💳 No UPI in this booking, so the messages have no Make Payment link. Click Edit and add it under UPI for payment.</p>}
        <div className="bd-see" role="group" aria-label="See it before you send">
          <span>See it before you send</span>
          <a className="ab" href={`${BASE}/${id}/message/whatsapp`} target="_blank" rel="noreferrer">WhatsApp</a>
          <a className="ab" href={`${BASE}/${id}/message/email`} target="_blank" rel="noreferrer">Email</a>
          <a className="ab" href={`${BASE}/${id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
        </div>
        {b.emailedAt && <p style={{ margin: '10px 0 0', fontSize: 13, color: '#6b5e4b' }}>Last emailed {fmt(b.emailedAt)}</p>}
        <div className="bd-copy">
          <h3>Or copy and paste it yourself</h3>
          <CopyRow label="WhatsApp message" value={m.whatsapp} button="Copy message" />
          <CopyRow label="Booking PDF link" value={b.links.pdf} button="Copy link" />
          {!dead && b.map.url && <CopyRow label="Location link" value={b.map.url} button="Copy link" />}
          {!dead && b.balance > 0 && (b.payTo.upiId || b.payTo.qr) && <CopyRow label="Make Payment link" value={b.links.pay} button="Copy link" />}
          {!dead && b.balance > 0 && b.payTo.qr && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 0' }}><span style={{ flex: '1 1 180px', fontSize: 14 }}>QR code to pay {rupees(b.balance)}{qrNews && <span role="status" style={{ display: 'block', fontSize: 13, color: '#1f5f35' }}>{qrNews}</span>}</span><CopyQr src={b.payTo.qr} onDone={(_ok, text) => setQrNews(text)} /></div>}
          {b.email && <CopyRow label="Guest’s email address" value={b.email} button="Copy address" />}
          {cc.length > 0 && <CopyRow label="CC emails" value={cc.join(', ')} button="Copy addresses" />}
          <CopyRow label="Email subject" value={m.subject} button="Copy subject" />
          <CopyRow label="Email message" value={m.emailText} html={m.emailHtml} button="Copy message" />
        </div>
      </Section>

      {!dead && <Section title="Message for caretaker" hint="Short and simple: who comes, when, and how much money to take. You press send in WhatsApp.">
        <CaretakerMessage booking={{ ...b, extras: b.extras ?? [], ...b.payTo, qr: b.payTo.qr ? new URL(b.payTo.qr, b.links.pay).href : '' }} phone={b.caretakerPhone ?? ''} name={b.caretakerName ?? ''} qrSrc={b.payTo.qr ?? ''} />
      </Section>}

      {!off && <Payments b={b} closed={gone} onSaved={load} />}
      <Section title={`Guest IDs (${b.guestIds.length}${people ? ` of ${people}` : ''})`} hint={`${off ? 'The booking is cancelled, so the link does not work.' : gone ? 'The guest did not come, so the link does not work.' : 'Send this link to the guests. Each one uploads their ID, and only people in Admin team can see it.'}`}>
        {!dead && <CopyRow label="Guest ID link" value={b.links.ids} button="Copy link" />}
        <div className="bd-idhead" style={dead ? { marginTop: 0 } : undefined}><p>{b.guestIds.length ? 'Uploaded IDs' : 'No IDs uploaded yet.'}</p><span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{b.drive?.folder && <a className="ab" href={b.drive.folder} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Open Drive folder</a>}{(!dead || b.drive) && <button className="ab" onClick={load}>Refresh</button>}</span></div>
        {b.drive?.problem && <p role="alert" style={{ margin: '0 0 12px', padding: '10px 12px', borderRadius: 10, background: '#fdecea', color: '#8f2d22', fontSize: 14, lineHeight: 1.5 }}>{b.guestIds.some(g => g.hasPhotos && !g.front) && 'These IDs are safe here, but not in Google Drive yet. '}{b.drive.problem}</p>}
        {b.guestIds.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 14 }}>
            {b.guestIds.map(g => (
              <div key={g.id} style={{ border: '1px solid #ece4d6', borderRadius: 12, padding: 12, minWidth: 0 }}>
                <b style={{ overflowWrap: 'anywhere' }}>{g.name}</b>
                {(g.phone || g.email) && <div style={{ display: 'grid', gap: 2, margin: '4px 0', fontSize: 14.5 }}>
                  {([[g.phone, 'tel:' + g.phone.replace(/[^\d+]/g, '')], [g.email, 'mailto:' + g.email]] as const).filter(x => x[0]).map(([t, href]) => <a key={href} href={href} style={{ color: '#1e4e8c', overflowWrap: 'anywhere', padding: '3px 0' }}>{t}</a>)}
                </div>}
                <div style={{ fontSize: 13, color: '#6b5e4b', marginBottom: 8 }}>{g.idType} · {fmt(g.createdAt)}</div>
                {!g.hasPhotos && !g.front ? <p style={{ margin: 0, fontSize: 13, color: '#6b5e4b' }}>Photos deleted automatically after the stay.</p>
                  : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                    {([['front', g.hasPhotos, g.front], ['back', g.hasBack, g.back]] as const).filter(x => x[1] || x[2]).map(([s, ok, drive]) => <IdPhoto key={s + ok + drive} side={s} name={g.name} here={ok ? `${BASE}/${id}/ids/${g.id}/${s}` : ''} drive={drive} />)}
                  </div>}
                <button className="ab ab-del" style={{ marginTop: 10 }} onClick={() => removeId(g)}>Delete ID</button>
              </div>
            ))}
          </div>
        )}
        <p style={{ margin: '14px 0 0', fontSize: 13, lineHeight: 1.5, color: '#6b5e4b' }}>{!dead && 'The link works until 7 days after check-out. '}{b.drive && <>The IDs and the booking PDF are saved in Google Drive, in the folder “{b.drive.name}”. </>}{b.drive ? 'The folder is' : 'Photos are'} deleted automatically 30 days after check-out ({fmtDay(b.photosDeleteOn)}); names, mobile numbers and emails stay here.</p>
      </Section>

      </div>
      <Section title="Booking details">
        <dl className="bd-dl">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </Section></div>
    </div>
  )
}

export function BookingsPanel({ content, onProperty, jump, onJumped }: { jump?: BookingJump | null; onJumped?: () => void; content: SiteContent; onProperty: (u: PropertyUpdate) => void }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'form'; booking?: Detail; start?: BookingStart } | { v: 'detail'; id: string; created: boolean }>(!jump || 'property' in jump ? { v: 'list' } : 'id' in jump ? { v: 'detail', id: jump.id, created: false } : { v: 'form', start: jump.start })
  useEffect(() => { onJumped?.() }, []) // eslint-disable-line react-hooks/exhaustive-deps -- used once, the next visit starts with the list
  const [target, setTarget] = useState(jump && 'property' in jump ? jump : null), reached = useCallback(() => setTarget(null), [])
  const [month, setMonth] = useState(() => ({ ...thisMonth(), ...(target && { prop: target.property, y: Number(target.day.slice(0, 4)), m: Number(target.day.slice(5, 7)) - 1 }) })) // kept while a booking is open
  useLeaveGuard([month.msgDrafts, month.stayDrafts].some(d => d && Object.keys(d).length > 0)) // typed in "Details", also while a booking is open
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const [page, setPage] = useState(1)
  const [res, setRes] = useState<ApiResult<Booking[]> | null>(null)
  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: '20', ...(search.trim() && { search: search.trim() }) })
    api<Booking[]>(`${BASE}?${p}`).then(r => { if (r.ok && !r.data.length && page > 1) setPage(n => n - 1); else setRes(r) })
  }, [page, search])
  const listing = view.v === 'list'
  useEffect(() => { if (listing) load() }, [listing, load])
  useEffect(() => { setPage(1) }, [search])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [view])

  if (view.v === 'form') {
    const old = view.booking
    return <BookingForm content={content} onProperty={onProperty} start={view.start} booking={old} onCancel={() => setView(old ? { v: 'detail', id: old.id, created: false } : { v: 'list' })} onDone={id => setView({ v: 'detail', id, created: !old })} />
  }
  if (view.v === 'detail') return <BookingDetail id={view.id} created={view.created} onBack={() => setView({ v: 'list' })} onEdit={booking => setView({ v: 'form', booking })} />
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 26, color: G }}>Bookings</h1>
        {/* the page of one property has its own button */}
        {(q.trim() || !content.properties.some(p => p.id === month.prop)) && <button className="ab ab-primary" style={{ marginLeft: 'auto' }} onClick={() => setView({ v: 'form' })}>+ New booking</button>}
        <p style={{ flexBasis: '100%', margin: 0, fontSize: 14, color: '#6b5e4b' }}>Offline bookings and bookings from Airbnb, MakeMyTrip and other sites, for all your properties.</p>
      </div>
      <input style={{ ...inp, marginBottom: 16 }} type="search" aria-label="Search bookings" placeholder="Search offline bookings: guest, phone, email, property, booking number…" value={q} onChange={e => setQ(e.target.value)} />
      {!q.trim() ? <BookingsHome target={target} onReached={reached} onProperty={onProperty} content={content} view={month} setView={setMonth} onOpen={id => setView({ v: 'detail', id, created: false })} onNew={start => setView({ v: 'form', start })} /> : <>
      {!res ? <Skeleton />
        : !res.ok ? <Notice {...res} onRetry={load} />
        : !res.data.length ? <EmptyState icon="🔎" title="No bookings match your search.">Try part of the name, the phone number or the booking ID.</EmptyState>
        : <div role="group" aria-label="Bookings found" style={{ display: 'grid', gap: 12 }}>
          {res.data.map(b => (
            <button key={b.id} onClick={() => setView({ v: 'detail', id: b.id, created: false })} style={{ ...card, textAlign: 'left', font: 'inherit', color: '#2b2b2b', cursor: 'pointer', width: '100%' }}>
              <span style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{b.guestName}</b><span style={{ fontSize: 13, color: '#6b5e4b' }}>{[b.ref, b.platform, b.reference].filter(Boolean).join(', ')}</span>
                {b.status === 'cancelled' && <Badge text="cancelled" tone="red" />}
                <span style={{ marginLeft: 'auto' }}><Badge text={b.noShowKept != null ? `No-show, kept ${rs(b.noShowKept)}` : b.balance ? `${rs(b.balance)} left` : 'Paid in full'} tone={b.balance ? 'amber' : 'green'} /></span>
              </span>
              <span style={{ display: 'block', fontSize: 14, color: '#4a4136', marginTop: 8, lineHeight: 1.6 }}>{b.propertyCode} · {b.propertyTitle}<br />{fmtDay(b.checkIn)} → {fmtDay(b.checkOut)} · IDs {b.idCount}{Math.max(b.visitors, b.staying) ? ` of ${Math.max(b.visitors, b.staying)}` : ''}</span>
            </button>
          ))}
        </div>}
      {res?.ok && <Pager meta={res.meta} onPage={setPage} />}</>}
    </div>
  )
}
