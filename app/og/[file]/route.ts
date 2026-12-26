// /og/<slug>.jpg — a property's share-preview image: its cover photo cropped to 1200×630, as a small JPEG.
// Falls back to the site-wide image when the property or its photo cannot be loaded.
import sharp from 'sharp'
import { getInitialContent } from '@/lib/serverContent'
import { slugMap } from '@/lib/urls'
import { OG_W, OG_H } from '@/lib/og'
import { SITE_URL } from '@/lib/site'

export const dynamic = 'force-dynamic'

const fallback = (_req: Request) => Response.redirect(`${SITE_URL}/og-image.jpg`, 302)

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const slug = (await params).file.toLowerCase().replace(/\.jpe?g$/, '')
  const content = await getInitialContent()
  if (!content) return fallback(req)
  const map = slugMap(content.properties)
  const p = content.properties.find(x => map.get(x.id) === slug)
  if (!p) return new Response('Not found', { status: 404 })
  const cover = p.coverImage || p.images?.[0]
  if (!cover) return fallback(req)
  try {
    // photos are served by the backend (/media, /uploads); full links are fetched as they are
    const backend = process.env.BACKEND_URL?.replace(/\/$/, '') || new URL(req.url).origin
    const src = /^https?:\/\//.test(cover) ? cover : backend + cover
    const r = await fetch(src, { signal: AbortSignal.timeout(8000) })
    if (!r.ok) return fallback(req)
    const jpg = await sharp(Buffer.from(await r.arrayBuffer()), { limitInputPixels: 80_000_000 })
      .rotate() // honour the phone's orientation
      .resize(OG_W, OG_H, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 80, mozjpeg: true, progressive: true })
      .toBuffer()
    return new Response(new Uint8Array(jpg), {
      headers: {
        'Content-Type': 'image/jpeg',
        // a day in browsers / apps; a changed cover shows up by the next day
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    })
  } catch {
    return fallback(req)
  }
}
