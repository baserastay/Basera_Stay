import type { MetadataRoute } from 'next'
import { SITE_NAME } from '@/lib/site'

// /manifest.webmanifest — name and icons used by Android "Add to Home screen" and by browsers
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} – Private Pool Farmhouses in Gurgaon`,
    short_name: 'Basera',
    description: 'Private pool farmhouses in Gurgaon & Noida for stays and parties.',
    start_url: '/',
    display: 'browser',
    background_color: '#ffffff',
    theme_color: '#1f3d2b',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
