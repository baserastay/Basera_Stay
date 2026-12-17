import type { Metadata } from 'next'
import { DEFAULT_OG, OG_SITE } from '@/lib/og'
import { getInitialContent } from '@/lib/serverContent'
import { textOf } from '@/lib/texts/groups'

// The contact page has its own title (editable in Admin → Website Texts → SEO), not the home page's
export async function generateMetadata(): Promise<Metadata> {
  const c = await getInitialContent()
  return {
    title: textOf(c, 'seo.contactTitle'),
    description: textOf(c, 'seo.contactDescription'),
    alternates: { canonical: '/contact' },
    openGraph: { title: textOf(c, 'seo.contactOgTitle'), description: textOf(c, 'seo.contactDescription'), url: '/contact', ...OG_SITE, images: [DEFAULT_OG] },
  }
}

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children
}
