import './globals.css'
import './webfonts.css'
import { DEFAULT_OG } from '@/lib/og'
import './mobile.css'
import localFont from 'next/font/local'
import { ContentProvider } from '@/lib/useContent'
import { getInitialContent } from '@/lib/serverContent'
import PageFade from './components/PageFade'
import VisitTracker from './components/VisitTracker'
import StyledJsxRegistry from './StyledJsxRegistry'
import { textOf } from '@/lib/texts/groups'
import { SITE_URL, SITE_NAME, DEFAULT_EMAIL, DEFAULT_INSTAGRAM } from '@/lib/site'

const inter = localFont({
  src: '../public/fonts/customfont.woff2',
  variable: '--font-custom'
})

export async function generateMetadata() {
  const content = await getInitialContent()
  const t = (key: string) => textOf(content, key)
  return {
  metadataBase: new URL(SITE_URL), // relative links (canonical, share image) become https://baserastay.in/…
  title: t('site.seoTitle'),
  description: t('site.seoDescription'),
  keywords: t('site.seoKeywords'),
  applicationName: SITE_NAME,
  icons: {
    // the white "B" from the logo on green, readable at 16–48 px (Google search, browser tabs); the Apple icon shows the full logo
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-48.png', sizes: '48x48', type: 'image/png' },
      { url: '/icon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: t('site.seoOgTitle'),
    description: t('site.seoOgDescription'),
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_IN',
    url: '/',
    images: [DEFAULT_OG],
  },
  twitter: {
    card: 'summary_large_image',
    title: t('site.seoTwitterTitle'),
    description: t('site.seoTwitterDescription'),
    images: [DEFAULT_OG],
  },
  // every page sets its own canonical; this is the home page's
  alternates: { canonical: '/' },
  robots: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // website content is loaded here so every page renders with its data (no jumping on load)
  const initialContent = await getInitialContent()
  // same number the admin sets under "Send Us a Message" (first phone); the old fixed one is only a fallback
  const mainPhone = initialContent?.contact?.phones?.find(p => p?.number || p?.whatsapp)
  const telephone = (mainPhone?.number || (mainPhone?.whatsapp ? '+' + mainPhone.whatsapp : '') || '+91-9211255393').trim()
  const email = initialContent?.contact?.email?.trim() || DEFAULT_EMAIL
  const instagram = initialContent?.contact?.instagram?.trim() || DEFAULT_INSTAGRAM
  // Who we are, for Google and AI answer engines. Only facts that are true for the whole brand:
  // each property's own details (address, amenities, FAQs) are on its own page.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: SITE_NAME,
        alternateName: ['Basera', 'Basera Stays', 'BASERA Farmhouses'],
        url: SITE_URL,
        logo: `${SITE_URL}/icon-512.png`,
        image: `${SITE_URL}/og-image.jpg`,
        description: textOf(initialContent, 'site.seoDescription'),
        email,
        telephone,
        sameAs: [instagram].filter(u => /^https?:\/\//.test(u)),
        areaServed: [{ '@type': 'City', name: 'Gurugram', alternateName: 'Gurgaon' }],
        contactPoint: [{ '@type': 'ContactPoint', telephone, email, contactType: 'reservations', areaServed: 'IN', availableLanguage: ['en', 'hi'] }],
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        publisher: { '@id': `${SITE_URL}/#organization` },
        inLanguage: 'en-IN',
      },
    ],
  }

  return (
    <html lang="en">
      <head>
        {/* Google Tag Manager (GTM-T3MTWHLQ), on every page except the admin panel (staff visits are not counted).
            It loads Basera's own Google Analytics (G-Q0M3S2BGSY); G-1NZK6KW20J belongs to aravalifarm.com, don't add it here. The queue (dataLayer) starts at once, so the page view and every event are
            recorded; Google's scripts are fetched only after the page has loaded and is idle, or at the
            first tap/scroll, so they never slow down the first view (better LCP/INP). */}
        <script dangerouslySetInnerHTML={{ __html: "if(!/^\\/admin(\\/|$)/.test(location.pathname)){window.dataLayer=window.dataLayer||[];dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});var done=0,go=function(){if(done)return;done=1;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtm.js?id=GTM-T3MTWHLQ';document.head.appendChild(s)};['pointerdown','keydown','scroll','touchstart'].forEach(function(e){addEventListener(e,go,{once:true,passive:true})});addEventListener('load',function(){(window.requestIdleCallback||setTimeout)(go,{timeout:2500});setTimeout(go,3500)})}" }} />
        {/* web fonts are self-hosted (app/webfonts.css): no outside font CSS holds up the first paint */}
        {/* Site photos were removed: any picture that no longer exists is hidden instead of showing a broken icon */}
        <style dangerouslySetInnerHTML={{ __html: 'img[src=""],img:not([src]){display:none!important}' }} />
        <script
          dangerouslySetInnerHTML={{
            __html: `document.addEventListener('error',function(e){var t=e.target;if(t&&t.tagName==='IMG')t.style.setProperty('display','none','important')},true)`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      </head>
      <body className={inter.className}><StyledJsxRegistry><PageFade />{process.env.BACKEND_URL && <VisitTracker />}<ContentProvider initial={initialContent}>{children}</ContentProvider></StyledJsxRegistry>
        {/* AI chat button (ai-agent folder); it stays away from /admin, /pay and /guest-id by itself */}
        {process.env.AI_URL && <script src="/ai/widget.js" defer />}
      </body>
    </html>
  )
}
