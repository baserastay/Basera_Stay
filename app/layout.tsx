import './globals.css'
import './mobile.css'
import localFont from 'next/font/local'
import { ContentProvider } from '@/lib/useContent'
import { getInitialContent } from '@/lib/serverContent'
import StyledJsxRegistry from './StyledJsxRegistry'

const inter = localFont({
  src: '../public/fonts/customfont.ttf',
  variable: '--font-custom'
})

export const metadata = {
  // base for social-share image links (same site address the canonical links already use)
  metadataBase: new URL('https://aravalifarm.com'),
  title: 'Luxury Farmhouse in Gurgaon | Private Pool & Party Venue | Basera',
  description: 'Book premium farmhouses in Gurgaon, Delhi NCR for pool parties, weddings, and weekend stays. Private, green, and luxurious spaces perfect for any occasion. Farmhouse for party in Gurgaon, farmhouse with pool, farmhouse for rent in Gurgaon.',
  keywords: 'farmhouse in gurgaon, farmhouse in delhi, farmhouse in delhi ncr, farmhouse for party in gurgaon, farmhouse for rent in gurgaon, farmhouse for wedding in gurgaon, farmhouse for birthday party in gurgaon, farmhouse with pool in gurgaon, luxury farmhouse in gurgaon, farmhouse near sohna road gurgaon, farmhouse near delhi for weekend stay, private farmhouse near delhi ncr, farmhouse for day outing in gurgaon, farmhouse for corporate party in gurgaon, farmhouse for family get-together in gurgaon, best farmhouse near gurgaon, affordable farmhouse in delhi ncr, farmhouse booking in gurgaon, pool party farmhouse near delhi, farmhouse for couples near delhi, weekend getaway farmhouse gurgaon, farmhouse with bbq setup, farmhouse with music system, luxury stays near gurgaon, farmhouse for photoshoot in gurgaon, farmhouse for picnic near delhi ncr, farmhouse on rent for one day, farmhouse with indoor games, private pool farmhouse in delhi ncr',
  icons: {
    // small dedicated icons (the old one was a 2.3 MB photo downloaded on every page)
    icon: [
      { url: '/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'Luxury Farmhouse in Gurgaon | Private Pool & Party Venue | Basera',
    description: 'Book premium farmhouses in Gurgaon, Delhi NCR for pool parties, weddings, and weekend stays. Private, green, and luxurious spaces perfect for any occasion.',
    type: 'website',
    url: 'https://aravalifarm.com',
  },
  twitter: {
    card: 'summary',
    title: 'Luxury Farmhouse in Gurgaon | Private Pool & Party Venue',
    description: 'Book premium farmhouses in Gurgaon, Delhi NCR for pool parties, weddings, and weekend stays.',
  },
  alternates: {
    canonical: 'https://aravalifarm.com',
  },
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
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': ['LodgingBusiness', 'EventVenue', 'Hotel'],
    name: 'Basera - Luxury Farmhouse in Gurgaon',
    description: 'Premium luxury farmhouse in Gurgaon, Delhi NCR with private pool, lush lawns, and modern amenities. Perfect for farmhouse for party in Gurgaon, farmhouse for wedding in Gurgaon, farmhouse for birthday party in Gurgaon, and weekend stays near Delhi.',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Aravali Farm',
      addressLocality: 'Gurgaon',
      addressRegion: 'Haryana',
      postalCode: '122001',
      addressCountry: 'IN'
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: '28.2918',
      longitude: '76.9234'
    },
    url: 'https://aravalifarm.com',
    telephone,
    priceRange: '₹₹',
    starRating: {
      '@type': 'Rating',
      ratingValue: '4.5',
      bestRating: '5'
    },
    amenityFeature: [
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Swimming Pool',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Air Conditioning',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'WiFi',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Parking',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'BBQ Area',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Bonfire',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Sound System',
        value: true
      },
      {
        '@type': 'LocationFeatureSpecification',
        name: 'Garden',
        value: true
      }
    ],
    servesCuisine: 'Indian',
    acceptsReservations: 'https://aravalifarm.com/contact',
    areaServed: {
      '@type': 'City',
      name: 'Gurgaon'
    },
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: '4.5',
      reviewCount: '50'
    }
  }

  return (
    <html lang="en">
      <head>
        {/* Google Fonts for Footer */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&family=Poppins:wght@200;300;400;500;600;700&family=Montserrat:wght@600;700;800&display=swap" rel="stylesheet" />
        {/* Google tag (gtag.js) */}
        <script
          async
          src="https://www.googletagmanager.com/gtag/js?id=G-1NZK6KW20J"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', 'G-1NZK6KW20J');
            `,
          }}
        />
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
      <body className={inter.className}><StyledJsxRegistry><ContentProvider initial={initialContent}>{children}</ContentProvider></StyledJsxRegistry></body>
    </html>
  )
}
