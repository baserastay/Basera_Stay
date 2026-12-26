// The booking sites and the ways this website can be connected to them. Only official ways:
//   channex    Channex.io, a certified channel manager with an open API: real time, both directions
//   mytravaly  MyTravaly's own Channel Manager Connectivity API: sends and reads free rooms; booking details are not part of that API
//   ical       the site's own calendar links (.ics): only dates, read by the sites every few hours
export const PROVIDERS = { channex: 'Channex', mytravaly: 'MyTravaly', ical: 'Calendar link' }

// api: may one owner connect directly? As published by the site itself (docs/channel-manager.md has the sources)
// codes: how Channex calls the site · hosts: where the site's calendar links are (nothing else is ever opened)
export const CHANNELS = [
  { key: 'makemytrip', api: 'Not published. MakeMyTrip gives its access token for an approved channel manager; ask your account manager about a direct connection.', name: 'MakeMyTrip', codes: ['GMT', 'GBB'], methods: ['channex', 'ical'], hosts: /^([a-z0-9-]+\.)*(goibibo|makemytrip)\.com$/, note: 'Works for Goibibo too. Instant updates only through a channel manager; the calendar link carries closed dates only.' },
  { key: 'booking', api: 'Not available. Booking.com accepts no direct connections from single properties.', name: 'Booking.com', codes: ['BDC'], methods: ['channex', 'ical'], hosts: /^(ical|admin|secure)\.booking\.com$/, note: 'The calendar link works only where each room type has one unit.' },
  { key: 'agoda', api: 'Not available. Agoda\'s API is for certified channel manager partners.', name: 'Agoda', codes: ['AGO'], methods: ['channex', 'ical'], hosts: /^([a-z0-9-]+\.)*agoda\.com$/, note: 'Agoda offers the calendar link only for room types with one room, and not to every account.' },
  { key: 'airbnb', api: 'Not available. Airbnb gives its API only to software partners it chooses.', name: 'Airbnb', codes: ['ABB'], methods: ['channex', 'ical'], hosts: /^(www\.)?airbnb\.(com|co\.in|co\.uk|ca|com\.au|com\.sg|ae|ie|fr|de|es|it)$/, note: 'Airbnb reads a calendar link about every 3 hours.' },
  { key: 'mytravaly', api: 'On request from MyTravaly.', name: 'MyTravaly', codes: [], methods: ['mytravaly'], note: 'MyTravaly gives access to its API on request. Its API does not send booking details: sold nights are seen by the number of rooms left there, and you fill in the guest.' },
]
const plain = v => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
export const OWN = 'own:'
/** A site the admin added: everything about it follows from its name, so it can be connected in the general ways */
export const ownSite = name => ({ key: OWN + name, name, api: '', codes: [], methods: ['channex', 'ical'], own: true, note: 'Added by you. Use a calendar link if the site offers one. If not, add its bookings by hand: they close the dates everywhere else.' })
export const channelOf = key => CHANNELS.find(c => c.key === key) ?? (String(key).startsWith(OWN) ? ownSite(key.slice(OWN.length)) : undefined)
/** Is this the same site under another spelling? */
export const sameSite = (a, b) => plain(a) === plain(b)
/** The site (built in or added by the admin) a channel inside Channex stands for: by its code, else by its title */
export const siteKeyOf = (c, own) => channelByCode(c.code)?.key ?? own.map(ownSite).find(s => plain(c.title).includes(plain(s.name)) || sameSite(c.code, s.name))?.key ?? ''
export const channelByCode = code => CHANNELS.find(c => c.codes.includes(String(code ?? '').toUpperCase()))

/** Name of the site in our lists, from what Channex calls it ("BookingCom", "Goibibo" + "MakeMyTrip"…) */
export function platformName(name, second) {
  for (const n of [second, name]) {
    const k = String(n ?? '').toLowerCase().replace(/[^a-z]/g, '')
    if (!k) continue
    if (k === 'mmt' || k.includes('makemytrip')) return 'MakeMyTrip'
    if (k.includes('goibibo')) return 'Goibibo'
    if (k.startsWith('booking')) return 'Booking.com'
    if (k.includes('agoda')) return 'Agoda'
    if (k.includes('airbnb')) return 'Airbnb'
    if (k.includes('mytrav')) return 'MyTravaly'
  }
  return String(name || 'Booking site').trim().slice(0, 40)
}
