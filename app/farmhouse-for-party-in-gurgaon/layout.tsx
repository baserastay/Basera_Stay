import { Metadata } from 'next'
import { DEFAULT_OG, OG_SITE } from '@/lib/og'
import { getInitialContent } from '@/lib/serverContent'
import { textOf } from '@/lib/texts/groups'
import { faqSchema, breadcrumbSchema, ldJson } from '@/lib/schema'

export async function generateMetadata(): Promise<Metadata> {
  const c = await getInitialContent()
  return {
    title: textOf(c, 'seo.gurgaonTitle'),
    description: textOf(c, 'seo.gurgaonDescription'),
    keywords: textOf(c, 'seo.gurgaonKeywords'),
    openGraph: {
      title: textOf(c, 'seo.gurgaonOgTitle'),
      description: textOf(c, 'seo.gurgaonOgDescription'),
      ...OG_SITE,
      images: [DEFAULT_OG],
      url: '/farmhouse-for-party-in-gurgaon',
    },
    alternates: {
      canonical: '/farmhouse-for-party-in-gurgaon',
    },
  }
}

// The questions shown on this page, as FAQ data for Google / AI answers (same text the visitor reads)
export default async function GurgaonLayout({ children }: { children: React.ReactNode }) {
  const c = await getInitialContent()
  const faqs = Array.from({ length: 12 }, (_, k) => ({ question: textOf(c, `gurgaon.faq${k + 1}Q`), answer: textOf(c, `gurgaon.faq${k + 1}A`) }))
    .filter(f => f.question && !f.question.startsWith('gurgaon.'))
  const faq = faqSchema(faqs)
  const data = { '@context': 'https://schema.org', '@graph': [breadcrumbSchema([['Home', ''], ['Farmhouse for Party in Gurgaon', '/farmhouse-for-party-in-gurgaon']]), ...(faq ? [faq] : [])] }
  return <>{<script type="application/ld+json" dangerouslySetInnerHTML={ldJson(data)} />}{children}</>
}

