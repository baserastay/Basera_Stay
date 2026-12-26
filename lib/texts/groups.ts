// All text groups + lookup. No 'use client': server code (page metadata) can import textOf from here.
import type { SiteContent } from '../types'
import { fill, type TextGroup } from './registry'
import { contactTexts } from './contact'
import { propertyTexts } from './property'
import { galleryTexts } from './gallery'
import { seoTexts } from './seo'
import { siteTexts } from './site'
import { reviewsTexts } from './reviews'
import { guestsTexts } from './guests'
import { exploreTexts } from './explore'

export const GROUPS: TextGroup[] = [
  siteTexts, galleryTexts, propertyTexts, contactTexts, reviewsTexts, guestsTexts, exploreTexts, seoTexts,
]

const DEFAULTS: Record<string, string> = Object.fromEntries(GROUPS.flatMap(g => g.items.map(i => [i.key, i.default])))

/** saved instead of a text the admin switched off (an empty value means: back to the built-in default) */
export const HIDE = '[hide]'

/** text for key: admin value if set, else built-in default */
export function textOf(content: Pick<SiteContent, 'texts'> | null | undefined, key: string, vars?: Record<string, string | number>) {
  const v = content?.texts?.[key]
  if (v === HIDE) return ''
  const s = (typeof v === 'string' && v.trim()) ? v : (DEFAULTS[key] ?? key)
  return fill(s, vars)
}
