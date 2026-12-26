import { NextResponse, type NextRequest } from 'next/server'
import { ALL_STAYS } from '@/lib/urls'

// Permanent redirects (308):
//  - the old address /Gallery in any spelling, and /farmhouse or /property on their own → /farmhouses-in-gurgaon (query kept)
//  - /farmhouses-in-gurgaon?type=hotel (old Airbnb link) and /airbnb on its own → /airbnb-in-gurgaon
//  - /farmhouses-in-gurgaon?type=tag:hotel (old Hotel link) and /hotel on its own → /hotels-in-gurgaon
// so every kind of stay has one address Google indexes. Done here, not in next.config redirects
// (those run before letter case can be checked reliably).
const AIRBNB_PAGE = '/airbnb-in-gurgaon'
const HOTELS_PAGE = '/hotels-in-gurgaon'

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname.replace(/\/+$/, '').toLowerCase()
  // Next.js sends a same-site redirect as a relative Location: no http/https mix-up behind nginx
  const go = (to: string, dropType = false) => {
    const url = req.nextUrl.clone()
    url.pathname = to
    if (dropType) url.searchParams.delete('type')
    return NextResponse.redirect(url, 308)
  }
  if (path === ALL_STAYS) {
    const type = req.nextUrl.searchParams.get('type')
    if (type === 'hotel') return go(AIRBNB_PAGE, true)
    if (type === 'tag:hotel') return go(HOTELS_PAGE, true)
    return NextResponse.next()
  }
  if (path === '/airbnb') return go(AIRBNB_PAGE)
  if (path === '/hotel') return go(HOTELS_PAGE)
  if (path === '/gallery' || path === '/farmhouse' || path === '/property') return go(ALL_STAYS)
  return NextResponse.next()
}

// only these addresses run the middleware (any letter case); every other request skips it
export const config = { matcher: ['/farmhouses-in-gurgaon', '/:g([gG][aA][lL][lL][eE][rR][yY])', '/:f([fF][aA][rR][mM][hH][oO][uU][sS][eE])', '/:p([pP][rR][oO][pP][eE][rR][tT][yY])', '/:h([hH][oO][tT][eE][lL])', '/:a([aA][iI][rR][bB][nN][bB])'] }
