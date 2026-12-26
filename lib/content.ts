import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import type { SiteContent, PropertyItem } from './types'
import { commonStrictRules } from './strictRules'

const FILE = path.join(process.cwd(), 'data', 'content.json')

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v))
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : d)
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : [])
const DATE = /^\d{4}-\d{2}-\d{2}$/

// photo link → alt text; only kept for photos the property still has
const altsOf = (v: unknown, images: string[]): Record<string, string> =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>)
    .filter(([src, alt]) => typeof alt === 'string' && alt.trim() && images.includes(src)).map(([src, alt]) => [src, (alt as string).trim().slice(0, 200)])) : {}

function normProperty(p: any): PropertyItem {
  return {
    ...p,
    id: str(p.id), title: str(p.title), location: str(p.location), price: str(p.price),
    bedrooms: num(p.bedrooms), bathrooms: num(p.bathrooms), beds: num(p.beds),
    images: strArr(p.images).filter(Boolean), imageAlts: altsOf(p.imageAlts, [...strArr(p.images), str(p.coverImage)]), description: str(p.description), amenities: strArr(p.amenities),
    faqs: Array.isArray(p.faqs) ? p.faqs.map((q: any) => ({ question: str(q?.question), answer: str(q?.answer) })) : [],
    cardTitle: str(p.cardTitle), cardLocation: str(p.cardLocation), cardPrice: str(p.cardPrice), coverImage: str(p.coverImage),
    bookedDates: Array.from(new Set(strArr(p.bookedDates).filter(d => DATE.test(d)))).sort(),
    houseRules: strArr(p.houseRules), strictRules: strArr(p.strictRules).filter(r => r.trim()), hidden: !!p.hidden, slug: str(p.slug).trim().toLowerCase(),
  }
}

/** Fill in any missing sections so old/partial files never crash the site */
/** links saved before the move from /Gallery (keeps ?type=…) */
const oldGallery = (l: string) => l.replace(/^\/gallery\/?(?=$|\?)/i, '/farmhouses-in-gurgaon')

export function normalize(c: any): SiteContent {
  const props = (Array.isArray(c?.properties) ? c.properties : []).map(normProperty)
  // ids must be unique across live + deleted properties
  const seen = new Set<string>()
  let next = Math.max(0, ...props.map((p: PropertyItem) => Number(p.id) || 0), ...(c?.trash ?? []).map((p: any) => Number(p?.id) || 0)) + 1
  const fixId = (p: PropertyItem) => { if (!p.id || seen.has(p.id)) p.id = String(next++); seen.add(p.id); return p }
  return {
    hero: { title: str(c?.hero?.title), buttonText: str(c?.hero?.buttonText, 'Explore Farmhouse'), buttonLink: oldGallery(str(c?.hero?.buttonLink, '/farmhouses-in-gurgaon')),
      slides: (c?.hero?.slides ?? []).filter((s: any) => s?.image).map((s: any) => ({ image: str(s.image), alt: str(s.alt) })) },
    trustedBy: { title: str(c?.trustedBy?.title), hidden: c?.trustedBy?.hidden === true, reels: (c?.trustedBy?.reels ?? []).filter((r: any) => r?.videoUrl || r?.image) },
    reviews: { title: str(c?.reviews?.title, 'What Our Guests Say'), hidden: c?.reviews?.hidden === true,
      items: (c?.reviews?.items ?? []).map((r: any) => ({ ...r, rating: Math.min(5, Math.max(1, num(r?.rating, 5))), photos: strArr(r?.photos), photoAlts: altsOf(r?.photoAlts, strArr(r?.photos)) })) },
    contact: { formTitle: 'Send Us a Message', formSubtitle: '', buttonText: 'Send Us a Message', successTitle: 'Message Sent Successfully!', successMessage: '', phones: [], ...(c?.contact ?? {}) },
    stayTypes: c?.stayTypes,
    texts: c?.texts ?? {},
    strictRules: commonStrictRules(c?.strictRules),
    properties: props.map(fixId),
    trash: (Array.isArray(c?.trash) ? c.trash : []).map(normProperty).map(fixId),
  }
}

export async function readContent(): Promise<SiteContent> {
  try {
    return normalize(JSON.parse(await fs.readFile(FILE, 'utf8')))
  } catch {
    // main file missing/corrupt → fall back to last good backup
    return normalize(JSON.parse(await fs.readFile(FILE + '.bak', 'utf8')))
  }
}
export async function writeContent(c: SiteContent) {
  try { await fs.copyFile(FILE, FILE + '.bak') } catch {}
  const tmp = `${FILE}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(normalize(c), null, 2))
  await fs.rename(tmp, FILE)
}

/* ------------------------------------------------------------------ */
/*  Admin authentication                                               */
/* ------------------------------------------------------------------ */
// Set these in .env.local (never commit that file):
//   ADMIN_USERS=email1|username1|password1;;email2|username2|password2
//   ADMIN_SECRET=<long random string>
// Each admin can log in with either their email or their username.
// (Legacy single-admin ADMIN_USERNAME / ADMIN_PASSWORD still works as a fallback.)
type AdminAccount = { ids: string[]; password: string }
const ADMIN_ACCOUNTS: AdminAccount[] = (() => {
  const list: AdminAccount[] = []
  for (const entry of (process.env.ADMIN_USERS || '').split(';;')) {
    const parts = entry.split('|').map(x => x.trim())
    if (parts.length < 2) continue
    const password = parts.pop() as string
    const ids = parts.filter(Boolean).map(x => x.toLowerCase())
    if (ids.length && password) list.push({ ids, password })
  }
  if (!list.length) list.push({ ids: [(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase()], password: process.env.ADMIN_PASSWORD || 'admin123' })
  return list
})()
export const ADMIN_USERNAME = ADMIN_ACCOUNTS[0].ids[0]
export const ADMIN_PASSWORD = ADMIN_ACCOUNTS[0].password
export const USING_DEFAULT_PASSWORD = !process.env.ADMIN_USERS && !process.env.ADMIN_PASSWORD
// The built-in defaults are for local development only. On a live server (NODE_ENV=production)
// login is refused until credentials and ADMIN_SECRET are set, otherwise anyone could log in
// with the well-known default password or forge a session with the well-known default secret.
export const AUTH_CONFIGURED = process.env.NODE_ENV !== 'production' || (!USING_DEFAULT_PASSWORD && !!process.env.ADMIN_SECRET)
// Secret includes the passwords, so changing any password logs everyone out
const SECRET = (process.env.ADMIN_SECRET || 'farmstay-dev-secret') + '|' + ADMIN_ACCOUNTS.map(a => a.password).join('|')
export const COOKIE = 'farmstay_admin'
export const SESSION_HOURS = 12

const sign = (v: string) => crypto.createHmac('sha256', SECRET).update(v).digest('hex')
const safeEqual = (a: string, b: string) => {
  // constant-time compare (hash first so lengths always match)
  const ha = crypto.createHash('sha256').update(a).digest()
  const hb = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(ha, hb)
}
export function checkCredentials(username: unknown, password: unknown) {
  if (!AUTH_CONFIGURED) return false
  if (typeof username !== 'string' || typeof password !== 'string') return false
  if (username.length > 100 || password.length > 200) return false
  const id = username.trim().toLowerCase()
  let ok = false
  for (const a of ADMIN_ACCOUNTS) {
    const userOk = a.ids.some(x => safeEqual(id, x))
    const passOk = safeEqual(password, a.password)
    if (userOk && passOk) ok = true
  }
  return ok
}
/** token = <expiry ms>.<hmac> */
export function sessionToken() {
  const exp = String(Date.now() + SESSION_HOURS * 3600_000)
  return `${exp}.${sign(exp)}`
}
export function isAdmin(req: Request) {
  if (!AUTH_CONFIGURED) return false
  const c = req.headers.get('cookie') || ''
  const m = c.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=(\\d+)\\.([a-f0-9]{64})'))
  if (!m) return false
  const [, exp, sig] = m
  if (Number(exp) < Date.now()) return false
  return safeEqual(sig, sign(exp))
}

/* Brute-force protection:
   - 5 wrong tries from one IP  → that IP locked for 15 minutes
   - 20 wrong tries from anyone → login locked for everyone for 15 minutes
     (the IP header can be faked, so this global limit is the real safety net) */
const LOCK_MS = 15 * 60_000
const LIMITS: Record<string, number> = { ip: 5, all: 20 }
const attempts = new Map<string, { n: number; first: number; until: number }>()
export const clientIp = (req: Request) =>
  (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local'
const bucket = (key: string) => {
  const now = Date.now(); let a = attempts.get(key)
  if (!a || (a.until && a.until < now) || (!a.until && now - a.first > LOCK_MS)) { a = { n: 0, first: now, until: 0 }; attempts.set(key, a) }
  return a
}
export function lockedFor(ip: string) {
  const now = Date.now()
  const w = ['ip:' + ip, 'all'].map(k => attempts.get(k)).map(a => (a && a.until > now ? a.until - now : 0))
  return Math.ceil(Math.max(...w) / 1000)
}
export function recordFail(ip: string) {
  const left: number[] = []
  for (const [key, max] of [['ip:' + ip, LIMITS.ip], ['all', LIMITS.all]] as const) {
    const a = bucket(key); a.n++
    if (a.n >= max) a.until = Date.now() + LOCK_MS
    left.push(max - a.n)
  }
  return Math.max(0, Math.min(...left))
}
export const clearFails = (ip: string) => { attempts.delete('ip:' + ip) }
