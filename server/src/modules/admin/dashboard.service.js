// Numbers for the admin "Overview" tab: site-wide totals + a card for every property.
import { userRepository } from '../users/user.repository.js'
import { propertyRepository } from '../properties/property.repository.js'
import { enquiryRepository } from '../enquiries/enquiry.repository.js'
import { settingsRepository } from '../settings/settings.repository.js'
import { moneyToCollect, withBookingDates } from '../bookings/booking.dates.js'

const pad = n => String(n).padStart(2, '0')
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const daysFrom = (start, n) => Array.from({ length: n }, (_, i) => key(addDays(start, i)))

// Consecutive booked nights → [{ from, to (last night), nights }]
function stays(sorted, fromKey, limit = 5, toKey = '9999-12-31') {
  const out = []
  for (const d of sorted) {
    if (d < fromKey) continue
    if (d > toKey) break
    const last = out[out.length - 1]
    if (last && key(addDays(new Date(last.to + 'T00:00:00'), 1)) === d) { last.to = d; last.nights++ }
    else { if (out.length === limit) break; out.push({ from: d, to: d, nights: 1 }) }
  }
  return out
}

export const dashboardService = {
  async summary() {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const todayKey = key(today)
    const next7 = daysFrom(today, 7), next30 = daysFrom(today, 30)
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
    const thisMonth = daysFrom(monthStart, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate())
    const weekAgo = addDays(today, -6) // 7 days incl. today
    const prevWeekStart = addDays(today, -13)
    const chartStart = addDays(today, -13)

    const [{ total: users, active: activeUsers, blocked: blockedUsers, admins, newSince: newUsers }, live, trash, enquiries, settings, due] = await Promise.all([
      userRepository.stats(weekAgo),
      propertyRepository.listLive().then(withBookingDates), propertyRepository.count({ deletedAt: { $ne: null } }),
      enquiryRepository.listForDashboard(),
      settingsRepository.get(),
      moneyToCollect(),
    ])

    // Link enquiries to properties by id, or by title for forms that only send the name
    const liveIds = new Set(live.map(p => p.publicId))
    const byTitle = new Map(live.flatMap(p => [[p.title?.trim().toLowerCase(), p.publicId], [p.cardTitle?.trim().toLowerCase(), p.publicId]]).filter(([t]) => t))
    const propOf = e => (e.propertyId && liveIds.has(e.propertyId) ? e.propertyId : byTitle.get(e.propertyTitle?.trim().toLowerCase()) ?? null)
    // kind = 'hotel' | 'tag:<slug>' (a tag the admin added) | 'farm' (everything else, incl. a deleted tag) — same rule as the website
    const tagIds = (Array.isArray(settings?.stayTypes?.extra) ? settings.stayTypes.extra : []).map(e => e?.id).filter(Boolean)
    const KINDS = ['farm', 'hotel', ...tagIds]
    const kindOfProp = p => {
      const t = (p.propertyType ?? '').trim()
      return t.toLowerCase() === 'hotel' ? 'hotel' : tagIds.includes(t) ? t : 'farm'
    }

    // Enquiry numbers for the whole site, per property and per kind, counted in ONE pass over the enquiries
    // (they arrive newest first, so the first 5 of each group are its "recent" ones).
    const chartDays = daysFrom(chartStart, 14), dayIndex = new Map(chartDays.map((d, i) => [d, i]))
    const tally = () => ({ total: 0, new: 0, contacted: 0, closed: 0, last7Days: 0, prev7Days: 0, daily: new Array(14).fill(0), recent: [] })
    const all = tally(), perProp = new Map(live.map(p => [p.publicId, tally()])), perKind = Object.fromEntries(KINDS.map(k => [k, tally()]))
    const kindOf = new Map(live.map(p => [p.publicId, kindOfProp(p)]))
    let unassigned = 0
    for (const e of enquiries) {
      const created = new Date(e.createdAt)
      const week = created >= weekAgo ? 'last7Days' : created >= prevWeekStart ? 'prev7Days' : null
      const day = created >= chartStart ? dayIndex.get(key(created)) : undefined
      const pid = propOf(e)
      if (!pid) unassigned++
      for (const t of pid ? [all, perProp.get(pid), perKind[kindOf.get(pid)]] : [all]) {
        t.total++
        if (e.status === 'new' || e.status === 'contacted' || e.status === 'closed') t[e.status]++
        if (week) t[week]++
        if (day !== undefined) t.daily[day]++
        if (t.recent.length < 5) t.recent.push({ id: e.id, name: e.name, status: e.status, createdAt: e.createdAt, checkIn: e.checkIn, checkOut: e.checkOut, guests: e.guests, propertyTitle: e.propertyTitle, source: e.source })
      }
    }
    const toCollect = has => due.filter(d => has(d.propertyId)).reduce((t, d) => ({ amount: t.amount + d.amount, bookings: t.bookings + d.bookings }), { amount: 0, bookings: 0 })
    const enqStats = t => ({ ...t, daily: chartDays.map((d, i) => ({ date: d, count: t.daily[i] })) })

    const properties = live.map(p => {
      const dates = [...p.bookedDates].sort() // stays() needs them in date order
      const booked = new Set(dates)
      const count = days => days.filter(d => booked.has(d)).length
      const nextFree = next30.concat(daysFrom(addDays(today, 30), 335)).find(d => !booked.has(d)) ?? null
      const upcoming = stays(dates, todayKey)
      // every booking that falls in the next 30 nights (no limit; a stay running past day 30 is cut at day 30)
      const staysNext30 = stays(dates, todayKey, Infinity, next30[next30.length - 1])
      const issues = []
      if (!p.images.length) issues.push('No photos')
      else if (p.images.length < 5) issues.push(`Only ${p.images.length} photo${p.images.length > 1 ? 's' : ''}`)
      if ((p.description ?? '').trim().length < 50) issues.push('Short description')
      if (!p.amenities.length) issues.push('No amenities')
      if (!(p.price ?? '').trim()) issues.push('No price')
      if (!p.mapQuery) issues.push('No map location')
      return {
        kind: kindOf.get(p.publicId), propertyType: p.propertyType || 'Farmhouse',
        id: p.publicId, title: p.title || p.cardTitle, location: p.cardLocation || p.location, price: p.cardPrice || p.price,
        coverImage: p.coverImage || p.images[0] || '', hidden: p.hidden, photos: p.images.length,
        occupancy: {
          next7: Math.round((count(next7) / 7) * 100), next30: Math.round((count(next30) / 30) * 100),
          thisMonth: Math.round((count(thisMonth) / thisMonth.length) * 100),
          bookedNext7: count(next7), bookedNext30: count(next30), bookedToday: booked.has(todayKey),
        },
        toCollect: toCollect(id => id === p.publicId),
        nextFreeDate: nextFree,
        upcomingStays: upcoming,
        staysNext30,
        next30Days: next30.map(d => ({ date: d, booked: booked.has(d) })),
        enquiries: enqStats(perProp.get(p.publicId)),
        issues,
      }
    })

    // Totals for a group of properties (all, farmhouses, hotels)
    const totals = list => {
      const n = list.length, sum = f => list.reduce((t, p) => t + f(p), 0)
      return {
        live: n, visible: list.filter(p => !p.hidden).length, hidden: list.filter(p => p.hidden).length,
        bookedNightsNext30Days: sum(p => p.occupancy.bookedNext30), bookedNightsNext7Days: sum(p => p.occupancy.bookedNext7),
        occupancyNext30Days: n ? Math.round((sum(p => p.occupancy.bookedNext30) / (n * 30)) * 100) : 0,
        occupancyNext7Days: n ? Math.round((sum(p => p.occupancy.bookedNext7) / (n * 7)) * 100) : 0,
        occupiedToday: list.filter(p => p.occupancy.bookedToday).length,
        needAttention: list.filter(p => p.issues.length).length,
      }
    }
    const kinds = Object.fromEntries(KINDS.map(k => {
      const list = properties.filter(p => p.kind === k)
      return [k, { toCollect: toCollect(id => kindOf.get(id) === k), properties: { ...totals(list), inRecovery: 0 }, enquiries: { ...enqStats(perKind[k]), unassigned: 0 } }]
    }))
    return {
      generatedAt: new Date().toISOString(),
      users: { total: users, active: activeUsers, blocked: blockedUsers, admins, newLast7Days: newUsers },
      toCollect: toCollect(() => true), // deleted properties too: the money is still owed
      properties: { ...totals(properties), inRecovery: trash },
      enquiries: { ...enqStats(all), unassigned },
      kinds,
      propertyStats: properties,
    }
  },
}
