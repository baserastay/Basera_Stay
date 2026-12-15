import { Metadata } from 'next'
import { getInitialContent } from '@/lib/serverContent'
import { textOf } from '@/lib/texts/groups'

export async function generateMetadata(): Promise<Metadata> {
  const c = await getInitialContent()
  return {
    title: textOf(c, 'seo.amenitiesTitle'),
    description: textOf(c, 'seo.amenitiesDescription'),
    keywords: textOf(c, 'seo.amenitiesKeywords'),
    openGraph: {
      title: textOf(c, 'seo.amenitiesOgTitle'),
      description: textOf(c, 'seo.amenitiesOgDescription'),
      type: 'website',
      url: 'https://aravalifarm.com/amenities',
    },
    alternates: {
      canonical: 'https://aravalifarm.com/amenities',
    },
  }
}

export default function AmenitiesLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}

