import { NextResponse, type NextRequest } from 'next/server'
import { ALL_STAYS } from '@/lib/urls'

// Permanent redirects to the list of all farmhouses (/farmhouses-in-gurgaon), query kept (?type=hotel):
//  - the old address /Gallery in any spelling (/gallery, /GALLERY, /GaLLeRy, with or without "/")
//  - /farmhouse and /property on their own (the folder part of a property address, typed by people)
// Done here, not in next.config redirects (those run before letter case can be checked reliably).
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname.replace(/\/+$/, '').toLowerCase()
  if (path === '/gallery' || path === '/farmhouse' || path === '/property' || path === '/hotel' || path === '/airbnb') {
    // Next.js sends a same-site redirect as a relative Location ("/farmhouses-in-gurgaon"): no http/https mix-up behind nginx
    const url = req.nextUrl.clone()
    url.pathname = ALL_STAYS
    return NextResponse.redirect(url, 308)
  }
  return NextResponse.next()
}

// only these addresses run the middleware (any letter case of "gallery"); every other request skips it
export const config = { matcher: ['/:g([gG][aA][lL][lL][eE][rR][yY])', '/:f([fF][aA][rR][mM][hH][oO][uU][sS][eE])', '/:p([pP][rR][oO][pP][eE][rR][tT][yY])', '/:h([hH][oO][tT][eE][lL])', '/:a([aA][iI][rR][bB][nN][bB])'] }
