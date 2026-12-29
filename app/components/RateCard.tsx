'use client'
// Property page: the prices from Admin → Pricing. Nothing is shown while no price is entered there.
import React, { useState } from 'react'
import type { PropertyItem, RoomType } from '@/lib/types'
import { ROOM_BASE, hasOccupancy, hasPricing, hasSpecial, nightRange, pricingOf, quote, roomNight, rupees, tierRange, tiersShown, weekendNames, type Quote } from '@/lib/pricing'
import { addDays, stayProblems } from '@/lib/stayDates'
import { guestsLow, maxGuestsOf } from '@/lib/guestOptions'
import { isHotelStay } from '@/lib/urls'
import { useT } from '@/lib/texts'
import { useToday } from '@/lib/useToday'
import { usePrimaryContact } from '@/lib/contactInfo'

/** weekend nights cost something else than weekday nights */
const isSplit = (p: PropertyItem) => { const x = pricingOf(p); return !!x.weekendPrice && x.weekendPrice !== x.price && !!weekendNames(p) }
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

/** Contact form, a chosen hotel: its rooms with their prices. The "Starting From" text beside it stays */
export function RateLine({ p }: { p: PropertyItem }) {
  const t = useT()
  if (!hasPricing(p)) return null
  const x = pricingOf(p), person = x.mode === 'person', lines: string[] = []
  if (isHotelStay(p)) lines.push((p.roomTypes ?? []).filter(r => r.name.trim() && r.price > 0).map(r => `${r.name.trim()} ${rupees(r.price)}`).join(' · ') + ` ${t('property.rateNight')}`)
  else if (x.mode === 'guests') {
    const l = tiersShown(p), ends = l.length > 1 ? [0, l.length - 1] : [0]
    lines.push(ends.map(i => `${tierRange(l, i)} ${t(l[i].guests === 1 ? 'gallery.wordGuest' : 'gallery.wordGuests')} ${rupees(l[i].price)}`).join(' · ') + ` ${t('property.rateNight')}`)
  } else {
    if (isSplit(p)) lines.push(`${t('property.rateWeekday')} ${rupees(x.price)} · ${t('property.rateWeekend', { days: weekendNames(p) })} ${rupees(x.weekendPrice)} ${t(person ? 'property.ratePerson' : 'property.rateNight')}`)
    if (person ? x.minGuests > 1 : x.included > 0) lines.push(person ? t('property.rateMin', { n: x.minGuests }) : t('property.rateIncluded', { n: x.included }))
  }
  return lines.length ? <div className="rate-line" style={{ margin: '0 0 0.75rem', color: '#1f3d2b', fontSize: '0.875rem', lineHeight: 1.5, fontFamily: FONT }}>{lines.map(l => <div key={l}>{l}</div>)}</div> : null
}

/** Call and WhatsApp: the main number of Admin → Send Us a Message */
function HostLinks({ p }: { p?: PropertyItem }) {
  const t = useT(), c = usePrimaryContact()
  return <span className="hd-links"><style dangerouslySetInnerHTML={{ __html: DEAL_CSS }} />
    <a className="call" href={`tel:${c.tel}`}>📞 {c.display}</a>
    <a className="wa" href={`${c.whatsapp}${p ? `?text=${encodeURIComponent(t('property.hostDealMessage', { name: p.title || p.cardTitle }))}` : ''}`} target="_blank" rel="noopener noreferrer">{t('property.sendFailedWhatsapp')}</a>
  </span>
}
/** After the prices: bigger groups and discounts are agreed with the host. most: the biggest group with a price in the list, 0 = not said */
export function HostDeal({ p, most = 0 }: { p: PropertyItem; most?: number }) {
  const t = useT()
  return <aside className="hd" aria-label={t('property.hostDealAny')}>
    <p><b>{most ? t('property.hostDeal', { n: most }) : t('property.hostDealAny')}</b><span>{t('property.hostDealText')}</span></p>
    <HostLinks p={p} />
  </aside>
}
const DEAL_CSS = `
.hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.9rem 1.25rem;margin-top:1.25rem;padding:1rem 1.15rem;border:1px solid #ecd9a8;border-radius:12px;background:#fdf7e6}
.hd p{flex:1 1 240px;margin:0;color:#5c4a1e;font-size:.92rem;line-height:1.5}
.hd p b{display:block;color:#1f3d2b;font-size:1.02rem}
.hd-links{display:flex;flex-wrap:wrap;gap:.6rem}
.hd-links a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 1rem;border-radius:999px;font-size:.9rem;font-weight:600;text-decoration:none;white-space:nowrap}
.hd-links .call{background:#1f3d2b;color:#fff}.hd-links .wa{border:1.5px solid #15803d;background:#fff;color:#166534}
.hd-links a:hover{filter:brightness(1.08)}.hd-links a:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
@media (max-width:600px){.hd .hd-links,.hd .hd-links a{flex:1 1 auto}}
`

const ROWS = 6 // rows by number of guests shown before "Show all"

export function RateCard({ p, guests = '', inForm = false }: { inForm?: boolean /* inside a form: no card around it */; p: PropertyItem; guests?: string /* chosen in the form: its rows are marked */ }) {
  const t = useT(), today = useToday(), [all, setAll] = useState(false)
  if (isHotelStay(p) || !hasPricing(p)) return null
  const x = pricingOf(p), person = x.mode === 'person', days = weekendNames(p), unit = t(person ? 'property.ratePerson' : 'property.rateNight')
  const byGuests = x.mode === 'guests', tiers = byGuests ? tiersShown(p) : [], split = !byGuests && isSplit(p)
  const cap = maxGuestsOf(p.guests), last = byGuests ? tiers[tiers.length - 1]?.guests ?? 0 : x.included
  const twoPrices = !!days && tiers.some(v => v.weekendPrice > 0 && v.weekendPrice !== v.price)
  const low = guestsLow(guests) ?? 0, high = maxGuestsOf(guests) ?? 0
  const picked = tiers.map((v, i) => low > 0 && v.guests >= low && (tiers[i - 1]?.guests ?? 0) < high)
  const fold = tiers.length > ROWS + 2, range = nightRange(p)
  const notes = [
    person && x.minGuests > 1 && t('property.rateMin', { n: x.minGuests }),
    !person && !byGuests && x.included > 0 && t('property.rateIncluded', { n: x.included }),
    // not where more guests than that are never accepted
    !person && last > 0 && x.extraPerson > 0 && (!cap || cap > last) && t('property.rateExtra', { price: rupees(x.extraPerson) }),
    !!today && hasSpecial(x, today) && t('property.rateSpecial'),
  ].filter((n): n is string => !!n)
  return (
    <section className={inForm ? 'rt in' : 'rt'} aria-labelledby="rt-title">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="rt-top"><h2><span id="rt-title">{t('property.rateTitle')}</span></h2>{byGuests && range && <p>{range[0] === range[1] ? rupees(range[0]) : t('property.estimateFrom', { price: rupees(range[0]) })} <small>{unit}</small></p>}</div>
      {byGuests ? <>
        <table>
          <thead><tr><th scope="col">{t('property.rateGuests')}</th><th scope="col">{t(twoPrices ? 'property.rateWeekday' : 'property.rateAll')}</th>{twoPrices && <th scope="col">{t('property.rateWeekend', { days })}</th>}</tr></thead>
          <tbody>
            {tiers.map((v, i) => (
              <tr key={v.guests} className={picked[i] ? 'on' : undefined} hidden={fold && !all && i >= ROWS && !picked[i]}>
                <th scope="row">{tierRange(tiers, i)} {t(v.guests === 1 ? 'gallery.wordGuest' : 'gallery.wordGuests')}</th><td>{rupees(v.price)}</td>{twoPrices && <td>{rupees(v.weekendPrice || v.price)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {fold && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('property.rateLess') : t('property.rateMore', { n: tiers.length })}</button>}
      </> : (
        <dl>
          <div><dt>{t(split ? 'property.rateWeekday' : 'property.rateAll')}</dt><dd>{rupees(x.price)} <span>{unit}</span></dd></div>
          {split && <div><dt>{t('property.rateWeekend', { days })}</dt><dd>{rupees(x.weekendPrice)} <span>{unit}</span></dd></div>}
        </dl>
      )}
      {notes.length > 0 && <ul>{notes.map(n => <li key={n}>{n}</li>)}</ul>}
      <HostDeal p={p} most={byGuests ? last : cap ?? 0} />
    </section>
  )
}

/** Under the price of a hotel room category */
export function RoomRate({ p, room }: { p: PropertyItem; room: RoomType }) {
  const t = useT(), days = weekendNames(p), today = useToday()
  // 1 and 2 guests, when 1 guest pays less
  const counts = [1, 2], by = hasOccupancy(room) && room.guests !== 1
  const each = (weekend: boolean) => counts.map(n => `${n} ${t(n === 1 ? 'gallery.wordGuest' : 'gallery.wordGuests')} ${rupees(roomNight(room, n, weekend))}`).join(' · ')
  const inPrice = Math.max(room.included ?? 0, by ? ROOM_BASE : 0) // guests who pay no extra charge
  const notes = [
    by && `${each(false)} ${t('property.roomPerNight')}`,
    by && days && each(true) !== each(false) && `${t('property.rateWeekend', { days })}: ${each(true)} ${t('property.roomPerNight')}`,
    !by && room.weekendPrice && room.weekendPrice !== room.price && days && `${t('property.rateWeekend', { days })}: ${rupees(room.weekendPrice)} ${t('property.roomPerNight')}`,
    room.included && room.extraPerson && (!room.guests || room.guests > inPrice) && `${t('property.rateIncluded', { n: inPrice })}. ${t('property.rateExtra', { price: rupees(room.extraPerson) })}`,
    !!today && [room.dates, room.oneDates, room.extraDates].some(dates => hasSpecial({ dates }, today)) && t('property.rateSpecial'),
  ].filter((n): n is string => !!n)
  return <>{notes.map(n => <p key={n} className="rc-feat">{n}</p>)}</>
}

type Stay = { room?: string; checkIn: string; checkOut: string; guests: string }
/** What a stay costs, as text; low = its lowest total, 0 = no price for this group or room. A choice like "5-10" guests gives a range, a hotel without a chosen room its cheapest free room */
function estimateOf(p: PropertyItem, { room, checkIn, checkOut, guests }: Stay, t: ReturnType<typeof useT>): { price: string; low: number; lines: Quote['lines'] } {
  const least = guestsLow(guests) ?? 0, picked = room ? p.roomTypes?.find(r => r.name === room) : undefined, cap = picked?.guests || maxGuestsOf(p.guests)
  if (isHotelStay(p) && !picked) {
    const free = (p.roomTypes ?? []).filter(r => (!r.guests || r.guests >= least) && !(r.bookedDates ?? []).some(d => d >= checkIn && d < checkOut))
    const totals = free.map(r => quote(p, { checkIn, checkOut, people: least, room: r.name })?.total ?? 0).filter(Boolean), low = totals.length ? Math.min(...totals) : 0
    return { price: low ? t('property.estimateFrom', { price: rupees(low) }) : '', low, lines: [] }
  }
  const plus = guests.endsWith('+'), top = plus ? cap ?? least : maxGuestsOf(guests) ?? least, most = Math.max(least, cap ? Math.min(top, cap) : top)
  const a = quote(p, { checkIn, checkOut, people: least, room }), b = quote(p, { checkIn, checkOut, people: most, room })
  if (!a) return { price: '', low: 0, lines: [] }
  return { price: !b || (plus && !cap) ? `${rupees(a.total)}+` : a.total === b.total ? rupees(a.total) : `${rupees(a.total)} – ${rupees(b.total)}`, low: a.total, lines: b && a.total === b.total && !(plus && !cap) ? a.lines : [] }
}
/** past, too far ahead, wrong order: the form says so */
const wrongDates = (checkIn: string, checkOut: string, today: string) => stayProblems(checkIn, checkOut, { from: today, to: addDays(today, 730) || undefined }).length > 0
const Hint = () => { const t = useT(); return <div style={{ ...BOX, background: '#f9fafb', border: '1px solid #e5e7eb', color: '#4b5563' }}>{t('property.estimateHint')}</div> }

/** What the chosen stay costs.
 *  hint: say what is still missing (forms). Nothing is shown for a property without prices, or while the form shows an error for the choice */
export function Estimate({ p, hint = false, ...stay }: { p: PropertyItem; hint?: boolean } & Stay) {
  const t = useT(), today = useToday(), least = guestsLow(stay.guests)
  if (!hasPricing(p)) return null
  if (!least || !stay.checkIn || !stay.checkOut) return hint ? <Hint /> : null
  if (wrongDates(stay.checkIn, stay.checkOut, today)) return null
  const cap = p.roomTypes?.find(r => r.name === stay.room && isHotelStay(p))?.guests || maxGuestsOf(p.guests)
  if (cap && least > cap) return null // the form already says that the group is too big
  const { price, lines } = estimateOf(p, stay, t)
  return (
    <div role="status" style={BOX}>
      {price ? <>
        {t('property.estimate')} <b style={{ fontSize: '1.05rem', whiteSpace: 'nowrap' }}>{price}</b>
        {lines.map(l => <div key={l.text} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', fontSize: '0.85rem' }}><span>{l.text}</span><span>{rupees(l.amount)}</span></div>)}
        <div style={{ fontSize: '0.8rem', color: '#4b5563' }}>{t('property.estimateNote')}</div>
      </> : <>{t('property.estimateAsk')}<div style={{ marginTop: '.6rem' }}><HostLinks p={p} /></div></>}
    </div>
  )
}

const LIST = 4 // properties shown before "Show all"
/** Contact form without a chosen property: what the stay costs in every property that takes the group and is free (list), the cheapest first. A click chooses it */
export function EstimateList({ list, onPick, ...stay }: { list: PropertyItem[]; onPick: (id: string) => void } & Omit<Stay, 'room'>) {
  const t = useT(), today = useToday(), [all, setAll] = useState(false), least = guestsLow(stay.guests)
  if (!least || !stay.checkIn || !stay.checkOut) return <Hint />
  if (wrongDates(stay.checkIn, stay.checkOut, today)) return null
  const rows = list.filter(p => hasPricing(p) && least <= (maxGuestsOf(p.guests) ?? least)).map(p => ({ p, ...estimateOf(p, stay, t) })).filter(r => r.low).sort((a, b) => a.low - b.low)
  return (
    <div role="status" style={BOX}>
      <style dangerouslySetInnerHTML={{ __html: LIST_CSS }} />
      {rows.length ? <>
        <b>{t('property.estimateList')}</b>
        <ul className="el">{(all ? rows : rows.slice(0, LIST)).map(({ p, price }) => <li key={p.id}><button type="button" onClick={() => onPick(p.id)}><span>{p.cardTitle || p.title}<small>{p.cardLocation || p.location}</small></span><b>{price}</b></button></li>)}</ul>
        {rows.length > LIST && !all && <button type="button" className="el-all" onClick={() => setAll(true)}>{t('property.estimateMore', { n: rows.length })}</button>}
        <div style={{ fontSize: '0.8rem', color: '#4b5563' }}>{t('property.estimatePick')} {t('property.estimateNote')}</div>
      </> : <>{t('property.estimateAsk')}<div style={{ marginTop: '.6rem' }}><HostLinks /></div></>}
    </div>
  )
}

const LIST_CSS = `
.el{list-style:none;margin:.5rem 0;padding:0;display:grid;gap:.4rem}
.el button{display:flex;align-items:center;justify-content:space-between;gap:1rem;width:100%;min-height:48px;padding:.5rem .8rem;border:1px solid #cfe2d5;border-radius:8px;background:#fff;color:#1f3d2b;font:inherit;text-align:left;cursor:pointer}
.el button:hover{border-color:#1f3d2b}
.el small{display:block;font-size:.8rem;color:#4b5563}
.el b{white-space:nowrap}
.el-all{min-height:44px;padding:0 .2rem;border:0;background:none;color:#1f3d2b;font:inherit;font-weight:600;text-decoration:underline;cursor:pointer}
.el button:focus-visible,.el-all:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
`
const BOX: React.CSSProperties = { background: '#eef5f0', border: '1px solid #cfe2d5', borderRadius: 8, padding: '0.75rem 0.9rem', color: '#1f3d2b', fontSize: '0.9rem', lineHeight: 1.5, fontFamily: FONT }
const CSS = `
.rt{background:#fff;border-radius:12px;padding:2rem;box-shadow:0 2px 10px rgba(0,0,0,.05);border:1px solid #f0f0f0;margin-bottom:2rem;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif}
.rt.in{margin:0;padding:1.25rem;border-color:#e3ebe5;box-shadow:none}
.rt-top{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.25rem 1rem;margin-bottom:1rem}
.rt h2{font-size:1.5rem;font-weight:600;color:#333;margin:0}
.rt-top p{margin:0;font-size:1.35rem;font-weight:700;color:#1f3d2b}.rt-top small{font-size:.85rem;font-weight:400;color:#6b7280}
.rt table{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #e3ebe5;border-radius:12px;overflow:hidden;font-variant-numeric:tabular-nums}
.rt th,.rt td{padding:.8rem 1.1rem;text-align:right;border-top:1px solid #edf1ee;color:#374151;font-weight:500}
.rt th:first-child{text-align:left}
.rt tbody th{white-space:nowrap}
.rt thead th{border-top:0;background:#eef5f0;font-size:.85rem;font-weight:600;color:#1f3d2b;vertical-align:bottom}
.rt tbody tr:nth-child(even)>*{background:#fafcfb}
.rt td{font-size:1.02rem;font-weight:700;color:#1f3d2b;white-space:nowrap}
.rt tbody tr.on>*{background:#dcecdf;color:#1f3d2b;font-weight:700}
.rt button{width:100%;margin-top:.75rem;min-height:44px;padding:0 1.1rem;border:1px solid #cfe2d5;border-radius:10px;background:#fff;color:#1f3d2b;font:600 .9rem inherit;font-family:inherit;cursor:pointer}
.rt button:hover{background:#eef5f0}.rt button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
.rt dl{margin:0;display:grid;gap:.75rem}
.rt dl>div{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.25rem 1rem}
.rt dl>div+div{padding-top:.75rem;border-top:1px solid #eee}
.rt dt{color:#4b5563}
.rt dd{margin:0;font-size:1.25rem;font-weight:700;color:#1f3d2b}
.rt dd span{font-size:.875rem;font-weight:400;color:#6b7280}
.rt ul{margin:1rem 0 0;padding:0;list-style:none;color:#4b5563;font-size:.95rem;line-height:1.7}
.rt li{position:relative;padding-left:1.4rem}.rt li::before{content:'✓';position:absolute;left:0;color:#15803d;font-weight:700}
@media (max-width:600px){.rt{padding:1.25rem}.rt th,.rt td{padding:.7rem .6rem}}
`
