/** What "Open in Google Maps" opens, everywhere (WhatsApp, email, PDF, website): the link the admin pasted, exactly as it is.
 *  exact = there is such a link; a property without one (older than the rule that it is required) gets directions to its typed address */
export function directionsTo(p) {
  const link = p?.mapUrl?.trim() ?? ''
  if (/^https:\/\/\S+$/i.test(link)) return { url: link, exact: true }
  const address = (p?.mapQuery || p?.location || '').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim()
  return { url: address && `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`, exact: false }
}
