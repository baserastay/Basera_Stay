'use client'
// Admin → Pricing: the price of every property in one place. Farmhouses and Airbnbs: for the whole property (with a charge per extra guest) or per person.
// Hotels: per room category. Everything goes into the page's content and is stored with "Save changes", like the other website sections.
import { useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Pricing, PropertyItem, RoomType, SiteContent } from '@/lib/types'
import { countProblem, amountProblem, typedCount } from '@/lib/amounts'
import { addDays, isDate, localToday } from '@/lib/stayDates'
import { EXTRA, editPricing, emptyRows, hasPricing, lowDefault, lowOn, lowText, partChanged, partProblem, pricingProblem, quote, quoteProblem, ROOM_BASE, roomNight, rupees, tierGroups, tiersOf, weekendNames, WEEK, withPricing, type PricePart } from '@/lib/pricing'
import { kindLabel, stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { isAirbnbStay, isHotelStay } from '@/lib/urls'
import { maxGuestsOf, withMaxGuests } from '@/lib/guestOptions'
import { img } from '@/lib/img'
import { ask } from './askDialog'
import { mayLeave, useLeaveGuard } from './leaveGuard'
import RateCalendar, { UpdateRow, type Saver } from './RateCalendar'
import { nightsOf, type BookingDates } from './BookingsPanel'

function Num({ label, value, onChange, max = 10_000_000, money, hint, placeholder }: { label: string; value: unknown; onChange: (v: number) => void; max?: number; money?: boolean; hint?: string; placeholder?: string }) {
  const id = useId(), wrong = typeof value === 'string' ? (money ? amountProblem(value) : countProblem(value)) : ''
  return (
    <div className="pr-f">
      <label htmlFor={id}>{label}</label>
      <div className={'pr-in' + (wrong ? ' bad' : '')}>{money && <span aria-hidden="true">₹</span>}
        <input id={id} inputMode="numeric" autoComplete="off" placeholder={placeholder} aria-invalid={!!wrong} aria-describedby={wrong || hint ? id + 'h' : undefined} value={(value as string | number) || ''} onChange={e => onChange(typedCount(e.target.value, max))} />
      </div>
      {wrong ? <small id={id + 'h'} role="alert" className="bad">{wrong}</small> : hint && <small id={id + 'h'}>{hint}</small>}
    </div>
  )
}

/** "What does a stay cost?" with the prices above, also before they are saved */
function TryPrice({ p, bookings }: { p: PropertyItem; bookings: BookingDates[] }) {
  const uid = useId(), rooms = isHotelStay(p) ? (p.roomTypes ?? []).filter(r => r.name.trim()) : []
  const [f, setF] = useState(() => { const from = localToday(); return { checkIn: from, checkOut: addDays(from, 1), people: '', room: '', rooms: '1' } })
  const set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x }))
  const [asked, setAsked] = useState(''), found = asked === JSON.stringify(f) // the answer belongs to what was searched: changed again, it goes
  const room = rooms.find(r => r.name === f.room)?.name ?? rooms[0]?.name ?? '', count = (v: string) => v.replace(/\D/g, '').slice(0, 3)
  const stay = { ...f, people: Number(f.people), room, rooms: rooms.length ? Number(f.rooms) : 1 }, q = quote(p, stay)
  // the website does not take a group that is too big: the price alone would be misleading
  const each = rooms.find(r => r.name === room)?.guests ?? 0, most = rooms.length ? each * stay.rooms : maxGuestsOf(p.guests) ?? 0
  // nights that nobody can book. A hotel booking takes one room, not the hotel: there only blocked dates count
  const nights = isDate(f.checkIn) && isDate(f.checkOut) && f.checkOut > f.checkIn ? nightsOf(f.checkIn, f.checkOut) : [], hotel = isHotelStay(p)
  const guest = new Map(hotel ? [] : bookings.flatMap(b => nightsOf(b.checkIn, b.checkOut).filter(d => !b.openDates.includes(d)).map(d => [d, b.guestName] as const)))
  const off = new Set([...p.bookedDates, ...(rooms.find(r => r.name === room)?.bookedDates ?? [])]), booked = nights.filter(d => guest.has(d)), blocked = nights.filter(d => off.has(d) && !guest.has(d))
  const list = (l: string[]) => l.slice(0, 6).map(d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })).join(', ') + (l.length > 6 ? ` and ${l.length - 6} more` : ''), names = Array.from(new Set(booked.map(d => guest.get(d)).filter(Boolean)))
  return (
    <div className="pr-try">
      <form noValidate className="pr-grid" onSubmit={e => { e.preventDefault(); setAsked(JSON.stringify(f)) }}>
        <div className="pr-f"><label htmlFor={uid + 'a'}>Check-in</label><input id={uid + 'a'} type="date" value={f.checkIn} onChange={e => set({ checkIn: e.target.value, ...(e.target.value >= f.checkOut && { checkOut: addDays(e.target.value, 1) }) })} /></div>
        <div className="pr-f"><label htmlFor={uid + 'b'}>Check-out</label><input id={uid + 'b'} type="date" min={addDays(f.checkIn, 1) || undefined} value={f.checkOut} onChange={e => set({ checkOut: e.target.value })} /></div>
        {rooms.length > 0 && <>
          <div className="pr-f"><label htmlFor={uid + 'd'}>Room category</label><select id={uid + 'd'} value={room} onChange={e => set({ room: e.target.value })}>{rooms.map(r => <option key={r.name}>{r.name}</option>)}</select></div>
          <div className="pr-f"><label htmlFor={uid + 'e'}>Rooms</label><input id={uid + 'e'} inputMode="numeric" value={f.rooms} onChange={e => set({ rooms: count(e.target.value) })} /></div>
        </>}
        <div className="pr-f"><label htmlFor={uid + 'c'}>Guests</label><input id={uid + 'c'} inputMode="numeric" placeholder="e.g. 12" value={f.people} onChange={e => set({ people: count(e.target.value) })} /></div>
        <button type="submit" className="ab ab-primary">Search</button>
      </form>
      {found && blocked.length + booked.length > 0 && <div role="alert" className="pr-taken"><b>⚠ This stay cannot be booked</b>
        {blocked.length > 0 && <p>Blocked{hotel && room ? ` (${room})` : ''}: {list(blocked)}. Open {blocked.length === 1 ? 'it' : 'them'} in the Calendar to take bookings.</p>}
        {booked.length > 0 && <p>Already booked: {list(booked)}{names.length > 0 && ` (${names.join(', ')})`}.</p>}</div>}
      <div role="status" className="pr-sum">{found && <>
        {q ? <>{q.lines.map(l => <span key={l.text}>{l.text}<b>{rupees(l.amount)}</b></span>)}<span className="tot">Total<b>{rupees(q.total)}</b></span></>
          : quoteProblem(p, stay)}
        {q && most > 0 && stay.people > most && <em>{rooms.length ? `${stay.rooms} ${stay.rooms === 1 ? 'room takes' : 'rooms take'}` : 'This property takes'} up to {most} guests.</em>}
      </>}</div>
    </div>
  )
}

/** the coming dates with a charge per extra guest of their own: "10 dates (10 Jan – 19 Jan)", '' = none */
const ownCharges = (dates: string[]) => {
  const l = dates.filter(d => d >= localToday()).sort(), day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return !l.length ? '' : l.length === 1 ? `1 date (${day(l[0])})` : `${l.length} dates (${day(l[0])} – ${day(l[l.length - 1])})`
}

/** Hotel room: the price is for 2 guests, 1 guest can pay less. More than 2 are extra guests with a charge, or not allowed */
function Occupancy({ r, weekend, up }: { r: RoomType; weekend: string; up: (v: Partial<RoomType>) => void }) {
  const id = useId(), extra = r.guests > ROOM_BASE, n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0), charge = n(r.extraPerson), own = ownCharges(Object.keys(r.extraDates ?? {}))
  const box = (k: 'price' | 'weekendPrice' | 'onePrice' | 'oneWeekend', label: string, placeholder: string) => { const v = r[k] as unknown, wrong = typeof v === 'string' ? amountProblem(v) : ''
    return <div className={'pr-in' + (wrong ? ' bad' : '')}><span aria-hidden="true">₹</span><input inputMode="numeric" autoComplete="off" aria-label={label} aria-invalid={!!wrong} title={wrong || undefined} placeholder={placeholder} value={(v as string | number) || ''} onChange={e => up({ [k]: typedCount(e.target.value, 10_000_000) })} /></div> }
  // an empty box shows what is charged
  const usual = (we: boolean) => (n(r.price) ? roomNight(r, 1, we).toLocaleString('en-IN') : '—')
  const wrong = [r.price, r.weekendPrice, r.onePrice, r.oneWeekend].map(v => (typeof v === 'string' ? amountProblem(v) : '')).find(Boolean)
  const total = (we: boolean) => rupees(roomNight(r, ROOM_BASE, we) + charge)
  return <div className="pr-occ">
    <div className="pr-list">
      <div className="pr-tier head" aria-hidden="true"><b>Guests</b><b>Weekday</b><b>Weekend{weekend && weekend.split(', ').length < 4 && <small> {weekend}</small>}</b></div>
      <div className="pr-tier"><b>1 <small>guest</small></b>{box('onePrice', 'Weekday price for 1 guest', usual(false))}{box('oneWeekend', 'Weekend price for 1 guest', usual(true))}</div>
      <div className="pr-tier two"><b>2 <small>guests</small></b>{box('price', 'Weekday price per night', 'Room price')}{box('weekendPrice', 'Weekend price per night', 'Same')}</div>
    </div>
    {wrong && <p role="alert" className="pr-note bad">{wrong}</p>}
    <div className="pr-ext" role="group" aria-labelledby={id}>
      <div className="pr-exh"><b id={id}>More than 2 guests</b><div className="pr-yn"><button type="button" aria-pressed={!extra} onClick={() => { if (extra) up({ guests: ROOM_BASE, extraPerson: 0, included: 0 }) }}>Not allowed</button><button type="button" aria-pressed={extra} onClick={() => { if (!extra) up({ guests: ROOM_BASE + 1 }) }}>Allowed</button></div></div>
      {extra && <><div className="pr-exb"><Num label="Per extra guest, per night" money placeholder="No charge" value={r.extraPerson} onChange={extraPerson => up({ extraPerson, included: extraPerson ? ROOM_BASE : 0 })} />
        <div className="pr-f"><label>Most guests in a room</label><div className="pr-step"><button type="button" aria-label="One guest less" disabled={r.guests <= ROOM_BASE + 1} onClick={() => up({ guests: r.guests - 1 })}>−</button><output aria-label="Most guests in a room">{r.guests}</output><button type="button" aria-label="One guest more" disabled={r.guests >= 50} onClick={() => up({ guests: r.guests + 1 })}>+</button></div></div></div>
        {n(r.price) > 0 && typeof r.extraPerson !== 'string' && <p>{charge ? `3 guests pay ${total(false)}${total(true) !== total(false) ? `, weekend ${total(true)}` : ''}.` : !own && 'No charge yet: 3 guests pay the same as 2.'}</p>}
        {!charge && own && <p role="status" className="pr-warn"><b>Extra guests pay only on {own}</b>, as set in the Calendar. On all other dates 3 guests pay the same as 2. Fill the charge here to charge every day.</p>}</>}
    </div>
  </div>
}

const LIST_ROWS = 12 /* above it a charge per extra guest is offered */, MAX_ROWS = 40, MAX_GUESTS = 1000 // the server's limits
/** Mode "by number of guests": one row per number of guests */
function Tiers({ x, most, set, must, oneBox, onPending }: { onPending: (rows: number) => void /* typed in “Fill all rows at once”, but not in the list yet: how many rows it would fill, else 0 */; oneBox: boolean /* Airbnb: one price for all guests is enough. Farmhouses, villas and farmstays always show the price by number of guests */; must: boolean /* mark the empty rows */; x: Pricing; most: number | null; set: (v: Partial<Pricing>) => void }) {
  const uid = useId(), [n, setN] = useState(''), [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null), rows = [...(x.tiers ?? [])].sort((a, b) => a.guests - b.guests)
  // the price box of a new row is ready to type in
  const box = useRef<HTMLDivElement>(null), jump = useRef(0)
  useEffect(() => { if (jump.current) { box.current?.querySelector<HTMLInputElement>(`[data-guests="${jump.current}"] input`)?.focus(); jump.current = 0 } })
  const typed = n.trim(), count = /^\d+$/.test(typed) ? Number(typed) : 0, missing = Array.from({ length: Math.min(count, MAX_ROWS) }, (_, i) => i + 1).filter(g => !rows.some(t => t.guests === g))
  const up = (guests: number, v: Partial<(typeof rows)[number]>) => set({ tiers: rows.map(t => (t.guests === guests ? { ...t, ...v } : t)) })
  const bad = (text: string) => setNote({ bad: true, text })
  const low = lowDefault(x)
  /** what a new row may cost: between the smaller and the bigger groups */
  const between = (g: number) => {
    const l = tiersOf({ pricing: x }), min = l.filter(t => t.guests < g).pop(), max = l.find(t => t.guests > g)
    return [min && `at least ${rupees(min.price)} (${min.guests} ${min.guests === 1 ? 'guest' : 'guests'})`, max && `at most ${rupees(max.price)} (${max.guests} guests)`].filter(Boolean).join(' and ')
  }
  const add = (list: number[]) => {
    const left = MAX_ROWS - rows.length
    if (list.length > left) return bad(left > 0 ? `Only ${left} more ${left === 1 ? 'row fits' : 'rows fit'} (at most ${MAX_ROWS}). Remove rows you do not need.` : `At most ${MAX_ROWS} rows. Remove one you do not need first.`)
    set({ tiers: [...rows, ...list.map(guests => ({ guests, price: 0, weekendPrice: 0 }))].sort((a, b) => a.guests - b.guests) })
    const top = list[list.length - 1]
    jump.current = list[0]; setN('')
    setNote({ text: `${list.length === 1 ? `Row for ${top} ${top === 1 ? 'guest' : 'guests'} added` : `${list.length} rows added`}. Enter the price${list.length === 1 && between(top) ? `: ${between(top)}` : ''}.${most && top > most ? ` Note: this property takes up to ${most} guests.` : ''}` })
  }
  const addOne = () => {
    if (!typed) return bad('Type the number of guests first, e.g. 25.')
    if (!/^\d+$/.test(typed)) return bad('Type one whole number, e.g. 25 (not 20-25).')
    if (!count) return bad('The number of guests must be 1 or more.')
    if (count > MAX_GUESTS) return bad(`At most ${MAX_GUESTS} guests.`)
    if (rows.some(t => t.guests === count)) { jump.current = count; setN(''); return setNote({ text: `There is already a row for ${count} ${count === 1 ? 'guest' : 'guests'}. You can change its price.` }) }
    add([count])
  }
  const money = (guests: number, k: 'price' | 'weekendPrice', what: string, placeholder?: string) => { const v = rows.find(t => t.guests === guests)![k] as unknown, wrong = typeof v === 'string' || (must && k === 'price' && !v) || low[k === 'price' ? 'weekday' : 'weekend'].some(r => r.guests === guests)
    return <div className={'pr-in' + (wrong ? ' bad' : '')}><span aria-hidden="true">₹</span><input inputMode="numeric" autoComplete="off" aria-label={`${what} price for ${guests} ${guests === 1 ? 'guest' : 'guests'}`} aria-invalid={wrong} placeholder={placeholder} value={(v as string | number) || ''} onChange={e => up(guests, { [k]: typedCount(e.target.value, 10_000_000) })} /></div> }
  // prices of single dates go with their row
  const without = (gone: number[]) => ({ tiers: rows.filter(t => !gone.includes(t.guests)), ...(x.dates && { dates: Object.fromEntries(Object.entries(x.dates).map(([d, v]) => [d, Object.fromEntries(Object.entries(v).filter(([k]) => !gone.includes(Number(k))))] as const).filter(([, v]) => Object.keys(v).length)) }) })
  const drop = (gone: number[]) => { setNote(null); set(without(gone)) }
  const empty = emptyRows(x)
  // the same price for every group: one pair of boxes instead of a long list. Decided once, so nothing jumps while typing
  const uniform = tierGroups(x, true).length === 1, [list, setList] = useState(!oneBox || !uniform), one = rows[0]
  const all = (k: 'price' | 'weekendPrice', label: string, placeholder: string) => { const v = one[k] as unknown, wrong = typeof v === 'string' ? amountProblem(v) : must && k === 'price' && !v ? 'Enter the price.' : ''
    return <div className="pr-f"><label htmlFor={uid + k}>{label}</label><div className={'pr-in big' + (wrong ? ' bad' : '')}><span aria-hidden="true">₹</span><input id={uid + k} inputMode="numeric" autoComplete="off" aria-invalid={!!wrong} placeholder={placeholder} value={(v as string | number) || ''} onChange={e => { const n = typedCount(e.target.value, 10_000_000); set({ tiers: rows.map(t => ({ ...t, [k]: n })) }) }} /></div>{wrong && <small role="alert" className="bad">{wrong}</small>}</div> }
  // one price for all rows, or a first price that goes up by the same amount for every guest more
  const [fill, setFill] = useState({ price: 0, weekend: 0, more: 0 }), [filled, setFilled] = useState<{ bad?: boolean; text: string } | null>(null)
  const type = (v: Partial<typeof fill>) => { setFill(o => ({ ...o, ...v })); setFilled(null) }
  const fillRows = () => {
    if ([fill.price, fill.weekend, fill.more].some(v => typeof v === 'string')) return setFilled({ bad: true, text: 'Correct the amount marked in red first.' })
    if (!fill.price) return setFilled({ bad: true, text: 'Enter the weekday price first.' })
    if (!rows.length) return setFilled({ bad: true, text: 'Add a row first.' })
    const up = (price: number, g: number) => Math.min(10_000_000, price + fill.more * (g - rows[0].guests))
    set({ tiers: rows.map(t => ({ ...t, price: up(fill.price, t.guests), weekendPrice: fill.weekend ? up(fill.weekend, t.guests) : 0 })) })
    setFill({ price: 0, weekend: 0, more: 0 }); setFilled({ text: `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} filled. Check the prices, then click “Update price”.` })
  }
  const pending = fill.price || fill.weekend || fill.more ? rows.length : 0
  useEffect(() => { onPending(pending); return () => onPending(0) }, [pending]) // eslint-disable-line react-hooks/exhaustive-deps
  // guests above the last row: next to the other amounts where the property takes that many
  // farmhouse, villa, farmstay: the rows reach the most guests, so nobody is extra. A charge per extra guest can take the place of the rows above 12
  const end = rows[rows.length - 1], cut = !oneBox && !x.extraPerson && most !== null && most > LIST_ROWS && !!end && end.guests >= most ? rows.filter(t => t.guests <= LIST_ROWS).pop() : undefined, over = cut ? rows.filter(t => t.guests > cut.guests).map(t => t.guests) : []
  const top = (cut ?? end)?.guests ?? 0, above = !most ? `${top + 1} or more guests` : most > top + 1 ? `${top + 1}–${most} guests` : `${top + 1} guests`, extraHere = rows.length > 1 && (!most || most > top), charge = typeof x.extraPerson === 'number' ? x.extraPerson : 0
  const ownExtra = ownCharges(Object.entries(x.dates ?? {}).filter(([, v]) => v[EXTRA]).map(([d]) => d))
  /** one price for everybody: how many guests it is for. Prices of single dates stay */
  const include = (n: number) => set({ tiers: Array.from({ length: n }, (_, i) => ({ ...one, guests: i + 1 })), ...(x.dates && { dates: Object.fromEntries(Object.entries(x.dates).map(([d, v]) => [d, { ...(v[one.guests] && Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, v[one.guests]]))), ...(v[EXTRA] && { [EXTRA]: v[EXTRA] }) }])) }) })
  // many rows: two lists next to each other
  const simple = !list && uniform && rows.length > 0, half = rows.length > 6 ? Math.ceil(rows.length / 2) : rows.length, lists = [rows.slice(0, half), rows.slice(half)].filter(l => l.length), weekend = weekendNames({ pricing: x }), last = tiersOf({ pricing: x }).pop()?.guests
  return <div className="pr-tiers" ref={box}>
    {simple && <div className="pr-one" data-guests={one.guests}>{all('price', 'Price per night', 'e.g. 18000')}{all('weekendPrice', `Weekend price${weekend && weekend.split(', ').length < 4 ? ` (${weekend})` : ''}`, 'Same')}
      <div className="pr-f"><label id={uid + 'g'}>Guests in this price</label><div className="pr-step" role="group" aria-labelledby={uid + 'g'}><button type="button" aria-label="One guest less in the price" disabled={top <= 1} onClick={() => include(top - 1)}>−</button><output aria-label="Guests in this price">{top}</output><button type="button" aria-label="One guest more in the price" disabled={top >= Math.min(most ?? MAX_ROWS, MAX_ROWS)} onClick={() => include(top + 1)}>+</button></div></div>
      <Num label={`Per extra guest (above ${top})`} money placeholder="Not set" value={x.extraPerson} onChange={extraPerson => set({ extraPerson })} /></div>}
    {simple && <p className="pr-hint">{most !== null && top >= most ? `All ${most} guests are in the price, so nobody pays extra. For a charge per extra guest, lower “Guests in this price”.` : charge ? `${above}: the price + ${rupees(charge)} for every guest above ${top}.` : <b>{above}: {ownExtra ? `a price only on ${ownExtra}, as set in the Calendar. No price on all other dates` : 'no price yet'}. Fill “Per extra guest”.</b>}</p>}
    {oneBox && rows.length > 1 && uniform && <button type="button" className="pr-link" onClick={() => setList(simple)}>{simple ? 'Different price by number of guests' : 'One price for all guests'}</button>}
    {!simple && <h3 className="pr-byg">Price by number of guests <small>whole property, per night</small></h3>}
    {!simple && rows.length > 1 && <div className="pr-fill" role="group" aria-labelledby={uid + 'q'}><h4 id={uid + 'q'}>Fill all rows at once</h4>
      <div className="pr-grid"><Num label="Weekday, all rows" money placeholder="e.g. 18000" value={fill.price} onChange={price => type({ price })} />
        <Num label="Weekend, all rows" money placeholder="Same" value={fill.weekend} onChange={weekend => type({ weekend })} />
        <Num label="More for each next guest" money placeholder="0" value={fill.more} onChange={more => type({ more })} />
        {extraHere && <Num label={`Per extra guest (above ${top})`} money placeholder="Not set" value={x.extraPerson} onChange={extraPerson => set({ extraPerson, ...(cut && extraPerson && without(over)) })} />}
        <button type="button" className={'ab' + (pending ? ' ab-primary' : '')} onClick={fillRows}>Fill {rows.length} rows</button></div>
      <p className="pr-hint">{fill.more > 0 && fill.price > 0 ? `${rows[0].guests} ${rows[0].guests === 1 ? 'guest' : 'guests'} ${rupees(fill.price)}, ${rows[1].guests} guests ${rupees(fill.price + fill.more * (rows[1].guests - rows[0].guests))}, and so on.` : 'Fills the whole list below. Then change single rows if you like.'}</p>
      {!extraHere && most !== null && top >= most && <p className="pr-hint">All {most} guests have a price. For more guests, raise “Most guests allowed” above.</p>}
      {extraHere && <p className="pr-hint">{cut ? `${above}: now the prices in the list below. Fill “Per extra guest” to charge for every guest above ${top} instead: the rows above ${top} are then removed.` : charge ? `${above}: the price of ${top} guests + ${rupees(charge)} for every guest above ${top}.` : <b>{above}: {ownExtra ? `a price only on ${ownExtra}, as set in the Calendar. No price on all other dates` : 'no price yet'}. Fill “Per extra guest”.</b>}</p>}
      {pending > 0 && !filled && <p className="pr-note">Not in the list yet: click “Fill {pending} rows”.</p>}
      {filled && <p role={filled.bad ? 'alert' : 'status'} className={'pr-note' + (filled.bad ? ' bad' : '')}>{filled.text}</p>}</div>}
    {!simple && rows.length > 0 && <div className={'pr-lists' + (lists.length > 1 ? ' two' : '')}>{lists.map((l, i) => <div key={i} className="pr-list">
      <div className="pr-tier head" aria-hidden="true"><b>Guests</b><b>Weekday</b><b>Weekend{weekend && weekend.split(', ').length < 4 && <small> {weekend}</small>}</b><i /></div>
      {l.map(t => <div key={t.guests} className="pr-tier" data-guests={t.guests} role="group" aria-label={`Price for ${t.guests}`}><b>{t.guests} <small>{t.guests === 1 ? 'guest' : 'guests'}</small></b>{money(t.guests, 'price', 'Weekday', '—')}{money(t.guests, 'weekendPrice', 'Weekend', 'Same')}<button type="button" className="pr-x" title="Remove this row" aria-label={`Remove the row for ${t.guests} guests`} onClick={() => drop([t.guests])}>✕</button></div>)}
    </div>)}</div>}
    {low.weekday.length + low.weekend.length > 0 && <p role="status" className="pr-warn">{low.weekday.length ? lowText(low.weekday) : `Weekend nights: ${lowText(low.weekend)}`}. More guests: the same price or more.</p>}
    {!simple && most !== null && top > most && <p className="pr-hint">Rows above {most} guests are not used: more guests are not allowed.</p>}
    {!simple && empty.length > 0 && empty.length < rows.length && <button type="button" className="ab" onClick={() => drop(empty)}>Remove empty rows ({empty.length})</button>}
    {!simple && <details className="pr-more" open={x.extraPerson && !extraHere ? true : undefined}><summary>More options</summary>
    <div className="pr-boxes"><div className="pr-box" role="group" aria-labelledby={uid + 'r'}><h4 id={uid + 'r'}>Add a row</h4>
    <div className="pr-tadd"><div className="pr-f"><label htmlFor={uid}>Add number of guests</label><input id={uid} inputMode="numeric" autoComplete="off" maxLength={12} placeholder="e.g. 25" value={n} aria-invalid={!!note?.bad} aria-describedby={note ? uid + 'n' : undefined} onChange={e => { setN(e.target.value); setNote(null) }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addOne() } }} /></div>
      <button type="button" className="ab" onClick={addOne}>+ Add row</button>
      {count > 1 && count <= MAX_ROWS && missing.length > 1 && <button type="button" className="ab" onClick={() => add(missing)}>+ Add all missing rows up to {count}</button>}</div>
    {note && <p id={uid + 'n'} role={note.bad ? 'alert' : 'status'} className={'pr-note' + (note.bad ? ' bad' : '')}>{note.text}</p>}</div>
    {!extraHere && <div className="pr-box" role="group" aria-labelledby={uid + 'e'}><h4 id={uid + 'e'}>Extra guest charge</h4><p className="pr-hint">{last ? `Added to the price of ${last} guests, for every guest above ${last}.` : 'For more guests than the last row with a price.'} Empty: bigger groups see no price.</p>
      <div className="pr-extra"><Num label="Per extra guest, per night" money placeholder="Not set" value={x.extraPerson} onChange={extraPerson => set({ extraPerson })} /></div></div>}
    </div></details>}
  </div>
}

/** the most guests a farmhouse or Airbnb takes: the same number as “Guests” in the property. Left empty, the old number comes back */
function MostGuests({ guests, onChange }: { guests?: string; onChange: (guests: string) => void }) {
  const id = useId(), [draft, setDraft] = useState<string | null>(null), before = useRef(guests)
  return <div className="pr-cap"><label htmlFor={id}>Most guests allowed</label>
    <div className="pr-in"><input id={id} inputMode="numeric" autoComplete="off" aria-describedby={id + 'h'} placeholder="e.g. 25" value={draft ?? maxGuestsOf(guests) ?? ''} onFocus={() => { before.current = guests }}
      onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 4), n = Number(v); if (n >= 1 && n <= MAX_GUESTS) { setDraft(null); onChange(withMaxGuests(before.current, n)) } else setDraft(v) }}
      onBlur={() => { if (draft !== null) { setDraft(null); onChange(before.current ?? '') } }} /></div>
    <small id={id + 'h'}>The website takes no enquiries for more people.</small></div>
}

function PriceCard({ onLose, p, content, onChange, onRooms, bookings, change, single, saverOf }: { onLose: (on: boolean) => void /* something is typed here that would be lost with the card */; saverOf: (part: PricePart) => Saver; bookings: BookingDates[]; change: (fn: (p: PropertyItem) => PropertyItem) => void; single: boolean /* the only card on the page: its calendar is open */; p: PropertyItem; content: SiteContent; onChange: (v: Pricing) => void; onRooms: (v: RoomType[]) => void }) {
  const x = editPricing(p), hotel = isHotelStay(p), rooms = p.roomTypes ?? [], set = (v: Partial<Pricing>) => onChange({ ...x, ...v })
  const uid = useId(), [shown, setShown] = useState<boolean | null>(null), open = shown ?? single, [part, setPart] = useState<'price' | 'calendar' | 'try'>('price'), [roomAt, setRoomAt] = useState(0), [must, setMust] = useState(false), [pending, setPending] = useState(0), [typing, setTyping] = useState(false) /* a price typed in the calendar, not saved */, empty = hotel ? [] : emptyRows(x), defBox = useRef<HTMLDivElement>(null)
  const upRoom = (i: number, v: Partial<RoomType>) => onRooms(rooms.map((r, k) => (k === i ? { ...r, ...v } : r)))
  const roomIn = Math.min(roomAt, rooms.length - 1), problem = pricingProblem(p), ready = hasPricing(p), noPrice = hotel && ready ? rooms.flatMap((r, i) => (r.price ? [] : [r.name.trim() || `Room category ${i + 1}`])) : [], most = maxGuestsOf(p.guests), name = p.title.trim() || p.cardTitle || 'Property', photo = p.coverImage || p.images[0]
  const lose = typing || pending > 0
  useLeaveGuard(lose) // another section, log out, closing the page
  // it stays open when the search shows more properties
  useEffect(() => { onLose(lose); if (lose) setShown(true); return () => onLose(false) }, [lose]) // eslint-disable-line react-hooks/exhaustive-deps
  /** another tab or room: a typed price would be lost */
  const go = async (move: () => void) => { if (!lose || await ask({ title: 'This price is not saved', text: typing ? 'You typed a price in the calendar, but did not click “Save price”. If you go on, it is lost.' : 'You typed amounts in “Fill all rows at once”, but did not put them into the list. If you go on, they are lost.', yes: 'Go on without saving', no: 'Stay here' })) move() }
  const defStop = pending ? `the amounts in “Fill all rows at once” are not in the list yet. Click “Fill ${pending} rows” first, or empty those boxes` : !hotel && empty.length > 0 && empty.length === x.tiers?.length ? 'enter the price first' : partProblem(hotel ? p : { ...p, pricing: x }, 'default'), today = localToday()
  // in the closed card: what is set at the moment
  const nums = (hotel ? rooms.map(r => r.price) : tiersOf({ pricing: x }).map(t => t.price)).filter(n => typeof n === 'number' && n > 0), lowest = Math.min(...nums), highest = Math.max(...nums)
  const defAbout = !nums.length ? '' : lowest === highest ? rupees(lowest) : `${rupees(lowest)} – ${rupees(highest)}`
  // a new default price can leave dates of the calendar where a small group pays more than a big one
  const [at, setAt] = useState(''), waiting = saverOf('default').dirty || saverOf('calendar').dirty /* not while typing: the page would jump */, dirty = waiting, odd = hotel || waiting ? [] : Object.keys(x.dates ?? {}).filter(d => d >= today && lowOn(x, d).length).sort(), day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const usualAgain = () => { flushSync(() => change(q => { const pr = editPricing(q); return { ...q, pricing: { ...pr, dates: Object.fromEntries(Object.entries(pr.dates ?? {}).filter(([d]) => !odd.includes(d))) } } })); void saverOf('calendar').run() }
  return (
    <section className={'pr-card' + (open ? ' open' : '')} aria-label={name}>
      <header>
        {photo ? <img src={img(photo, 256)} alt="" loading="lazy" /> : <i aria-hidden="true" />}
        <div>
          <h2>{single ? name : <button type="button" aria-expanded={open} aria-controls={uid} onClick={() => void go(() => setShown(!open))}>{name}</button>}</h2>
          <p>{[p.code, kindLabel(p, content.stayTypes), p.location, p.hidden && 'Hidden from website'].filter(Boolean).join(' · ')}</p>
        </div>
        {dirty && <span className="pr-st">Not saved yet</span>}
        {(noPrice.length > 0 || !ready) && <span className="pr-st" title={noPrice.length ? `No price yet: ${noPrice.join(', ')}` : undefined}>{noPrice.length ? 'Some prices missing' : 'No price yet'}</span>}
        {defAbout && <strong>{defAbout}<small>per night</small></strong>}
        {!single && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>}
      </header>
      {open && <div id={uid} className="pr-body">
      {odd.length > 0 && <div className="pr-warn pr-odd" role="status"><p>{odd.length === 1 ? `Check the price on ${day(odd[0])}` : `Check the prices on ${odd.length} dates (${odd.slice(0, 4).map(day).join(', ')}${odd.length > 4 ? ' …' : ''})`}: {lowText(lowOn(x, odd[0]).slice(0, 1))}{lowOn(x, odd[0]).length > 1 && ` and ${lowOn(x, odd[0]).length - 1} more`}.</p>
        <button type="button" className="ab" onClick={() => { setAt(odd[0]); setPart('calendar') }}>Show in the calendar</button><button type="button" className="ab" onClick={usualAgain}>Usual price on {odd.length === 1 ? 'this date' : 'these dates'}</button></div>}
        {hotel && !rooms.length ? <p className="pr-none">This hotel has no room categories yet. Add them in the property first, then their prices show here.</p> : <>
          <div className="pr-tabs" role="group" aria-label="Part">{([['price', 'Default price', 'default'], ['calendar', 'Calendar', 'calendar'], ['try', 'Check a stay', '']] as const).map(([key, label, saves]) => <button key={key} type="button" aria-pressed={part === key} onClick={() => { if (key !== part) void go(() => { setAt(''); setPart(key) }) }}>{label}{saves && saverOf(saves).dirty && <i title="Not saved yet" />}</button>)}</div>
          {part === 'price' && <div className="pr-def" ref={defBox}>
            {hotel ? <>
            <div className="pr-rooms">{rooms.map((r, i) => (
              <div key={i} role="group" aria-label={`${r.name || `Room category ${i + 1}`} prices`} className="pr-room">
                <h3>{r.name || `Room category ${i + 1}`}</h3>
                <Occupancy r={r} weekend={weekendNames(p)} up={v => upRoom(i, v)} />
              </div>
            ))}</div></> : <>{ready && p.pricing?.mode === 'person' && <p className="pr-old">This property had a price per person: <b>{rupees(p.pricing.price)}</b>. It is already filled in below.</p>}<MostGuests guests={p.guests} onChange={guests => change(q => ({ ...q, guests }))} /><Tiers x={x} most={most} set={set} must={must && saverOf('default').dirty} oneBox={isAirbnbStay(p)} onPending={setPending} /></>}
            <div className="pr-days" role="group" aria-label="Weekend nights"><span>Weekend nights</span>
        {WEEK.map(d => { const on = x.weekendDays.includes(d.n); return <button key={d.n} type="button" aria-pressed={on} onClick={() => set({ weekendDays: on ? x.weekendDays.filter(n => n !== d.n) : [...x.weekendDays, d.n].sort() })}>{d.name}</button> })}
        {!weekendNames(p) && <small>None chosen: the weekday price counts every night.</small>}
      </div>
            {noPrice.length > 0 && <p className="pr-hint pr-web">No price yet: <b>{noPrice.join(', ')}</b>. Guests see “Price on request”.</p>}
            {problem && <p role="alert" className="pr-bad">{problem[0].toUpperCase() + problem.slice(1)}.</p>}
            <p className="pr-hint pr-web">Shown on the website: <b>{p.cardPrice || p.price || (hotel ? 'Price on request' : 'no price')}</b></p>
            <UpdateRow saver={{ ...saverOf('default'), ...(pending && { dirty: true }) }} label="Update price" stop={defStop} onStop={() => { if (pending) return; setMust(true); (defBox.current?.querySelector<HTMLInputElement>('[aria-invalid=true]') ?? defBox.current?.querySelector<HTMLInputElement>(`[data-guests="${empty[0]}"] input`))?.focus() }} />
          </div>}
          {part === 'calendar' && <>
            {hotel && rooms.length > 1 && <div className="pr-pick" role="group" aria-label="Room category">{rooms.map((r, i) => <button key={i} type="button" aria-pressed={roomIn === i} onClick={() => { if (i !== roomIn) void go(() => setRoomAt(i)) }}>{r.name || `Room category ${i + 1}`}</button>)}</div>}
            <RateCalendar key={`${at}|${hotel ? roomIn : ''}`} start={at} saver={saverOf('calendar')} p={p} room={hotel ? roomIn : -1} bookings={bookings} change={change} onTyping={setTyping} />
          </>}
          {part === 'try' && <TryPrice p={p} bookings={bookings} />}
        </>}
      </div>}
    </section>
  )
}

/** what the colours mean and the few rules, once at the end of the page */
const Help = () => <section className="pr-help" aria-label="How it works"><h2>How it works</h2>
  <ul className="rk-k"><li><i />Usual price</li><li><i className="own" />Own price of that date</li><li><i className="wk" />Weekend</li><li><i className="off" /><b>Blocked:</b> you closed this date. Choose it and click “Open date”.</li><li><i className="bk" /><b>Booked:</b> a guest has booked this date. It can only be changed in the booking.</li></ul>
  <ul><li>Calendar: choose one or more dates, then type a price or block them. “More for each next guest” adds that amount for every guest. It is saved at once.</li><li>Per extra guest: added to the price of the last row for every guest above it.</li><li>Weekend price empty = same as the weekday. More guests pay the same or more.</li><li>Hotel rooms: the price is for 2 guests. 1 guest can pay less. From the 3rd guest the extra charge is added, if the room allows more than 2.</li></ul>
</section>

export default function PricingPanel({ first = '', onFirst, bookings, content, onChange, onRooms, saved, saving, onSave }: { first?: string /* open with only this property */; onFirst?: () => void; saved: PropertyItem[] /* as on the server */; saving: boolean; onSave: (id: string, part: PricePart) => Promise<boolean>; bookings: BookingDates[]; content: SiteContent; onChange: (id: string, fn: (p: PropertyItem) => PropertyItem) => void; onRooms: (id: string, v: RoomType[]) => void }) {
  const [find, setFind] = useState(''), [picked, setKind] = useState(() => { const p = content.properties.find(x => x.id === first); return p ? stayKind(p, content.stayTypes ?? null) : 'all' }), [one, setOne] = useState(first), [missing, setMissing] = useState<Set<string> | null>(null)
  useEffect(() => { if (first) onFirst?.() }, [first, onFirst]) // the next visit starts with all properties
  const st = stayTypesOf(content.stayTypes), all = content.properties, open = all.filter(p => !hasPricing(p)), wordsOf = (v: string) => v.toLowerCase().split(/\s+/).filter(Boolean), words = wordsOf(find)
  const kindOf = (p: PropertyItem) => stayKind(p, content.stayTypes ?? null), kinds = st.list.map(k => ({ ...k, n: all.filter(p => kindOf(p) === k.key).length })).filter(k => k.n)
  const kind = kinds.some(k => k.key === picked) ? picked : 'all' // the last property of a type can be moved or deleted
  const tab = (key: string, icon: string, label: string, soft: string) => <button key={key} type="button" aria-pressed={kind === key} onClick={async () => { if (await mayLeave()) { setKind(key); setOne('') } }}><span aria-hidden="true" style={{ background: kind === key ? 'rgba(255,255,255,.18)' : soft }}>{icon}</span>{label}</button>
  // second row: the properties of the chosen type, to see only one
  const group = kinds.find(k => k.key === kind), members = group ? all.filter(p => kindOf(p) === kind) : [], only = members.some(p => p.id === one) ? one : ''
  // "without a price" keeps the list it started with, so a card does not disappear while its price is being typed
  const listOf = (words: string[], missing: Set<string> | null) => all.filter(p => (kind === 'all' || kindOf(p) === kind) && (!only || p.id === only) && (!missing || missing.has(p.id)) && words.every(w => `${p.code} ${p.title} ${p.cardTitle} ${p.location}`.toLowerCase().includes(w)))
  const list = listOf(words, missing), typedIn = useRef(new Set<string>())
  /** a search or filter that hides a property with a typed price asks first */
  const narrow = async (find: string, missing: Set<string> | null, move: () => void) => {
    const next = new Set(listOf(wordsOf(find), missing).map(p => p.id))
    if (Array.from(typedIn.current).every(id => next.has(id)) || await mayLeave()) move()
  }
  const saverOf = (p: PropertyItem, part: PricePart): Saver => {
    const old = saved.find(q => q.id === p.id), changed = (k: PricePart) => !old || partChanged(old, p, k), other = part === 'default' ? 'calendar' : 'default'
    return { dirty: changed(part), saving, hidden: !!p.hidden, stop: part === 'calendar' ? partProblem(p, 'calendar', old) : '', run: () => onSave(p.id, part), rest: !old || !changed(other) ? '' : part === 'default' ? 'The calendar has changes too: click “Update calendar” to save them.' : 'The default price has changes too: click “Update price” to save them.' }
  }
  return (
    <div className="pr">
      <style>{CSS}</style>
      <div className="pg-head"><h1>Pricing</h1><p>Choose a property to set its price or change single dates.</p></div>
      {/* same tabs as in the Overview and Bookings */}
      <div role="group" aria-label="Property type" className="pr-types">{tab('all', '▦', 'All properties', '#f3efe7')}{kinds.map(k => tab(k.key, k.icon || '•', `${k.label} (${k.n})`, k.soft))}</div>
      {only && <button type="button" className="pr-link pr-back" onClick={async () => { if (await mayLeave()) setOne('') }}>← All {group!.label.toLowerCase()}</button>}
      {!only && <div className="pr-bar">
        <input type="search" aria-label="Search property" placeholder="Search by name, code or place" value={find} onChange={e => { const v = e.target.value; void narrow(v, missing, () => setFind(v)) }} />
        {(open.length > 0 || missing) && <label className="tg-pill"><input type="checkbox" checked={!!missing} onChange={e => { const next = e.target.checked ? new Set(open.map(p => p.id)) : null; void narrow(find, next, () => setMissing(next)) }} />Without a price ({open.length})</label>}
      </div>}
      {list.map(p => <PriceCard key={p.id} onLose={on => { if (on) typedIn.current.add(p.id); else typedIn.current.delete(p.id) }} saverOf={part => saverOf(p, part)} p={p} content={content} onChange={v => onChange(p.id, q => withPricing(q, v))} onRooms={v => onRooms(p.id, v)} bookings={bookings.filter(b => b.propertyId === p.id)} change={fn => onChange(p.id, fn)} single={list.length === 1} />)}
      {!list.length && <p className="pr-none">{all.length ? 'No property matches.' : 'Add a property first.'}</p>}
      {list.length > 0 && <Help />}
    </div>
  )
}

const CSS = `
.pr-types{display:flex;gap:8px;overflow-x:auto;margin-bottom:12px;padding:3px 3px 6px;scrollbar-width:thin}
.pr-types button{display:flex;align-items:center;gap:8px;flex:none;min-height:44px;padding:5px 14px 5px 7px;border:1px solid #e4dccf;border-radius:12px;background:#fff;font:inherit;font-size:14px;font-weight:600;color:#3b3328;cursor:pointer}
.pr-types button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.pr-types span{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:9px}
.pr-bar{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px}
.pr-bar input[type=search]{flex:1 1 240px;min-width:0}
.pr-bar input[type=search],.pr-f select,.pr-f>input{min-height:46px;box-sizing:border-box;padding:0 14px;border:1px solid #ddd3c2;border-radius:10px;background:#fff;font:inherit;font-size:14px;color:#2b2b2b}
.pr-f select,.pr-f>input{width:100%}
.pr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px}
.pr-f label{display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:#3f3526}
.pr-f small{display:block;margin-top:5px;font-size:12.5px;color:#6b5e4b}
.pr small.bad{color:#a3352a;font-weight:600}
.pr-in{display:flex;align-items:center;min-height:46px;box-sizing:border-box;border:1px solid #ddd3c2;border-radius:10px;background:#fff;overflow:hidden}
.pr-in span{padding-left:14px;color:#6b5e4b}
.pr-in input{flex:1;width:100%;min-width:0;height:44px;padding:0 14px 0 8px;border:0!important;background:none;font:inherit;font-size:15px;font-weight:600;color:#2b2b2b;outline:none;box-shadow:none!important}
/* the box around it shows the focus (repeated :focus: stronger than the admin's own rule) */
.pr .pr-card .pr-in input:focus:focus:focus,.pr .pr-card .rk-rows i input:focus:focus:focus:not(#_){outline:none!important;box-shadow:none!important}
.pr-in input:first-child{padding-left:14px}
.pr-in input::placeholder{font-weight:400;color:#75694f}
.pr-in:focus-within{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(201,162,74,.28)}
.pr-in.bad{border-color:#a3352a}
.pr-try .pr-grid{align-items:end}.pr-try .pr-grid .ab{min-height:46px}
.pr-cap{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-bottom:18px}.pr-cap label{font-size:15px;font-weight:700;color:#1f3d2b}.pr-cap .pr-in{width:96px}.pr-cap .pr-in input{text-align:center;padding:0 8px!important}.pr-cap small{font-size:13px;color:#6b5e4b}
.pr-taken{max-width:460px;box-sizing:border-box;margin-top:14px;padding:11px 14px;border:1px solid #e6c25a;border-radius:10px;background:#fff6d9;font-size:14px;line-height:1.5;color:#6b4408}.pr-taken p{margin:3px 0 0}
.pr-sum em{font-style:normal;font-weight:600;color:#8a5a00}
.pr-more{max-width:560px}
.pr-lists{display:grid;gap:14px;max-width:560px}.pr-lists.two{grid-template-columns:repeat(2,minmax(0,1fr));max-width:none}
.pr-list{align-self:start;border:1px solid #e3e8e4;border-radius:12px;overflow:hidden}
.pr-tier{display:grid;grid-template-columns:84px minmax(0,1fr) minmax(0,1fr) 34px;align-items:center;gap:8px;padding:3px 6px 3px 14px;border-top:1px solid #f1ebe1;background:#fff}
.pr-tier:nth-child(odd){background:#fafcfa}.pr-tier:focus-within{background:#eef5f0}
.pr-tier.head{padding-top:9px;padding-bottom:9px;border-top:0;background:#eef4f0}
.pr-tier>b{font-size:15px;color:#1f3d2b}.pr-tier.head>b{font-size:13px;color:#3f3526}.pr-tier small{font-weight:400;font-size:13px;color:#6b5e4b}
/* the admin's gap between groups of buttons is not for these rows */
.ed-sq .pr-list [role=group]+[role=group]{margin-top:0}
.pr-tier .pr-in{min-height:40px}.pr-tier .pr-in input{min-height:38px;height:38px}
.pr-x{width:34px;height:34px;padding:0;border:0;border-radius:8px;background:none;color:#7a6d59;font:inherit;font-size:13px;cursor:pointer}.pr-x:hover{background:#fde8e6;color:#a3352a}
.pr-box h4{margin:0 0 3px;font-size:15px;color:#1f3d2b}
.pr-tadd{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px}.pr-tadd .pr-f{flex:0 1 200px}.pr-extra{max-width:240px}.pr-tadd .ab{min-height:46px}
.pr-note{margin:10px 0 0;font-size:14px;font-weight:600;color:#1f5f35}.pr-note.bad{color:#a3352a}.pr-tadd input[aria-invalid=true]{border-color:#a3352a}
.pr-hint{margin:0 0 12px;font-size:13px;color:#6b5e4b}
.pr-days{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:18px}
.pr-days span{margin-right:6px;font-size:13px;font-weight:600;color:#3f3526}
.pr-days button{min-width:50px;min-height:40px;padding:0 10px;border:1px solid #ddd3c2;border-radius:9px;background:#fff;color:#3b3328;font:inherit;font-size:13.5px;cursor:pointer}
.pr-days button[aria-pressed=true]{background:#1f3d2b;border-color:#1f3d2b;color:#fff;font-weight:600}
.pr-days small{font-size:13px;color:#6b5e4b}
.pr-bad{margin:14px 0 0;color:#a3352a;font-size:14px;font-weight:600}
.pr-warn{margin:0 0 12px;padding:9px 12px;border-radius:9px;background:#fdeeee;font-size:13.5px;font-weight:600;color:#a3352a}
.pr-odd{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px}.pr-odd p{flex:1 1 320px;margin:0}
.pr-sum{display:grid;gap:6px;max-width:460px;margin-top:14px;font-size:14px;color:#3f3526}
.pr-sum span{display:flex;justify-content:space-between;gap:16px}
.pr-sum .tot{padding-top:8px;border-top:1px solid #ddd3c2;font-size:16px;font-weight:700;color:#1f3d2b}
.pr-none{padding:20px 0;font-size:14px;color:#6b5e4b}
.pr button:focus-visible,.pr summary:focus-visible,.pr select:focus-visible,.pr-bar input:focus-visible,.pr-f>input:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.pr-card{position:relative;margin-bottom:12px;border:1px solid #ece4d6;border-radius:16px;background:#fff}
.pr-card.open{box-shadow:0 6px 24px rgba(60,45,20,.08)}
.pr-card>header{position:relative;display:flex;align-items:center;gap:14px;padding:14px 18px}
.pr-card>header img,.pr-card>header>i{flex:none;width:64px;height:50px;object-fit:cover;border-radius:10px;background:#eee6d8}
.pr-card>header>div{flex:1;min-width:0}.pr-card>header p{margin:3px 0 0;font-size:13px;color:#6b5e4b}
.pr h2{margin:0;font-size:16.5px;line-height:1.35;color:#1f3d2b}
/* the whole line opens the card */
.pr-card h2 button{padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.pr-card h2 button::after{content:'';position:absolute;inset:0;border-radius:16px}.pr-card h2 button:hover::after{background:rgba(31,61,43,.035)}.pr .pr-card h2 button:focus-visible{outline:none}.pr-card h2 button:focus-visible::after{outline:2px solid #1f3d2b}
.pr-card>header strong{flex:none;font-size:17px;color:#1f3d2b;text-align:right}.pr-card>header strong small{display:block;font-size:12.5px;font-weight:400;color:#6b5e4b}
.pr-card>header svg{flex:none;color:#6b5e4b;transition:transform .15s}.pr-card.open>header svg{transform:rotate(180deg)}
.pr-st{flex:none;padding:4px 11px;border-radius:999px;background:#fbe7c6;color:#6b4408;font-size:13px;font-weight:600}
.pr-body{padding:4px 18px 20px}
.pr-tabs{display:flex;gap:4px;width:fit-content;max-width:100%;margin-bottom:20px;padding:4px;border-radius:12px;background:#f1ede5}
.pr-tabs button{position:relative;min-height:40px;padding:0 20px;border:0;border-radius:9px;background:none;color:#5c503e;font:inherit;font-size:14.5px;font-weight:600;cursor:pointer}.pr-tabs button[aria-pressed=true]{background:#fff;color:#1f3d2b;box-shadow:0 1px 4px rgba(60,45,20,.16)}
.pr-tabs i{position:absolute;top:7px;right:8px;width:7px;height:7px;border-radius:50%;background:#c9822a}
.pr-pick{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}.pr-pick button{min-height:40px;padding:0 16px;border:1px solid #ddd3c2;border-radius:999px;background:#fff;color:#3b3328;font:inherit;font-size:14px;font-weight:600;cursor:pointer}.pr-pick button[aria-pressed=true]{border-color:#1f3d2b;background:#1f3d2b;color:#fff}
.pr-one{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));align-items:end;gap:14px;margin-bottom:8px}.pr-one .pr-step,.pr-one .pr-in{min-height:54px}.pr-in.big{min-height:54px}.pr-in.big input{height:52px;font-size:19px}
.pr-link{display:block;min-height:36px;margin-bottom:10px;padding:0;border:0;background:none;color:#1f3d2b;font:inherit;font-size:14px;font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pr-more{margin-top:8px}.pr-more>summary{display:inline-block;padding:8px 0;font-size:14px;font-weight:600;color:#1f3d2b;cursor:pointer;list-style:none}.pr-more>summary::-webkit-details-marker{display:none}.pr-more>summary::before{content:'+';display:inline-block;width:16px;font-size:16px}.pr-more[open]>summary::before{content:'−'}
.pr-byg{margin:0 0 12px;font-size:16px;color:#1f3d2b}.pr-byg small{margin-left:8px;font-size:13px;font-weight:400;color:#6b5e4b}
.pr-fill{margin:0 0 14px;padding:14px 16px;border-radius:12px;background:#f7f5f0}.pr-fill h4{margin:0 0 10px;font-size:15px;color:#1f3d2b}.pr-fill .pr-grid{align-items:end}.pr-fill .ab{min-height:46px}.pr-fill .pr-hint{margin:10px 0 0}
.pr-boxes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px}.ed-sq .pr-boxes .pr-box{margin:0;padding:14px 16px 16px;border-radius:12px;background:#f7f5f0}
.pr-old{margin:0 0 12px;padding:10px 12px;border-radius:9px;background:#e8f3ec;font-size:13.5px;color:#1f5f35}
.pr-rooms{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr));gap:18px}.ed-sq .pr-rooms .pr-room{margin:0}.pr-room h3{margin:0 0 10px;font-size:16px;color:#1f3d2b}
.pr-occ .pr-tier{grid-template-columns:84px minmax(0,1fr) minmax(0,1fr);padding-right:12px}
.pr-ext{margin-top:10px;padding:12px 14px;border-radius:12px;background:#f7f5f0}.pr-exh{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;font-size:14px;color:#1f3d2b}
.pr-yn{display:flex;gap:3px;padding:3px;border-radius:10px;background:#e9e3d8}.pr-yn button{min-height:36px;padding:0 14px;border:0;border-radius:8px;background:none;color:#5c503e;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}.pr-yn button[aria-pressed=true]{background:#fff;color:#1f3d2b;box-shadow:0 1px 3px rgba(60,45,20,.18)}
.pr-exb{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-top:12px}.pr-ext>p{margin:10px 0 0;font-size:13.5px;color:#5c503e}
.pr-step{display:flex;align-items:center;justify-content:space-between;min-height:46px;box-sizing:border-box;padding:0 4px;border:1px solid #ddd3c2;border-radius:10px;background:#fff}.pr-step output{font-size:15px;font-weight:700;color:#2b2b2b}.pr-step button{width:40px;height:36px;border:0;border-radius:8px;background:#eef4f0;color:#1f3d2b;font:inherit;font-size:18px;cursor:pointer}.pr-step button:disabled{opacity:.4;cursor:default}
.pr .pr-web{margin:14px 0 0}.pr-web b{color:#2b2b2b}
.pr-uprow{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:14px}
.pr-uprow.on{position:sticky;bottom:10px;z-index:3;padding:10px 14px;border:1px solid #e3bf74;border-radius:12px;background:#fff6df;box-shadow:0 4px 16px rgba(60,45,20,.14)}
.pr-uprow p{flex:1 1 auto;order:2;margin:0;font-size:14px;color:#5c503e}.pr-uprow.on p{order:0}.pr-uprow p.ok{font-weight:600;color:#1f5f35}.pr-uprow p.bad{flex-basis:240px;font-weight:600;color:#a3352a}.pr-uprow .ab{min-width:150px;min-height:44px}
.pr-try .pr-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))}
.pr-help{margin-top:26px;padding:18px 20px;border-radius:14px;background:#efeae0}.pr-help h2{margin:0 0 10px}.pr-help ul{display:grid;gap:7px;margin:0;padding:0;list-style:none;font-size:13.5px;line-height:1.5;color:#4d4333}.pr-help ul+ul{margin-top:12px;padding-top:12px;border-top:1px solid #dcd4c4}
.rk-k i{display:inline-block;width:14px;height:14px;margin-right:8px;box-sizing:border-box;border:1px solid #ddd3c2;border-radius:4px;background:#fff;vertical-align:-2px}
.rk-k .wk{background:#f3f0fb}.rk-k .own{border-color:#a5dcb8;background:#e6f7ec}.rk-k .off{border-color:#e6c25a;background:#fff0bf}.rk-k .bk{border-color:#a3271b;background:#a3271b}
.pr-help .rk-k{display:flex;flex-wrap:wrap;gap:7px 22px}.rk-k li:nth-child(n+4){flex-basis:100%}
@media (max-width:900px){.pr-lists.two{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){
  .pr-uprow .ab{flex:1 1 100%}.pr-uprow.on p{flex-basis:100%}.pr-body{padding:4px 14px 16px}.pr-tabs{width:100%;box-sizing:border-box}.pr-tabs button{flex:1 1 auto;padding:0 6px}.pr-tier{grid-template-columns:30px minmax(0,1fr) minmax(0,1fr) 34px;gap:6px;padding-left:10px}.pr-tier:not(.head) small{display:none}.pr-tier.head>b:first-child{overflow:visible;white-space:nowrap;font-size:0}.pr-tier.head>b:first-child::after{content:'👤';font-size:13px}.pr-occ .pr-tier{grid-template-columns:30px minmax(0,1fr) minmax(0,1fr)}
  .pr-card>header{flex-wrap:wrap;gap:8px 12px;padding:12px 14px}.pr-card>header>div{flex:1 1 55%}.pr-card>header strong{order:3;margin-right:auto;font-size:15.5px}.pr-card>header strong small{display:inline;margin-left:5px}.pr-card>header .pr-st{order:4}
  .pr-grid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
  .pr-f{display:flex;flex-direction:column}.pr-f label{min-height:38px;display:flex;align-items:flex-end}
  .pr-in input,.pr-f>input,.pr-f select,.pr-bar input[type=search]{font-size:16px}
}
`
