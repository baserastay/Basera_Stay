// Loads the public website content on the server, so pages are rendered with their data
// already in place (no empty page that jumps around when the data arrives).
import { cache } from 'react'
import type { SiteContent } from './types'
import { readContent } from './content'

// cache(): the layout, the page and generateMetadata of one request share a single load
export const getInitialContent = cache(async (): Promise<SiteContent | null> => {
  try {
    const backend = process.env.BACKEND_URL?.replace(/\/$/, '')
    if (backend) {
      const r = await fetch(`${backend}/api/content`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
      if (!r.ok) return null
      const d = await r.json()
      // an error body must never be treated as content
      return d && Array.isArray(d.properties) && d.hero ? d : null
    }
    // JSON-file mode: same view visitors get (no hidden or deleted properties)
    const c = await readContent()
    return { ...c, trash: [], properties: c.properties.filter(p => !p.hidden) }
  } catch {
    return null // the browser will load it instead
  }
})
