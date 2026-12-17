// Open Graph / share-preview images (WhatsApp, Facebook, LinkedIn, X…). All are 1200×630 JPEGs,
// small enough for WhatsApp (it skips previews over ~600 KB).
import type { PropertyItem } from './types'
import { propertyPath } from './urls'
import { SITE_NAME } from './site'

export const OG_W = 1200
export const OG_H = 630

/** The site-wide share image (public/og-image.jpg) */
export const DEFAULT_OG = { url: '/og-image.jpg', width: OG_W, height: OG_H, alt: "Private pool at a Basera Stay's farmhouse in Gurgaon", type: 'image/jpeg' }

/** A property's own share image: its cover photo, cropped to 1200×630 by /og/<slug>.jpg */
export function propertyOg(p: PropertyItem, all: PropertyItem[], alt: string) {
  const slug = propertyPath(p, all).split('/').pop()
  return { url: `/og/${slug}.jpg`, width: OG_W, height: OG_H, alt, type: 'image/jpeg' }
}

/** A page's own openGraph replaces the site-wide one, so every page repeats these */
export const OG_SITE = { siteName: SITE_NAME, locale: 'en_IN', type: 'website' as const }
