// Site-wide content that is not a property: hero slideshow, "Trusted by" videos, guest reviews, contact form texts.
// Stored as ONE row (key: 'site') in the PostgreSQL table "settings"; each section is a JSONB column.

// Section defaults: stored values are laid over these, so a field missing in the database reads as its default
export const SECTION_DEFAULTS = {
  hero: { title: '', buttonText: 'Explore Farmhouse', buttonLink: '/farmhouses-in-gurgaon', scrollText: '', galleryTitle: '', tagline: '', taglineNote: '', slides: [] },
  trustedBy: { title: '', hidden: false, reels: [] },
  reviews: { title: 'What Our Guests Say', items: [] },
  texts: {},
  contact: {
    formTitle: 'Send Us a Message', formSubtitle: '', buttonText: 'Send Us a Message', successTitle: 'Message Sent Successfully!', successMessage: '',
    phones: [], email: '', instagram: '', footerBrand: '', copyright: '',
    aboutTitle: '', aboutText: '', propertiesHeading: '', propertiesList: '', unitSuffix: '', cancelTitle: '', cancelText: '', cancelHeading: '', notesTitle: '', notesText: '', codePrefix: '', codeLabel: '',
  },
}
export const SECTIONS = ['hero', 'trustedBy', 'reviews', 'contact', 'stayTypes', 'texts', 'strictRules']

export function toSettings(row) {
  const s = { ...row }
  for (const k of Object.keys(SECTION_DEFAULTS)) s[k] = { ...SECTION_DEFAULTS[k], ...(row[k] ?? {}) }
  if (s.stayTypes === null) delete s.stayTypes
  Object.defineProperty(s, 'toJSON', {
    enumerable: false,
    // strictRules is admin only: read it from the object itself, never from its JSON
    value() { const { key, propertySeq, strictRules, ...rest } = this; return rest },
  })
  return s
}
