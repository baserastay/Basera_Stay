// Landing pages for each kind of stay (/farmhouses-in-gurgaon, /hotels-in-gurgaon, /airbnb-in-gurgaon):
// metadata, and a server-rendered block under the listing with an intro, links to every stay, FAQs and schema.org data.
// Server-rendered so Google, AI answer engines and crawlers that do not run JavaScript all read the same text.
import type { Metadata } from 'next'
import Link from 'next/link'
import { DEFAULT_OG, OG_SITE } from '@/lib/og'
import { getInitialContent } from '@/lib/serverContent'
import { CATEGORIES, categoryByKey, categoryFaqs, categoryText, propertiesOf, fromPrice, type Category } from '@/lib/categories'
import { propertyPath } from '@/lib/urls'
import { SITE_URL } from '@/lib/site'
import { faqSchema, breadcrumbSchema, ldJson } from '@/lib/schema'
import StaysPage from '@/app/components/StaysPage'

const READ = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
const clean = (s?: string) => (s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()

/** hotels / Airbnb (the farmhouses page keeps its own metadata in app/farmhouses-in-gurgaon/layout.tsx) */
export async function categoryMetadata(key: Category['key']): Promise<Metadata> {
  const c = categoryByKey(key)
  const content = await getInitialContent()
  const title = categoryText(c, content, 'title'), description = categoryText(c, content, 'description')
  return {
    title, description,
    keywords: categoryText(c, content, 'keywords'),
    alternates: { canonical: c.path },
    openGraph: { title, description, ...OG_SITE, images: [DEFAULT_OG], url: c.path },
    twitter: { card: 'summary_large_image', title, description, images: [DEFAULT_OG] },
  }
}

/** hidden: only the schema.org data (no intro, list or FAQs on screen, so no FAQ schema either — Google wants FAQs visible) */
export async function CategorySeo({ category, hidden = false }: { category: Category['key']; hidden?: boolean }) {
  const c = categoryByKey(category)
  const content = await getInitialContent()
  if (!content) return null
  const props = propertiesOf(c, content)
  const faqs = hidden ? [] : categoryFaqs(c, content)
  const name = categoryText(c, content, 'h1') || categoryText(c, content, 'title').replace(/\s*\|.*$/, '')
  const url = SITE_URL + c.path
  const graph: unknown[] = [
    { '@type': 'CollectionPage', '@id': `${url}#page`, url, name, description: categoryText(c, content, 'description'),
      isPartOf: { '@id': `${SITE_URL}/#website` }, about: { '@id': `${SITE_URL}/#organization` }, inLanguage: 'en-IN',
      mainEntity: { '@id': `${url}#list` } },
    { '@type': 'ItemList', '@id': `${url}#list`, numberOfItems: props.length,
      itemListElement: props.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE_URL + propertyPath(p, content.properties), name: clean(p.cardTitle || p.title) })) },
    breadcrumbSchema([['Home', ''], [name, c.path]]),
  ]
  const faq = faqSchema(faqs)
  if (faq) graph.push({ ...faq, '@id': `${url}#faq` })
  const others = CATEGORIES.filter(o => o.key !== c.key && propertiesOf(o, content).length)
  const h2 = { fontSize: 'clamp(1.3rem, 2.6vw, 1.75rem)', fontWeight: 600, color: '#1f3d2b', margin: '0 0 1rem', fontFamily: "'Playfair Display', Georgia, serif", textTransform: 'none' as const, letterSpacing: 'normal' }
  const ld = <script type="application/ld+json" dangerouslySetInnerHTML={ldJson({ '@context': 'https://schema.org', '@graph': graph })} />
  if (hidden) return ld
  return (
    <section style={{ background: '#fff', padding: '2.5rem 1.25rem', fontFamily: READ, color: '#333' }}>
      {ld}
      <div style={{ maxWidth: 900, margin: '0 auto', lineHeight: 1.65 }}>
        <h2 style={h2}>{`About Basera ${c.many} in Gurgaon`}</h2>
        <p style={{ margin: '0 0 1.25rem' }}>{categoryText(c, content, 'intro')}</p>
        {props.length > 0 && (
          <ul style={{ margin: '0 0 2rem', paddingLeft: '1.2rem' }}>
            {props.map(p => {
              const price = fromPrice(p)
              const facts = [clean(p.cardLocation || p.location), clean(p.guests), price ? `from ₹${price.toLocaleString('en-IN')}/night` : ''].filter(Boolean).join(' · ')
              return (
                <li key={p.id} style={{ marginBottom: '0.4rem' }}>
                  <Link href={propertyPath(p, content.properties)} style={{ color: '#1f6b3a', fontWeight: 600 }}>{clean(p.cardTitle || p.title)}</Link>
                  {facts && <span> — {facts}</span>}
                </li>
              )
            })}
          </ul>
        )}
        {faqs.length > 0 && (
          <>
            <h2 style={h2}>Frequently asked questions</h2>
            {faqs.map(f => (
              <details key={f.question} open style={{ borderTop: '1px solid #e5e7eb', padding: '0.8rem 0' }}>
                <summary style={{ fontWeight: 600, cursor: 'pointer', color: '#1f3d2b' }}><h3 style={{ display: 'inline', fontSize: '1rem', margin: 0 }}>{f.question}</h3></summary>
                <p style={{ margin: '0.5rem 0 0' }}>{f.answer}</p>
              </details>
            ))}
          </>
        )}
        {others.length > 0 && (
          <nav aria-label="Other stays" style={{ marginTop: '2rem', display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            {others.map(o => (
              <Link key={o.key} href={o.path} style={{ fontSize: '0.95rem', color: '#1f3d2b', border: '1px solid #1f3d2b55', borderRadius: 999, padding: '0.45rem 1rem', textDecoration: 'none' }}>
                {`${o.many[0].toUpperCase()}${o.many.slice(1)} in Gurgaon →`}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  )
}

/** the whole landing page: the listing (opened on this kind) with the SEO block under it */
export async function CategoryPage({ category }: { category: Category['key'] }) {
  const c = categoryByKey(category)
  const content = await getInitialContent()
  return <StaysPage defaultType={c.key === 'farm' ? 'all' : c.kind} h1={categoryText(c, content, 'h1') || undefined} below={<CategorySeo category={category} hidden={c.key === 'farm'} />} />
}
