// Google Maps link the admin pasted → something the embedded map can show.
// Full links carry the place ("/place/Name/", "?q=…", "@28.5,77.3"); short links (maps.app.goo.gl) don't,
// so for those the map uses the address/location and only the "Open in Google Maps" button uses the link.
export const isMapLink = (u?: string) => !!u && /^https:\/\/\S+$/i.test(u.trim())

export function placeFromMapLink(u?: string): string {
  if (!isMapLink(u)) return ''
  try {
    const url = new URL(u!.trim())
    const q = url.searchParams.get('q') || url.searchParams.get('query') || url.searchParams.get('destination')
    if (q) return q
    const at = url.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u!.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
    if (at) return `${at[1]},${at[2]}`
    const place = url.pathname.match(/\/place\/([^/]+)/)
    if (place) return decodeURIComponent(place[1].replace(/\+/g, ' '))
  } catch {}
  return ''
}
