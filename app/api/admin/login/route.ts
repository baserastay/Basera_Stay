import { NextResponse } from 'next/server'
import { AUTH_CONFIGURED, COOKIE, SESSION_HOURS, sessionToken, isAdmin, checkCredentials, clientIp, lockedFor, recordFail, clearFails } from '@/lib/content'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return NextResponse.json({ loggedIn: isAdmin(req) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: Request) {
  if (!AUTH_CONFIGURED) return NextResponse.json({ error: 'Admin login is not set up on this server. Set ADMIN_PASSWORD and ADMIN_SECRET, then restart.' }, { status: 503 })
  const ip = clientIp(req)
  const wait = lockedFor(ip)
  if (wait) return NextResponse.json({ error: `Too many wrong attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''}.`, retryAfter: wait }, { status: 429 })

  const body = await req.json().catch(() => null)
  const username = body?.username, password = body?.password
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password)
    return NextResponse.json({ error: 'Please enter both email/username and password.' }, { status: 400 })

  if (!checkCredentials(username, password)) {
    await new Promise(r => setTimeout(r, 400)) // slow down guessing
    const left = recordFail(ip)
    const msg = left > 0 ? `Wrong email/username or password. ${left} attempt${left > 1 ? 's' : ''} left.` : 'Too many wrong attempts. Try again in 15 minutes.'
    return NextResponse.json({ error: msg }, { status: left > 0 ? 401 : 429 })
  }

  clearFails(ip)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(COOKIE, sessionToken(), {
    httpOnly: true, sameSite: 'lax', path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 3600,
  })
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(COOKIE, '', { path: '/', maxAge: 0 })
  return res
}
