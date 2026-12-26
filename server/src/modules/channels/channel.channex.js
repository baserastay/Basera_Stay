// Channex.io (https://docs.channex.io): the API key belongs to the owner's Channex account.
import { breaker, CircuitOpenError } from '../../utils/breaker.js'
import { ChannelError } from './channel.log.js'

const BASES = { staging: 'https://staging.channex.io/api/v1', production: 'https://app.channex.io/api/v1' }
const baseOf = env => (process.env.NODE_ENV === 'test' && process.env.CHANNEX_TEST_URL) || BASES[env]
const guard = breaker('Channex')

async function call({ apiKey, environment }, method, path, body) {
  let r, d
  try {
    await guard(async () => {
      r = await fetch(baseOf(environment) + path, { method, redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'user-api-key': apiKey, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) })
      d = await r.json().catch(() => null)
      if (r.status >= 500) throw Object.assign(new Error('down'), { status: r.status })
    })
  } catch (e) {
    if (e instanceof CircuitOpenError) throw new ChannelError(e.message)
    throw new ChannelError(e.status ? `Channex has a problem (answer ${e.status})` : `Channex could not be reached (${e.cause?.code ?? e.name})`)
  }
  if (r.status === 401) throw new ChannelError('Channex does not accept the API key', { final: true })
  if (r.status === 403) throw new ChannelError('The API key may not do this at Channex', { final: true })
  if (r.status === 429) throw new ChannelError('Channex asks to wait: too many updates in one minute', { waitMs: (Number(r.headers.get('retry-after')) || 60) * 1000 })
  if (!r.ok || !d) { const x = d?.errors; throw new ChannelError(`Channex refused it (${r.status})${x?.title ? `: ${x.title}` : ''}${x?.details ? ` ${JSON.stringify(x.details).slice(0, 200)}` : ''}`) }
  return d
}
async function all(acc, path) {
  const out = []
  for (let page = 1; page <= 20; page++) {
    const d = await call(acc, 'GET', `${path}${path.includes('?') ? '&' : '?'}pagination[page]=${page}&pagination[limit]=100`)
    out.push(...(d.data ?? []))
    if ((d.data ?? []).length < 100 || (d.meta?.total && out.length >= d.meta.total)) break
  }
  return out
}

/** Properties with their room types, to choose from */
export async function remoteProperties(acc) {
  const [props, rooms] = [await all(acc, '/properties'), await all(acc, '/room_types')]
  const pidOf = r => r.relationships?.property?.data?.id ?? r.attributes?.property_id
  return props.map(p => ({ id: p.id, title: p.attributes?.title ?? p.id, rooms: rooms.filter(r => pidOf(r) === p.id).map(r => ({ id: r.id, title: r.attributes?.title ?? r.id, count: r.attributes?.count_of_rooms ?? null })) }))
}
/** Booking sites connected inside Channex: this decides whether MakeMyTrip & co. are really connected */
export async function remoteChannels(acc) {
  return (await all(acc, '/channels')).map(c => ({ code: String(c.attributes?.channel ?? ''), title: String(c.attributes?.title ?? ''), active: c.attributes?.is_active === true, properties: c.attributes?.properties ?? (c.relationships?.properties?.data ?? []).map(p => p.id) }))
}
/** values: [{ room, from, to (included), free }] in one request, as Channex asks for */
export async function sendAvailability(acc, propertyId, values) {
  const d = await call(acc, 'POST', '/availability', { values: values.map(v => ({ property_id: propertyId, room_type_id: v.room, date_from: v.from, date_to: v.to, availability: v.free })) })
  const w = d.meta?.warnings ?? []
  if (w.length) throw new ChannelError(`Channex did not take all dates: ${JSON.stringify(w[0]?.warning ?? w[0]).slice(0, 300)}`)
}
/** Booking messages that were not confirmed yet, oldest first */
export const bookingFeed = async (acc, page) => (await call(acc, 'GET', `/booking_revisions/feed?order[inserted_at]=asc&pagination[page]=${page}&pagination[limit]=100`)).data ?? []
export const confirmRevision = (acc, id) => call(acc, 'POST', `/booking_revisions/${encodeURIComponent(id)}/ack`)
/** Asks Channex to tell us at once about bookings. The message carries no details: they are read with the key */
export async function setWebhook(acc, id, url, secret) {
  const webhook = { callback_url: url, event_mask: 'booking;booking_unmapped_room;sync_error;activate_channel;deactivate_channel;disconnect_channel;new_channel;updated_channel', property_id: null, is_global: true, is_active: true, send_data: false, headers: { 'X-Basera-Secret': secret }, request_params: {} }
  if (id) try { return (await call(acc, 'PUT', `/webhooks/${encodeURIComponent(id)}`, { webhook })).data.id } catch (e) { if (!/\(404\)/.test(e.message)) throw e }
  return (await call(acc, 'POST', '/webhooks', { webhook })).data.id
}
