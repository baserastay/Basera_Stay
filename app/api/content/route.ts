import { NextResponse } from 'next/server'
import { readContent, writeContent, isAdmin } from '@/lib/content'
import { publicContent } from '@/lib/strictRules'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
  const c = await readContent()
  // Visitors never see deleted or hidden properties, or strict rules; the admin gets everything
  const out = isAdmin(req) ? c : publicContent(c)
  return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } })
}
export async function PUT(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || !body.hero || !Array.isArray(body.properties)) return NextResponse.json({ error: 'Invalid content' }, { status: 400 })
  await writeContent(body)
  return NextResponse.json({ ok: true })
}
