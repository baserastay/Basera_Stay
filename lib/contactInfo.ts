'use client'
import { useContent } from './useContent'
import type { Phone } from './types'

// The built-in number is used ONLY when the admin has not set one (or content could not load)
const FALLBACK_DIGITS = '919211255393'
const FALLBACK_DISPLAY = '+91 92112 55393'

const intl = (raw?: string) => {
  const d = (raw ?? '').replace(/\D/g, '')
  return d.length === 10 ? '91' + d : d
}

/** Links for one admin-entered phone row. `whatsapp` is '' when the row has no WhatsApp number (never link to a bare https://wa.me/). */
export function phoneLinks(p?: Phone | null) {
  const wa = intl(p?.whatsapp)
  const call = intl(p?.number) || wa
  return {
    display: p?.number?.trim() || (wa ? '+' + wa : ''),
    tel: call ? '+' + call : '',
    whatsapp: wa ? `https://wa.me/${wa}` : '',
  }
}

// Main phone / WhatsApp number, taken from Admin → "Send Us a Message" (first number)
export function usePrimaryContact() {
  const c = useContent()?.contact
  const p = c?.phones?.find(x => intl(x?.number) || intl(x?.whatsapp))
  const l = phoneLinks(p)
  // the main WhatsApp link falls back to the phone number when no separate WhatsApp number was entered
  const wa = intl(p?.whatsapp) || intl(p?.number)
  return {
    display: l.display || FALLBACK_DISPLAY,
    tel: l.tel || '+' + FALLBACK_DIGITS,
    whatsapp: `https://wa.me/${wa || FALLBACK_DIGITS}`,
  }
}

// Footer / contact details the admin can change (Admin → "Send Us a Message"); these are used when a field is left empty
export const SITE_DEFAULTS = {
  email: 'baserastay.business@gmail.com',
  instagram: 'https://www.instagram.com/baserastay.in/',
  footerBrand: "Basera Stay's",
  copyright: "© 2027 www.baserastay.in — All rights reserved · Choudhary's Family",
}

export function useSiteDetails() {
  const c = useContent()?.contact
  const pick = (k: keyof typeof SITE_DEFAULTS) => c?.[k]?.trim() || SITE_DEFAULTS[k]
  return { email: pick('email'), instagram: pick('instagram'), footerBrand: pick('footerBrand'), copyright: pick('copyright') }
}

// Small texts around the website (Admin → Hero / Slideshow → "Small texts on the website"); used when left empty
export const TEXT_DEFAULTS = {
  scrollText: 'Scroll Down to explore',
  galleryTitle: 'Find your next stay',
  tagline: '1 BHK · 2 BHK · 3 BHK · 4 BHK',
  taglineNote: 'Pool in Every Farmhouse',
}
export function useSiteText() {
  const h = useContent()?.hero
  const pick = (k: keyof typeof TEXT_DEFAULTS) => h?.[k]?.trim() || TEXT_DEFAULTS[k]
  return { scrollText: pick('scrollText'), galleryTitle: pick('galleryTitle'), tagline: pick('tagline'), taglineNote: pick('taglineNote') }
}
