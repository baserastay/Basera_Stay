// Google Maps link the admin pasted → something the embedded map can show.
// Full links carry the place ("/place/Name/", "?q=…", "@28.5,77.3"); short links (maps.app.goo.gl) don't,
// so for those the map uses the address/location and only the "Open in Google Maps" button uses the link.
export const isMapLink = (u?: string) => !!u && /^https:\/\/\S+$/i.test(u.trim())

/** "Open in Google Maps": the link the admin pasted, exactly as it is; a property without one gets directions to its address (same as server/src/utils/directions.js) */
export const directionsTo = (p: { directionsUrl?: string; mapUrl?: string; mapQuery?: string; location?: string }) => {
  if (isMapLink(p.mapUrl)) return p.mapUrl!.trim()
  const place = p.mapQuery || p.location
  return p.directionsUrl || (place ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}` : '')
}

export function placeFromMapLink(u?: string): string {
  if (!isMapLink(u)) return ''
  try {
    const url = new URL(u!.trim())
    const pin = u!.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
    if (pin) return `${pin[1]},${pin[2]}`
    const q = url.searchParams.get('q') || url.searchParams.get('query') || url.searchParams.get('destination')
    if (q) return q
    const at = url.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
    if (at) return `${at[1]},${at[2]}`
    const place = url.pathname.match(/\/place\/([^/]+)/)
    if (place) return decodeURIComponent(place[1].replace(/\+/g, ' '))
  } catch {}
  return ''
}
