import type { Metadata } from 'next'
import { propertyOg, DEFAULT_OG, OG_SITE } from '@/lib/og'
import { photoAlt } from '@/lib/altText'
import ExploreLinks from '@/app/components/ExploreLinks'
import { propertySeoTitle, propertySeoDescription } from '@/lib/seoTitle'
import { notFound, permanentRedirect } from 'next/navigation'
import PropertyDetails from '@/app/components/PropertyDetails'
import Footer from '@/app/components/Footer'
import ScrollToTopButton from '@/app/components/ScrollToTopButton'
import { getInitialContent } from '@/lib/serverContent'
import { propertySchema, ldJson } from '@/lib/schema'
import { slugMap, propertyPath } from '@/lib/urls'
import type { SiteContent } from '@/lib/types'

export const dynamic = 'force-dynamic'

type Props = { params: { slug: string } }

const safe = (raw: string) => { try { return decodeURIComponent(raw) } catch { return raw } }

/** the property whose web address is /farmhouse/<slug> (hidden ones too: they get a 404 below) */
function bySlug(content: SiteContent | null, raw: string) {
  if (!content) return undefined
  const slug = safe(raw).toLowerCase()
  const all = [...content.properties]
  const map = slugMap(all)
  return all.find(p => map.get(p.id) === slug)
}

// Each property gets its own browser-tab / search-result title
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const content = await getInitialContent()
  const p = bySlug(content, params.slug)
  if (!p) return content ? { title: 'Property not found | Basera', robots: { index: false }, alternates: { canonical: null } } : {}
  const title = propertySeoTitle(p, content)
  const description = propertySeoDescription(p, content)
  // share preview: the property's cover photo as a 1200×630 JPEG (originals can be several MB)
  const cover = p.coverImage || p.images?.[0]
  const image = cover ? propertyOg(p, content!.properties, photoAlt(p, cover, 1, true)) : DEFAULT_OG
  const path = propertyPath(p, content!.properties)
  return {
    title, description,
    alternates: { canonical: path },
    ...(p.hidden ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title, description, url: path, ...OG_SITE, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}

export default async function PropertyPage({ params }: Props) {
  // Unknown, hidden or deleted property → a real 404 page
  const content = await getInitialContent()
  // content could not be loaded (backend down): an error page (5xx, Google retries later), never a 404
  if (!content) throw new Error('Website content is not available right now')
  const property = bySlug(content, params.slug)
  if (!property) notFound()
  // one address per page: /farmhouse/Aravali-Farm → /farmhouse/aravali-farm
  const canonical = propertyPath(property, content.properties)
  if (`/farmhouse/${params.slug}` !== canonical) permanentRedirect(canonical)
  const propertyId = property.id

  return (
    <main style={{ background: 'white', minHeight: '100vh' }}>
      {<script type="application/ld+json" dangerouslySetInnerHTML={ldJson(propertySchema(property, content.properties))} />}
      <div>
        <PropertyDetails propertyId={propertyId} />
      </div>
      <ExploreLinks titleKey="explore.propertyTitle" farms exceptId={propertyId} background="#f5f1eb"
        pages={[['/farmhouse-for-party-in-gurgaon', 'explore.toParty'], ['/amenities', 'explore.toAmenities'], ['/farmhouses-in-gurgaon', 'explore.toAll']]} />
      <Footer />

      {/* Scroll to Top Button - appears only when footer is visible */}
      <ScrollToTopButton />
    </main>
  )
}
