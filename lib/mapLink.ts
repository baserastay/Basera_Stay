// Google Maps link the admin pasted → something the embedded map can show.
// Full links carry the place ("/place/Name/", "?q=…", "@28.5,77.3"); short links (maps.app.goo.gl) don't,
// so for those the map uses the address/location and only the "Open in Google Maps" button uses the link.
export const isMapLink = (u?: string) => !!u && /^https:\/\/\S+$/i.test(u.trim())

/** "Open in Google Maps": directions. The server knows which place a short link is about (directionsUrl); without it, the best the content allows */
export const directionsTo = (p: { directionsUrl?: string; mapUrl?: string; mapQuery?: string; location?: string }) => {
  if (p.directionsUrl) return p.directionsUrl
  const place = isMapLink(p.mapUrl) ? placeFromMapLink(p.mapUrl) : p.mapQuery || p.location
  return place ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}` : isMapLink(p.mapUrl) ? p.mapUrl!.trim() : ''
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
