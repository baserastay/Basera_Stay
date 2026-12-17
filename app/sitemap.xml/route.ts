import { getInitialContent } from '@/lib/serverContent'
import { propertyPath } from '@/lib/urls'
import { SITE_URL } from '@/lib/site'

export const dynamic = 'force-dynamic' // new / hidden properties show up (or drop out) without a rebuild

// /sitemap.xml with an image sitemap (Next 14's built-in sitemap.ts cannot list images).
// Every public page, plus one entry per visible property with its photos, so Google Images can find them.
// No <lastmod>: we have no real "last edited" date, and a date that changes on every request teaches Google to ignore it.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
// photo paths contain spaces ("/Images/FarmStay/Gurgaon farm/…"): encode each part, keep the slashes
const absUrl = (path: string) => (/^https?:\/\//.test(path) ? path : SITE_URL + path.split('/').map(encodeURIComponent).join('/'))

type Entry = { loc: string; images?: { src: string; title?: string }[] }

export async function GET() {
  const content = await getInitialContent()
  const entries: Entry[] = [
    { loc: SITE_URL, images: (content?.hero.slides ?? []).map(s => ({ src: s.image, title: s.alt })) },
    { loc: `${SITE_URL}/farmhouses-in-gurgaon` },
    { loc: `${SITE_URL}/farmhouse-for-party-in-gurgaon` },
    { loc: `${SITE_URL}/amenities` },
    { loc: `${SITE_URL}/contact` },
  ]
  for (const p of content?.properties ?? []) {
    if (p.hidden) continue
    entries.push({
      loc: SITE_URL + propertyPath(p, content!.properties),
      images: (p.images ?? []).filter(Boolean).slice(0, 1000).map(src => ({ src, title: p.title })),
    })
  }

  const body = entries.map(e => {
    const imgs = (e.images ?? []).filter(i => i.src && !/^data:/.test(i.src)).map(i =>
      `    <image:image><image:loc>${esc(absUrl(i.src))}</image:loc></image:image>`).join('\n')
    return `  <url>\n    <loc>${esc(e.loc)}</loc>${imgs ? '\n' + imgs : ''}\n  </url>`
  }).join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${body}
</urlset>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
