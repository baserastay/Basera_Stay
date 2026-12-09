import { NextResponse } from 'next/server'
import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { isAdmin } from '@/lib/content'
export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'No files received' }, { status: 400 })
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string')
  const MAX = 200 * 1024 * 1024 // 200 MB per file
  // The saved extension comes from this list, never from the uploaded file name
  // (a file called x.html sent as "image/png" must not be stored as .html; SVG can carry scripts).
  const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }
  if (!files.length) return NextResponse.json({ error: 'No files received' }, { status: 400 })
  if (files.length > 30) return NextResponse.json({ error: 'Upload at most 30 files at a time' }, { status: 400 })
  const bad = files.filter(f => !EXT[f.type] || f.size > MAX || f.size === 0)
  if (bad.length) return NextResponse.json({ error: `Only JPG, PNG, WebP, GIF, AVIF images and MP4, WebM, MOV videos up to 200 MB are allowed: ${bad.map(f => f.name).join(', ')}` }, { status: 400 })
  const dir = path.join(process.cwd(), 'public', 'uploads')
  await fs.mkdir(dir, { recursive: true })
  const urls: string[] = []
  for (const f of files) {
    const ext = EXT[f.type]
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`
    await fs.writeFile(path.join(dir, name), Buffer.from(await f.arrayBuffer()))
    urls.push(`/uploads/${name}`)
  }
  return NextResponse.json({ urls })
}
