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

// Contact page "About Our Properties" + cancellation policy (Admin → Contact); used when a box is left empty
export const CONTACT_PAGE_DEFAULTS = {
  aboutTitle: 'About Our Properties',
  aboutText: 'Basera Stays operates through a network of owned, leased, managed, and partner-associated properties under a unified hospitality brand.\nEvery property under Basera Stays is completely managed by the Basera team. There are no third-party vendors involved.',
  propertiesHeading: 'The following properties are associated with Basera Stays:',
  propertiesList: 'Aravali Farm\nRaj Residency (Standard, Deluxe, Super Deluxe)\nHotel ShivAura (Deluxe, Super Deluxe)\nHero Farm\nAravali Farm Noida',
  unitSuffix: "A Unit of Basera Stay's",
  cancelTitle: 'Free Cancellation',
  cancelText: 'Guests will receive a 100% refund on full Payment',
  cancelHeading: 'Cancellation Policy',
  notesTitle: 'Important Notes',
  notesText: 'After receiving your query, we will call you to take confirmation. Once the token amount is received, we will share an official booking confirmation with all the details through our official email ID: {email}.',
  codePrefix: 'BAS',
  codeLabel: 'Property Code',
}

export function useContactPageTexts() {
  const c = useContent()?.contact
  const pick = (k: keyof typeof CONTACT_PAGE_DEFAULTS) => c?.[k]?.trim() || CONTACT_PAGE_DEFAULTS[k]
  const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean)
  return {
    aboutTitle: pick('aboutTitle'),
    aboutParagraphs: lines(pick('aboutText')),
    propertiesHeading: pick('propertiesHeading'),
    // one property per line; room types optional in brackets: "Raj Residency (Standard, Deluxe)"
    properties: lines(pick('propertiesList')).map(l => {
      const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(l)
      return m ? { name: m[1], rooms: m[2].trim() } : { name: l, rooms: '' }
    }),
    unitSuffix: pick('unitSuffix'),
    cancelTitle: pick('cancelTitle'),
    cancelText: pick('cancelText'),
    cancelHeading: pick('cancelHeading'),
    notesTitle: pick('notesTitle'),
    notesText: pick('notesText'),
    codeLabel: pick('codeLabel'),
    code: (p: { id: string | number; code?: string }) => codeOfProperty(p, pick('codePrefix')),
  }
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

/** Property code shown to guests and in admin: id 1 → BAS001, id 12 → BAS012 (unique because ids are never reused) */
export const propertyCode = (id: string | number, prefix = CONTACT_PAGE_DEFAULTS.codePrefix) => `${prefix.toUpperCase()}${String(id).padStart(3, '0')}`
/** Code of a property: its own code if the admin set one, else automatic (prefix + id). Same rule as the server. */
export const codeOfProperty = (p: { id: string | number; code?: string }, prefix?: string) =>
  p.code?.trim() ? p.code.trim().toUpperCase() : propertyCode(p.id, prefix?.trim().toUpperCase() || undefined)
/** Name of the first other property already using this code, or '' */
export function codeTakenBy(code: string, self: { id: string }, all: { id: string; code?: string; title?: string; cardTitle?: string }[], prefix?: string) {
  const c = code.trim().toUpperCase()
  const other = c ? all.find(p => p.id !== self.id && codeOfProperty(p, prefix) === c) : undefined
  return other ? (other.title || other.cardTitle || `property #${other.id}`) : ''
}
