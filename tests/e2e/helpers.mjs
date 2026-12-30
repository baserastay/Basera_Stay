// Shared helpers for the browser tests (see run.mjs).
import { afterEach } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, firefox, webkit } from 'playwright-core'

export const BASE = process.env.E2E_BASE
export const API = process.env.E2E_API
export const ADMIN = { username: process.env.E2E_ADMIN_USER, password: process.env.E2E_ADMIN_PASS }
if (!BASE) throw new Error('Run these tests with: npm run test:e2e')

let browserPromise
const ENGINE = process.env.PW_BROWSER || 'chrome' // chrome | firefox | webkit
export const browser = () => (browserPromise ??= ENGINE !== 'chrome' ? { firefox, webkit }[ENGINE].launch() : chromium.launch({
  headless: true,
  ...(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: process.env.PW_CHANNEL || 'chrome' }),
}))
// Chrome can be gone while Playwright still waits for it: at most 10 seconds (run.mjs ends the finished test process)
export const closeBrowser = async () => { if (browserPromise) await Promise.race([(await browserPromise).close(), new Promise(r => setTimeout(r, 10_000))]); browserPromise = undefined }

export const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
export const DESKTOP = { viewport: { width: 1366, height: 768 } }

// A test that fails leaves a screenshot of every open page in test-results/, and on its second try (E2E_TRACE) a trace:
// npx playwright show-trace test-results/<name>.zip
const open = new Set()
afterEach(async t => {
  const name = `${path.basename(process.argv[1] ?? 'test', '.test.mjs')}-${t.name}`.replace(/[^\w]+/g, '-').slice(0, 100)
  let n = 0
  for (const ctx of open) {
    open.delete(ctx)
    if (t.passed) { if (process.env.E2E_TRACE) await ctx.tracing.stop().catch(() => {}); continue }
    fs.mkdirSync('test-results', { recursive: true }); n++
    for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: `test-results/${name}-${n}-${i + 1}.png`, timeout: 5000 }).catch(() => {})
    if (process.env.E2E_TRACE) await ctx.tracing.stop({ path: `test-results/${name}-${n}.zip` }).catch(() => {})
  }
})

/** New isolated browser context + page. Nothing ever leaves localhost: external requests are blocked
 *  (the email service is answered locally: opts.email = 'ok' | 'fail'). Collects page errors in page.errors. */
export async function newPage(opts = {}) {
  const { email = 'ok', ...ctxOpts } = opts
  if (ENGINE === 'firefox') delete ctxOpts.isMobile // Firefox knows only the size and the touch screen
  const ctx = await (await browser()).newContext({ ...DESKTOP, ...ctxOpts })
  open.add(ctx); ctx.on('close', () => open.delete(ctx))
  if (process.env.E2E_TRACE) await ctx.tracing.start({ screenshots: true, snapshots: true })
  await ctx.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u.href), route => {
    const url = route.request().url()
    if (url.includes('web3forms.com')) {
      ctx.emailCalls = (ctx.emailCalls || 0) + 1
      return email === 'ok' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok' }) }) : route.abort()
    }
    return route.abort()
  })
  const page = await ctx.newPage()
  page.errors = []
  page.on('pageerror', e => page.errors.push(String(e.message || e)))
  return page
}

/** Admin API session (cookie) for setting up / checking data without the UI */
export async function adminApi() {
  const r = await fetch(`${API}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ADMIN) })
  if (!r.ok) throw new Error(`admin login failed: ${r.status} ${await r.text()}`)
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const call = async (method, url, body) => {
    const res = await fetch(API + url, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let json; try { json = JSON.parse(text) } catch { json = text }
    return { status: res.status, body: json }
  }
  return {
    cookie,
    get: u => call('GET', u), post: (u, b) => call('POST', u, b), put: (u, b) => call('PUT', u, b), patch: (u, b) => call('PATCH', u, b), del: u => call('DELETE', u),
    content: async () => (await call('GET', '/api/content')).body,
    /** change the site content through the same full save the admin panel uses */
    async saveContent(change) {
      const c = (await call('GET', '/api/content')).body
      change(c)
      const r = await call('PUT', '/api/content', c)
      if (r.status !== 200) throw new Error(`save failed: ${r.status} ${JSON.stringify(r.body)}`)
      return r.body
    },
    enquiries: async (search = '') => (await call('GET', `/api/v1/admin/enquiries?limit=100&search=${encodeURIComponent(search)}`)).body.data,
  }
}

/** Log in through the admin UI and wait for the panel */
export async function uiLogin(page) {
  await page.goto(`${BASE}/admin`)
  await page.locator('input[type="password"]').waitFor()
  await page.locator('#adm-user').fill(ADMIN.username)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.locator('form button[type="submit"]').click()
  await page.getByRole('button', { name: /log ?out/i }).first().waitFor({ timeout: 30_000 })
}

export const publicContent = async () => (await fetch(`${BASE}/api/content`, { cache: 'no-store' })).json()
export const uniq = (p = 'e2e') => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
export const isoDay = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
