'use client'
// Admin → Pricing → Calendar: one month with the price of every night. Choose dates, then give them a price, block or open them: saved at once.
// Nights of bookings can only be changed in their booking.
import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import type { PropertyItem, RoomType } from '@/lib/types'
import { amountProblem, numberOf, typedNumber } from '@/lib/amounts'
import { addDays, isDate, localToday } from '@/lib/stayDates'
import { EXTRA, ROOM_BASE, editPricing, roomNight, lowOn, lowRows, lowText, tierGroups, tierRange } from '@/lib/pricing'
import { isAirbnbStay, isHotelStay } from '@/lib/urls'
import { maxGuestsOf } from '@/lib/guestOptions'
import { nightsOf, type BookingDates } from './BookingsPanel'

const MOST = 366, MAX = 10_000_000, WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' })
const ONE = '1' // the prices of a hotel room with 1 guest
const some = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const short = (n: number) => (n >= 100_000 ? `${+(n / 100_000).toFixed(2)}L` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n))
/** the first of the month, n months later */
const month = (d: string, n: number) => { const t = new Date(d.slice(0, 7) + '-01T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10) }

/** saves one part of a property's prices. run: true = saved */
export interface Saver { dirty: boolean; saving: boolean; hidden: boolean /* the property is not on the website */; stop: string /* why it cannot be saved, '' = fine */; rest: string /* what is still not saved after this, '' = nothing */; run: () => Promise<boolean> }
const FAILED = 'Not updated. The reason is shown at the top of the page.'
const saidSaved = ({ rest, hidden }: Saver) => `Updated ✓ ${rest || (hidden ? 'This property is hidden, so visitors do not see it yet.' : 'The website shows it now.')}`
/** the Update button of one part, with what happened next to it */
export function UpdateRow({ saver, label, stop = '', onStop }: { saver: Saver; label: string; stop?: string /* why it cannot be saved yet */; onStop?: () => void }) {
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null)
  const [stopped, setStopped] = useState(false)
  const shown = stopped && stop ? { bad: true, text: `Not updated: ${stop}.` } : note && (note.bad || !saver.dirty) ? note : null // changed again: the message is old
  return <div className={'pr-uprow' + (saver.dirty ? ' on' : '')}>
    <p role={shown ? (shown.bad ? 'alert' : 'status') : undefined} className={shown ? (shown.bad ? 'bad' : 'ok') : ''}>{shown?.text ?? (saver.dirty ? 'Not saved yet' : '')}</p>
    <button type="button" className="ab ab-primary" disabled={!saver.dirty || saver.saving} title={saver.dirty ? undefined : 'No changes to save here'} onClick={async () => { setNote(null); setStopped(!!stop); if (stop) return onStop?.(); setNote(await saver.run() ? { text: saidSaved(saver) } : { bad: true, text: FAILED }) }}>{saver.saving ? 'Updating…' : label}</button>
  </div>
}

/** '' = open; hotel = the whole hotel is blocked, not only this room category */
type DateState = '' | 'blocked' | 'booked' | 'hotel'
/** keys: the rows of the price table that this line stands for */
type Row = { key: string; keys: string[]; label: string; price: number; weekend: number }

export default function RateCalendar({ p, room: roomAt = -1, bookings, change, saver, start = '', onTyping }: { onTyping: (on: boolean) => void /* something is typed that is not saved */; start?: string /* this date is shown and chosen, '' = today's month */; saver: Saver; p: PropertyItem; room?: number /* place in roomTypes; -1 = whole property */; bookings: BookingDates[]; change: (fn: (p: PropertyItem) => PropertyItem) => void }) {
  const uid = useId(), today = localToday(), x = editPricing(p), room: RoomType | undefined = p.roomTypes?.[roomAt], name = room?.name || p.code || 'this property'
  const [at, setAt] = useState(month(start > today ? start : today, 0)), [picked, setPicked] = useState<Set<string>>(new Set(start >= today ? [start] : []))
  const [range, setRange] = useState({ from: '', to: '' }), [ranged, setRanged] = useState<string[]>([]) /* dates that From / To added */
  const [prices, setPrices] = useState<Record<string, string>>({}), [more, setMore] = useState(''), [extra, setExtra] = useState(''), [one, setOne] = useState('') /* hotel room with 1 guest */, oneBox = isAirbnbStay(p), [byGuests, setByGuests] = useState(!oneBox) /* farmhouses, villas and farmstays always show the price by number of guests */, [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null)
  const bad = (text: string) => setNote({ bad: true, text })

  const own = (d: string, key: string): number => { const v: unknown = room ? (key === ONE ? room.oneDates : key === EXTRA ? room.extraDates : room.dates)?.[d] : x.dates?.[d]?.[key]; return typeof v === 'number' && v > 0 ? v : 0 }
  const special = (d: string) => (room ? ['0', ONE, EXTRA].some(k => own(d, k)) : Object.keys(x.dates?.[d] ?? {}).length > 0)
  const isWeekend = (d: string) => x.weekendDays.includes(new Date(d + 'T00:00:00Z').getUTCDay())
  // numbers of guests that always cost the same are one line
  const tiers = [...(x.tiers ?? [])].filter(t => t.price).sort((a, b) => a.guests - b.guests), groups = tierGroups(x), last = groups.map(g => g[g.length - 1])
  const rows: Row[] = room ? (room.price ? [{ key: '0', keys: ['0'], label: room.guests === 1 ? 'Price per room' : 'Price for 2 guests', price: room.price, weekend: room.weekendPrice ?? 0 }] : [])
    : byGuests ? tiers.map((t, i) => ({ key: String(t.guests), keys: [String(t.guests)], label: `${tierRange(tiers, i)} ${t.guests === 1 ? 'guest' : 'guests'}`, price: t.price, weekend: t.weekendPrice }))
      : groups.map((g, i) => ({ key: String(last[i].guests), keys: g.map(t => String(t.guests)), label: groups.length === 1 ? 'Price per night' : `${tierRange(last, i)} ${last[i].guests === 1 ? 'guest' : 'guests'}`, price: g[0].price, weekend: g[0].weekendPrice }))
  const costs = (d: string, r: Row) => own(d, r.keys[0]) || (isWeekend(d) && r.weekend) || r.price

  // who has a night. A hotel booking takes one room, not the hotel: there only blocked dates count
  const booked = new Map<string, BookingDates>()
  if (!isHotelStay(p)) for (const b of bookings) for (const d of nightsOf(b.checkIn, b.checkOut)) booked.set(d, b)
  const blocked = new Set(room ? room.bookedDates ?? [] : p.bookedDates), wholeHotel = new Set(room ? p.bookedDates : [])
  const state = (d: string): DateState => (booked.has(d) ? 'booked' : wholeHotel.has(d) ? 'hotel' : blocked.has(d) ? 'blocked' : '')
  // a booked night that was opened by hand can be booked again: its price can change
  const taken = (d: string) => (state(d) === 'booked' && !booked.get(d)!.openDates.includes(d)) || state(d) === 'hotel', canPick = (d: string) => d >= today && !taken(d)
  const dates = Array.from(picked).filter(canPick).sort(), free = dates.filter(d => state(d) !== 'blocked'), closed = dates.filter(d => state(d) === 'blocked'), toBlock = dates.filter(d => state(d) === '')

  const coming = <T,>(o: Record<string, T> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([d]) => d >= today)) as Record<string, T> // nights that are over are dropped
  /** 0 = the usual price again */
  const putPrices = (list: string[], v: Record<string, number>) => change(q => {
    if (room) return { ...q, roomTypes: (q.roomTypes ?? []).map((r, i) => {
      if (i !== roomAt) return r
      const put = (old: Record<string, number> | undefined, key: string) => {
        const next = coming(old)
        if (key in v) for (const d of list) if (v[key]) next[d] = v[key]; else delete next[d]
        return next
      }
      return { ...r, dates: put(r.dates, '0'), oneDates: put(r.oneDates, ONE), extraDates: put(r.extraDates, EXTRA) }
    }) }
    const pr = editPricing(q), next = coming(pr.dates)
    for (const d of list) {
      const day = { ...next[d] }
      for (const [key, price] of Object.entries(v)) if (price) day[key] = price; else delete day[key]
      if (Object.keys(day).length) next[d] = day; else delete next[d]
    }
    return { ...q, pricing: { ...pr, dates: next } }
  })
  const putBlocked = (list: string[], on: boolean) => change(q => {
    const next = (old: string[] = []) => (on ? Array.from(new Set([...old, ...list])).sort() : old.filter(d => !list.includes(d)))
    return room ? { ...q, roomTypes: (q.roomTypes ?? []).map((r, i) => (i === roomAt ? { ...r, bookedDates: next(r.bookedDates) } : r)) } : { ...q, bookedDates: next(q.bookedDates) }
  })

  const clear = () => { setPicked(new Set()); setRanged([]); setRange({ from: '', to: '' }); setPrices({}); setMore(''); setExtra(''); setOne('') }
  /** all of them chosen already: take them out again */
  const toggle = (list: string[]) => {
    const l = list.filter(canPick), next = new Set(dates); if (!l.length) return
    const off = l.every(d => next.has(d))
    for (const d of l) if (off) next.delete(d); else next.add(d)
    if (next.size > MOST) return bad(`Choose at most ${MOST} dates at once.`)
    setPicked(next); setNote(null)
  }
  // both dates filled: chosen at once. Changing From or To replaces the dates that they added before
  const setFromTo = (v: Partial<typeof range>) => {
    const { from, to } = { ...range, ...v }, next = new Set(dates.filter(d => !ranged.includes(d))), added: string[] = []
    setRange({ from, to }); setNote(null)
    // a year that is still being typed (0002) is not a mistake yet
    const full = [from, to].every(d => isDate(d) && d >= '2000')
    const wrong = !full ? '' : from < today ? 'The From date is in the past.' : to < from ? 'The To date cannot be before the From date.' : addDays(from, MOST) <= to ? `Choose at most ${MOST} dates at once.` : ''
    let skipped = 0
    if (full && !wrong) { for (let d = from; d <= to; d = addDays(d, 1)) if (!canPick(d)) skipped++; else if (!next.has(d)) { next.add(d); added.push(d) } }
    if (wrong) bad(wrong)
    else if (next.size > MOST) { added.forEach(d => next.delete(d)); added.length = 0; bad(`Choose at most ${MOST} dates at once.`) }
    else if (full) { setAt(month(from, 0)); if (skipped) setNote({ text: `${some(skipped, 'date')} with a booking left out.` }) }
    setPicked(next); setRanged(added)
  }
  /** puts the change into the page and saves it at once */
  const act = async (doIt: () => void, did: string) => {
    if (saver.saving) return
    setNote(null); flushSync(doIt) // flushSync: the page must have the change before it saves
    if (await saver.run()) { clear(); setNote({ text: `${did} ${saidSaved(saver)}` }) } else bad(FAILED)
  }
  const typed = rows.filter(r => (prices[r.key] ?? '').trim()), wrongPrice = (r: Row) => { const v = (prices[r.key] ?? '').trim(); return !v ? '' : amountProblem(v) || (numberOf(v) ? '' : 'must be more than 0') }
  // “More for each next guest”: the first row's price goes up with every guest. Rows with a price of their own keep it
  const step = room ? '' : more.trim(), stepWrong = step ? amountProblem(step) : '', plus = stepWrong ? 0 : numberOf(step), fills = !!step && !stepWrong /* 0 = the same price for all */, base = rows[0] && !wrongPrice(rows[0]) ? numberOf(prices[rows[0].key] ?? '') : 0
  /** the new price of one number of guests, 0 = it does not change */
  const amount = (t: { guests: number }) => {
    const k = rows.findIndex(r => r.keys.includes(String(t.guests))), own = numberOf(prices[rows[k]?.key] ?? '')
    return fills && base && (k === 0 || !own) ? Math.min(MAX, base + plus * (t.guests - tiers[0].guests)) : own
  }
  // guests above the last row pay a charge each: on these dates another one than usual
  const top = room ? ROOM_BASE : tiers[tiers.length - 1]?.guests ?? 0, most = maxGuestsOf(p.guests), extraHere = room ? room.guests > ROOM_BASE : top > 0 && (!most || most > top), extraWrong = extraHere && extra.trim() ? amountProblem(extra.trim()) || (numberOf(extra) ? '' : 'must be more than 0') : '', charge = extraHere && !extraWrong ? numberOf(extra) : 0
  const extraNow = () => { const l = free.map(d => own(d, EXTRA) || (room ? room.extraPerson : x.extraPerson) || 0), a = Math.min(...l), b = Math.max(...l); return !l.length || !b ? (room ? 'No charge' : 'Not set') : a === b ? a.toLocaleString('en-IN') : `${short(a)} – ${short(b)}` }
  const oneHere = !!room && room.guests !== 1, oneWrong = oneHere && one.trim() ? amountProblem(one.trim()) || (numberOf(one) ? '' : 'must be more than 0') : '', oneNew = oneHere && !oneWrong ? numberOf(one) : 0
  const oneNow = () => { const l = room ? free.map(d => roomNight(room, 1, isWeekend(d), base || own(d, '0'), own(d, ONE))) : [], a = Math.min(...l), b = Math.max(...l); return !l.length ? '' : a === b ? a.toLocaleString('en-IN') : `${short(a)} – ${short(b)}` }
  const unsaved = free.length > 0 && [...Object.values(prices), more, extra, one].some(v => v.trim())
  useEffect(() => { onTyping(unsaved); return () => onTyping(false) }, [unsaved]) // eslint-disable-line react-hooks/exhaustive-deps
  // a charge only on single dates: what the other dates cost is said too
  const onlyHere = extraHere && !(room ? room.extraPerson : x.extraPerson) && (charge > 0 || Object.keys((room ? room.extraDates : x.dates) ?? {}).some(d => d >= today && own(d, EXTRA)))
  const guests = (n: number) => `${n} ${n === 1 ? 'guest' : 'guests'}`
  const savePrice = () => {
    const wrong = typed.find(wrongPrice)
    if (wrong) return bad(`${rows.length > 1 ? `${wrong.label}: ` : ''}${wrongPrice(wrong).replace(/\.$/, '')}.`)
    if (stepWrong) return bad(`More for each next guest: ${stepWrong.replace(/\.$/, '')}.`)
    if (oneWrong) return bad(`Price for 1 guest: ${oneWrong.replace(/\.$/, '')}.`)
    if (extraWrong) return bad(`Per extra guest: ${extraWrong.replace(/\.$/, '')}.`)
    if ((!typed.length && !charge && !oneNew) || (fills && !base)) return bad(rows.length > 1 && fills ? `Type the price for ${rows[0].label} first.` : 'Type the new price first.')
    if (room) for (const d of free) {
      const two = base || costs(d, rows[0]), alone = oneNew || own(d, ONE)
      if (alone > two) return bad(`${fmt(d, { day: 'numeric', month: 'short' })}: 1 guest (₹${alone.toLocaleString('en-IN')}) cannot cost more than 2 guests (₹${two.toLocaleString('en-IN')}).`)
    }
    if (room) return void act(() => putPrices(free, Object.fromEntries([['0', base] as const, [ONE, oneNew] as const, [EXTRA, charge] as const].filter(([, v]) => v))), `Price saved for ${some(free.length, 'date')}.`)
    // more guests never pay less than fewer guests
    for (const d of free) {
      const low = lowRows(tiers.map(t => ({ guests: t.guests, price: amount(t) || own(d, String(t.guests)) || (isWeekend(d) && t.weekendPrice) || t.price })))
      if (low.length) return bad(`${lowText(low.slice(0, 1))}. ${fills || rows.length < 2 ? 'More guests: the same price or more.' : 'For one price for all, type 0 in “More for each next guest”.'}`)
    }
    void act(() => putPrices(free, Object.fromEntries([...tiers.map(t => [t.guests, amount(t)] as const), [EXTRA, charge] as const].filter(([, v]) => v))), `Price saved for ${some(free.length, 'date')}.`)
  }
  const days: string[] = []; for (let d = at; d.slice(0, 7) === at.slice(0, 7); d = addDays(d, 1)) days.push(d)
  const first = (new Date(at + 'T00:00:00Z').getUTCDay() + 6) % 7 // empty places before the 1st, weeks start on Monday
  /** what the chosen dates cost now */
  const now = (r: Row) => { const l = free.map(d => costs(d, r)), a = Math.min(...l), b = Math.max(...l); return !l.length ? '' : a === b ? a.toLocaleString('en-IN') : `${short(a)} – ${short(b)}` }

  return (
    <div className="rk">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="rk-month" role="region" aria-label={`Price calendar of ${name}`}>
        <div className="rk-nav"><b aria-live="polite">{fmt(at, { month: 'long', year: 'numeric' })}</b>
          <button type="button" aria-label="Previous month" disabled={at <= month(today, 0)} onClick={() => setAt(month(at, -1))}>‹</button><button type="button" aria-label="Next month" onClick={() => setAt(month(at, 1))}>›</button></div>
        <div className="rk-grid">
          {WEEKDAYS.map((w, i) => <button key={w} type="button" className="wd" aria-label={`Every ${w} of this month`} title={`Choose every ${w} of this month`} onClick={() => toggle(days.filter((_, k) => (k + first) % 7 === i))}>{w.slice(0, 3)}</button>)}
          {days.map((d, i) => {
            const s = state(d), b = booked.get(d), past = d < today, on = picked.has(d) && canPick(d), l = past || taken(d) ? [] : rows.map(r => costs(d, r)), price = l.length ? Math.min(...l) : 0, more = l.some(n => n !== price), low = !room && !past && lowOn(x, d).length > 0
            const text = s === 'booked' ? (taken(d) ? 'Booked' : 'Booked, opened') : s === 'hotel' ? 'Hotel blocked' : s === 'blocked' ? 'Blocked' : ''
            return <button key={d} type="button" style={i ? undefined : { gridColumnStart: first + 1 }} disabled={!canPick(d)} aria-pressed={on} title={b ? `${b.guestName} (${b.ref})` : low ? `${lowText(lowOn(x, d).slice(0, 1))}` : undefined}
              className={[past ? 'past' : s === 'booked' ? 'bk' : s ? 'off' : special(d) ? 'own' : isWeekend(d) ? 'wk' : '', low && 'low', d === today && 'now'].filter(Boolean).join(' ')}
              aria-label={[fmt(d, { day: 'numeric', month: 'short', year: 'numeric' }), text, b && !past && b.guestName, price && `₹${price.toLocaleString('en-IN')}${more ? ' or more' : ''}`, special(d) && !past && 'own price'].filter(Boolean).join(', ')} onClick={() => toggle([d])}>
              <b>{i + 1}</b>{!past && (text && s !== 'booked' ? <small><span className="lg">{s === 'hotel' ? 'Hotel off' : 'Blocked'}</span><span className="sm">Off</span></small> : s === 'booked' && taken(d) ? <small>{b!.guestName || 'Booked'}</small> : price > 0 && <small><span className="lg">₹{price.toLocaleString('en-IN')}{more && '+'}</span><span className="sm">{short(price)}{more && '+'}</span></small>)}
            </button>
          })}
        </div>
      </div>
      <div className="rk-side" role="group" aria-label="Chosen dates">
        {!dates.length ? <><h4>Choose dates</h4><p>Click dates in the calendar, or fill From and To.</p></>
          : <><h4>{some(dates.length, 'date')} chosen <button type="button" className="rk-link" onClick={() => { clear(); setNote(null) }}>Clear</button></h4>
            <p>{dates.slice(0, 6).map(d => fmt(d, { day: 'numeric', month: 'short' })).join(', ')}{dates.length > 6 && ` and ${dates.length - 6} more`}</p></>}
        <div className="rk-two"><label htmlFor={uid + 'f'}>From<input id={uid + 'f'} type="date" min={today} value={range.from} onChange={e => setFromTo({ from: e.target.value })} /></label>
          <label htmlFor={uid + 't'}>To<input id={uid + 't'} type="date" min={range.from || today} value={range.to} onChange={e => setFromTo({ to: e.target.value })} /></label></div>
        {dates.length > 0 && <>
          {free.length > 0 && (rows.length ? <form className="rk-set" onSubmit={e => { e.preventDefault(); savePrice() }}>
            {oneHere && <div className="rk-rows"><label><span>Price for 1 guest</span><i className={oneWrong ? 'bad' : ''}>₹<input inputMode="numeric" autoComplete="off" aria-label="New price: Price for 1 guest" aria-invalid={!!oneWrong} placeholder={oneNow()} value={one} onChange={e => { setOne(typedNumber(e.target.value)); setNote(null) }} /></i></label></div>}
            <div className={'rk-rows' + (rows.length > 1 ? ' many' : '')}>{rows.map(r => <label key={r.key}><span>{r.label}</span><i className={wrongPrice(r) ? 'bad' : ''}>₹<input inputMode="numeric" autoComplete="off" aria-label={`New price: ${r.label}`} aria-invalid={!!wrongPrice(r)} placeholder={fills && base ? amount({ guests: Number(r.keys[0]) }).toLocaleString('en-IN') : now(r)} value={prices[r.key] ?? ''} onChange={e => { const v = typedNumber(e.target.value); setPrices(o => ({ ...o, [r.key]: v })); setNote(null) }} /></i></label>)}</div>
            {((!room && tiers.length > 1) || extraHere) && <div className={'rk-rows' + (extraHere && !room && tiers.length > 1 ? ' pair' : '')}>{!room && tiers.length > 1 && <label><span>More for each next guest</span><i className={stepWrong ? 'bad' : ''}>₹<input inputMode="numeric" autoComplete="off" aria-label="More for each next guest" aria-invalid={!!stepWrong} placeholder={extraHere ? '0 = same' : '0 = same for all'} value={more} onChange={e => { setMore(typedNumber(e.target.value)); setNote(null) }} /></i></label>}
              {extraHere && <label><span>Per extra guest (above {top})</span><i className={extraWrong ? 'bad' : ''}>₹<input inputMode="numeric" autoComplete="off" aria-label="Per extra guest" aria-invalid={!!extraWrong} placeholder={extraNow()} value={extra} onChange={e => { setExtra(typedNumber(e.target.value)); setNote(null) }} /></i></label>}</div>}
            {fills && base > 0 && <p>{Array.from(new Set([0, 1, tiers.length - 1])).map(k => `${guests(tiers[k].guests)} ${`₹${amount(tiers[k]).toLocaleString('en-IN')}`}`).join(' · ')}</p>}
            {!room && !oneBox && !extraHere && !!most && most > 12 && <p>For a charge per extra guest, fill “Per extra guest” in the Default price tab first.</p>}
            {room && !extraHere && <p>More than {room.guests === 1 ? '1 guest is' : '2 guests are'} not allowed in this room.</p>}
            {charge > 0 && <p>Every guest above {top}: + ₹{charge.toLocaleString('en-IN')}</p>}
            {oneBox && tiers.length > groups.length && <button type="button" className="rk-link" onClick={() => { setByGuests(!byGuests); setPrices({}) }}>{byGuests ? 'Show fewer rows' : 'Different price by number of guests'}</button>}
            {onlyHere && <p className="rk-warn">No charge in the Default price tab: on other dates {room ? '3 guests pay the same as 2' : `more than ${top} guests have no price`}.</p>}
            {unsaved && !saver.saving && <p className="rk-warn"><b>Not saved yet: click “Save price”.</b></p>}
            <button type="submit" className="ab ab-primary" disabled={saver.saving}>{saver.saving ? 'Saving…' : 'Save price'}</button>
            {closed.length > 0 && <p>{some(closed.length, 'blocked date')}: price stays the same.</p>}
          </form> : <p>Enter the price in the Default price tab first.</p>)}
          {!free.length && <p>These dates are blocked. Open them to change the price.</p>}
          <div className="rk-acts">
            {toBlock.length > 0 && <button type="button" className="ab ab-del" disabled={saver.saving} onClick={() => void act(() => putBlocked(toBlock, true), `${some(toBlock.length, 'date')} blocked.`)}>Block {toBlock.length === 1 ? 'date' : 'dates'}</button>}
            {closed.length > 0 && <button type="button" className="ab" disabled={saver.saving} onClick={() => void act(() => putBlocked(closed, false), `${some(closed.length, 'date')} opened.`)}>Open {closed.length === 1 ? 'date' : 'dates'}</button>}
            {free.some(special) && <button type="button" className="ab" disabled={saver.saving} onClick={() => { const l = free.filter(special); void act(() => putPrices(l, Object.fromEntries((room ? ['0', ONE, EXTRA] : [...(x.tiers ?? []).map(t => String(t.guests)), EXTRA]).map(k => [k, 0]))), `${some(l.length, 'date')}: usual price again.`) }}>Usual price again</button>}
          </div></>}
        {note && <p role={note.bad ? 'alert' : 'status'} className={'rk-note' + (note.bad ? ' bad' : '')}>{note.text}</p>}
        {saver.dirty && !saver.saving && <UpdateRow saver={saver} label="Update calendar" stop={saver.stop} />}
      </div>
    </div>
  )
}

const CSS = `
.rk{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:28px;align-items:start}
.rk-nav{display:flex;align-items:center;gap:6px;margin-bottom:12px}.rk-nav b{flex:1;font-size:17px;color:#1f3d2b}
.rk-nav button{width:40px;height:40px;border:1px solid #e4dccf;border-radius:50%;background:#fff;color:#1f3d2b;font:inherit;font-size:19px;line-height:1;cursor:pointer}.rk-nav button:hover{background:#eef5f0}.rk-nav button:disabled{opacity:.35;cursor:default}
.rk-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.rk-grid button{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:4px;min-width:0;min-height:62px;padding:7px 9px;border:1px solid #ebe5da;border-radius:10px;background:#fff;color:#2b2b2b;font:inherit;text-align:left;cursor:pointer}
.rk-grid button b{font-size:14px;font-weight:600;line-height:1}.rk-grid small{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:#5c503e}.rk-grid .sm{display:none}
.rk-grid button:not(:disabled):hover{border-color:#1f3d2b}
.rk-grid .wd{align-items:center;min-height:30px;padding:4px 0;border-color:transparent;background:none;font-size:12.5px;font-weight:600;color:#5c503e}.rk-grid .wd:not(:disabled):hover{border-color:transparent;background:#eef5f0}
.rk-grid .wk{background:#f3f0fb}.rk-grid .own{border-color:#a5dcb8;background:#e6f7ec}.rk-grid .own small{font-weight:700;color:#1c6b43}
.rk-grid .off{border-color:#e6c25a;background:#fff0bf}.rk-grid .off small{color:#735509;font-weight:600}
.rk-grid .bk{border-color:#a3271b;background:#a3271b}.rk-grid .bk,.rk-grid .bk small{color:#fff}
.rk-grid .past{border-color:transparent;background:none;color:#a39a8a}.rk-grid button:disabled{cursor:default}
.rk-grid .now b{padding:3px 6px;margin:-3px -6px;border-radius:6px;background:#c9a24a;color:#1f2d22}.rk-grid .low{border-color:#a3352a}.rk-grid .low small{color:#a3352a}
.rk-grid button[aria-pressed=true]{border-color:#1f3d2b;background:#1f3d2b;color:#fff}.rk-grid button[aria-pressed=true] small{color:#fff}
.rk-side{display:grid;gap:12px;padding:18px;border-radius:14px;background:#f7f5f0}
.rk-side h4{display:flex;align-items:center;justify-content:space-between;margin:0;font-size:16px;color:#1f3d2b}.rk-side p{margin:0;font-size:13.5px;line-height:1.5;color:#5c503e}.rk-side h4+p{margin-top:-8px}
.rk-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.rk-two label{font-size:13px;font-weight:600;color:#3f3526}
.rk-two input{width:100%;min-height:42px;margin-top:4px;padding:0 8px;box-sizing:border-box;border:1px solid #ddd3c2;border-radius:9px;background:#fff;font:inherit;font-size:13px;font-weight:400;color:#2b2b2b}
.rk-set{display:grid;gap:10px;padding-top:12px;border-top:1px solid #e6dfd2}.rk-rows{display:grid;gap:8px}.rk .rk-warn{margin:0;padding:8px 10px;border-radius:8px;background:#fff1cc;color:#6b4408;font-size:13.5px;line-height:1.45}.rk-rows.pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:end}.rk-rows.many{max-height:300px;overflow-y:auto;padding:2px}
.rk-rows span{display:block;margin-bottom:4px;font-size:13px;font-weight:600;color:#3f3526}.rk-rows.many label{display:grid;grid-template-columns:92px minmax(0,1fr);align-items:center}.rk-rows.many span{margin:0}
.rk-rows i{display:flex;align-items:center;padding-left:12px;border:1px solid #ddd3c2;border-radius:10px;background:#fff;font-style:normal;color:#6b5e4b}.rk-rows i:focus-within{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(201,162,74,.28)}.rk-rows i.bad{border-color:#a3352a}
.pr .pr-card .rk-rows input:not(#_){flex:1;width:100%;min-width:0;min-height:44px;margin:0;padding:0 10px 0 6px;border:0;background:none;box-shadow:none;outline:none;font:inherit;font-size:16px;font-weight:600;color:#2b2b2b}.rk-rows input::placeholder{font-weight:400;color:#75694f}
.rk-side .ab{min-height:44px}.rk-acts{display:flex;flex-wrap:wrap;gap:8px}.rk-acts .ab{flex:1 1 auto}
.rk-link{justify-self:start;min-height:32px;padding:0;border:0;background:none;color:#1f3d2b;font:inherit;font-size:13.5px;font-weight:600;text-align:left;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.rk-side .rk-note{font-weight:600;color:#1f5f35}.rk-side .rk-note.bad{color:#a3352a}.rk-side .pr-uprow{margin:0}
.rk button:focus-visible,.rk-two input:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
@media (max-width:980px){.rk{grid-template-columns:minmax(0,1fr);gap:16px}}
@media (max-width:640px){.rk-grid{gap:4px}.rk-grid button{min-height:52px;padding:6px 4px;align-items:center}.rk-grid small{font-size:12px}.rk-grid .lg{display:none}.rk-grid .sm{display:inline}.rk-side{padding:14px}.rk-two input{font-size:16px;padding:0 6px}}
`
