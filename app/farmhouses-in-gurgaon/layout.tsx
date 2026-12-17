import { Metadata } from 'next'
import { DEFAULT_OG, OG_SITE } from '@/lib/og'
import { getInitialContent } from '@/lib/serverContent'
import { textOf } from '@/lib/texts/groups'

export async function generateMetadata(): Promise<Metadata> {
  const c = await getInitialContent()
  return {
    title: textOf(c, 'seo.galleryTitle'),
    description: textOf(c, 'seo.galleryDescription'),
    keywords: textOf(c, 'seo.galleryKeywords'),
    openGraph: {
      title: textOf(c, 'seo.galleryOgTitle'),
      description: textOf(c, 'seo.galleryOgDescription'),
      ...OG_SITE,
      images: [DEFAULT_OG],
      url: '/farmhouses-in-gurgaon',
    },
    alternates: {
      canonical: '/farmhouses-in-gurgaon',
    },
  }
}

export default function GalleryLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}

