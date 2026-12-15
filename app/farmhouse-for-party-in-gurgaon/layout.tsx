import { Metadata } from 'next'
import { getInitialContent } from '@/lib/serverContent'
import { textOf } from '@/lib/texts/groups'

export async function generateMetadata(): Promise<Metadata> {
  const c = await getInitialContent()
  return {
    title: textOf(c, 'seo.gurgaonTitle'),
    description: textOf(c, 'seo.gurgaonDescription'),
    keywords: textOf(c, 'seo.gurgaonKeywords'),
    openGraph: {
      title: textOf(c, 'seo.gurgaonOgTitle'),
      description: textOf(c, 'seo.gurgaonOgDescription'),
      type: 'website',
      url: 'https://aravalifarm.com/farmhouse-for-party-in-gurgaon',
    },
    alternates: {
      canonical: 'https://aravalifarm.com/farmhouse-for-party-in-gurgaon',
    },
  }
}

export default function PartyLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}

