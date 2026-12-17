// The live website address. Every canonical link, sitemap entry, social-share link and schema.org URL is built from it,
// so search engines always see one address for each page (https, no "www").
export const SITE_URL = 'https://baserastay.in'
export const SITE_NAME = "Basera Stay's"
export const abs = (path = '/') => (/^https?:\/\//.test(path) ? path : SITE_URL + (path.startsWith('/') ? path : '/' + path)).replace(/\/$/, '') || SITE_URL
// fallbacks when Admin → Send Us a Message leaves them empty (same as lib/contactInfo SITE_DEFAULTS)
export const DEFAULT_EMAIL = 'baserastay.business@gmail.com'
export const DEFAULT_INSTAGRAM = 'https://www.instagram.com/baserastay.in/'
