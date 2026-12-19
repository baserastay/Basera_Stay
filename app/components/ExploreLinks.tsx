'use client'
// A row of links to other pages, inside the page content (not only in the menu/footer), with words that say
// where each link goes. Helps Google find and understand pages, and visitors move on to the next step.
import Link from 'next/link'
import { useContent } from '@/lib/useContent'
import { useT } from '@/lib/texts'
import { propertyPath } from '@/lib/urls'

const READ = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

type Props = {
  titleKey: string            // text key of the heading (empty text = no heading)
  pages?: [string, string][]  // [href, text key]
  farms?: boolean             // also link every visible farmhouse (by its card title)
  exceptId?: string           // …except this one (the property being viewed)
  background?: string
}

export default function ExploreLinks({ titleKey, pages = [], farms = false, exceptId, background = 'transparent' }: Props) {
  const t = useT()
  const content = useContent()
  const links: [string, string][] = [
    ...(farms ? (content?.properties ?? []).filter(p => !p.hidden && p.id !== exceptId).map(p => [propertyPath(p, content!.properties), (p.cardTitle || p.title).trim()] as [string, string]) : []),
    ...pages.map(([href, k]) => [href, t(k).trim()] as [string, string]),
  ].filter(([, label]) => label)
  if (!links.length) return null
  const title = t(titleKey).trim()
  return (
    <section style={{ background, padding: '2.5rem 1.25rem' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto', textAlign: 'center' }}>
        {title && <h2 style={{ fontSize: 'clamp(1.3rem, 2.6vw, 1.75rem)', fontWeight: 600, color: '#1f3d2b', margin: '0 0 1.1rem', fontFamily: "'Playfair Display', Georgia, serif", textTransform: 'none', letterSpacing: 'normal' }}>{title}</h2>}
        <nav aria-label={title || 'Explore'} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
          {links.map(([href, label]) => (
            <Link key={href} href={href} style={{ fontFamily: READ, fontSize: '0.95rem', color: '#1f3d2b', border: '1px solid #1f3d2b55', borderRadius: 999, padding: '0.45rem 1rem', textDecoration: 'none', background: '#fff' }}>
              {label} →
            </Link>
          ))}
        </nav>
      </div>
    </section>
  )
}
