// MyTravaly Channel Manager Connectivity API (https://documenter.getpostman.com/view/20561995/2s9YeHZqRa).
// Channel manager ID, key and address come from MyTravaly; hotel code and access token belong to one property.
import crypto from 'node:crypto'
import { breaker, CircuitOpenError } from '../../utils/breaker.js'
import { ChannelError } from './channel.log.js'

const guard = breaker('MyTravaly')
export function apiUrlProblem(url) {
  let u
  try { u = new URL(url) } catch { return 'Enter the API address you got from MyTravaly' }
  if (process.env.NODE_ENV === 'test' && u.hostname === '127.0.0.1') return ''
  return u.protocol === 'https:' && /(^|\.)mytravaly\.com$/.test(u.hostname) && !u.username && !u.port ? '' : 'The API address must be an https:// address of mytravaly.com'
}

async function call({ managerId, key, apiUrl }, name, { hotelCode, accessToken }, rest = {}) {
  if (!/^\d{1,15}$/.test(hotelCode)) throw new ChannelError('The MyTravaly hotel code is a number', { final: true })
  const body = JSON.stringify({ [`${name}RQ`]: { TimeStamp: new Date().toISOString().slice(0, 19), EchoToken: crypto.randomUUID(), AccessToken: accessToken, HotelCode: Number(hotelCode), ...rest } })
  const signature = crypto.createHash('sha256').update(body + key).digest('hex')
  let r, d
  try {
    await guard(async () => {
      r = await fetch(apiUrl, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'Content-Type': 'application/json', Accept: 'application/json', channelManagerId: managerId, signature }, body })
      d = await r.json().catch(() => null)
      if (r.status >= 500) throw Object.assign(new Error('down'), { status: r.status })
    })
  } catch (e) {
    if (e instanceof CircuitOpenError) throw new ChannelError(e.message)
    throw new ChannelError(e.status ? `MyTravaly has a problem (answer ${e.status})` : `MyTravaly could not be reached (${e.cause?.code ?? e.name})`)
  }
  if (r.status === 429) throw new ChannelError('MyTravaly asks to wait', { waitMs: (Number(r.headers.get('retry-after')) || 60) * 1000 })
  const answer = d?.data?.[`${name}RS`]
  if (!r.ok || d?.status !== true || answer?.Status !== 'Success') throw new ChannelError(`MyTravaly refused it: ${String(answer?.Remark || d?.message || `answer ${r.status}`).slice(0, 200)}`, { final: [401, 403].includes(r.status) })
  return answer.details
}
export async function hotelRooms(acc, hotel) {
  const d = await call(acc, 'OTA_HotelDetails', hotel)
  return { name: d?.HotelDetail?.HotelName ?? '', rooms: (d?.RoomTypes ?? []).map(r => ({ id: String(r.room_id), title: r.room_name })) }
}
/** Free rooms per night; none left also stops the sale. Only the number and StopSell are sent */
export const sendInventory = (acc, hotel, values) => call(acc, 'OTA_HotelInvCountNotif', hotel, {
  Inventories: values.map(v => ({ StatusApplicationControl: { Start: v.from, End: v.to, InvTypeCode: Number(v.room) }, InvCounts: { Days: { Mon: true, Tue: true, Weds: true, Thur: true, Fri: true, Sat: true, Sun: true }, InvCount: v.free, StopSell: v.free === 0 } })),
})
/** Rooms left there per night: { roomId: { '2026-12-31': 1 } }; a night whose sale is stopped says nothing about bookings and is left out */
export async function roomsLeft(acc, hotel, rooms, from, to) {
  const d = await call(acc, 'OTA_HotelInventory', hotel, { Start: from, End: to, InvCodes: rooms.map(Number) })
  return Object.fromEntries((d?.Inventories ?? []).map(r => [String(r.InvCode), Object.fromEntries((r.Inventory ?? []).filter(x => x.StopSell !== true && Number.isInteger(x.InvCount)).map(x => [x.Date, x.InvCount]))]))
}
