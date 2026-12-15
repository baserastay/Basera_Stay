import { Metadata } from 'next'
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
      type: 'website',
      url: 'https://aravalifarm.com/Gallery',
    },
    alternates: {
      canonical: 'https://aravalifarm.com/Gallery',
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

