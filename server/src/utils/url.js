import { z } from './zod.js'

// A link the website may put in href/src: a path on this site ("/x", not "//host") or an http(s) URL.
// Blocks javascript:, data:, vbscript: … and protocol-relative links.
// (browsers drop tabs/newlines inside a URL, so "/\t/host" would become "//host": no control characters, spaces or backslashes at all)
export const isSafeUrl = v => !/[\u0000-\u0020\\]/.test(v) && (/^\/(?!\/)/.test(v) || /^https?:\/\//i.test(v))
const MSG = 'URL must start with / or https://'

// Photo / video / logo link (only ever used as src): a site path or an http(s) URL. Older content may hold
// paths without the leading slash ("Images/x.png"), so those stay allowed; any other scheme
// (javascript:, data:, …) and protocol-relative links are refused. Browsers ignore tabs/newlines inside
// a scheme, so they are removed before checking.
export const isSafeMediaUrl = v => { const c = v.replace(/[\u0000-\u0020]/g, ''); return /^https?:\/\//i.test(c) || (!/^[a-z][a-z0-9+.-]*:/i.test(c) && !/^[/\\]{2}/.test(c)) }
export const mediaUrl = z.string().trim().max(1000).refine(v => v === '' || isSafeMediaUrl(v), MSG)
export const requiredMediaUrl = z.string().trim().min(1).max(1000).refine(isSafeMediaUrl, MSG)
// Button link: safe; an emptied field falls back to the default
export const linkUrl = d => z.preprocess(v => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().max(500).refine(isSafeUrl, MSG).default(d))

// Search boxes: control characters (NUL etc.) can't be part of a MongoDB regex
export const searchText = z.string().max(100).transform(s => s.replace(/[\u0000-\u001f\u007f]/g, '').trim()).optional()
