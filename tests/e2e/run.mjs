// End-to-end regression tests:  npm run test:e2e
//
// Starts a throwaway copy of the whole site — in-memory MongoDB, the API (server/) and the Next.js
// website — seeds it with a few properties, runs every tests/e2e/*.test.mjs in a real browser, then
// stops everything. It never touches the real database, server/.env or public/uploads.
//
// Needs Google Chrome installed (or set PW_CHANNEL=msedge / PW_EXECUTABLE=/path/to/chromium).
// Options:  E2E_WEB_PORT / E2E_API_PORT / E2E_MONGO_PORT   ·   E2E_KEEP=1 keeps the servers running afterwards
//           node tests/e2e/run.mjs admin      → only test files whose name contains "admin"
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SERVER = path.join(ROOT, 'server')
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 4310)
const API_PORT = Number(process.env.E2E_API_PORT || 5310)
const MONGO_PORT = Number(process.env.E2E_MONGO_PORT || 27310)
const DIST = '.next-e2e'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'farmstay-e2e-'))
const tsconfigPath = path.join(ROOT, 'tsconfig.json')
const tsconfigBefore = fs.readFileSync(tsconfigPath, 'utf8') // `next dev` with another distDir edits it; put it back afterwards
const children = []
let mongo

export const ADMIN = { username: 'admin', password: 'E2eAdmin2026x', email: 'e2e-admin@example.test' }

function run(cmd, args, opts, { waitFor, name }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(child)
    const log = fs.createWriteStream(path.join(tmp, `${name}.log`))
    let out = ''
    const onData = d => { log.write(d); out += d; if (waitFor && waitFor.test(out)) resolve(child) }
    child.stdout.on('data', onData); child.stderr.on('data', onData)
    child.on('exit', code => (waitFor ? reject(new Error(`${name} stopped early (code ${code}):\n${out.slice(-2000)}`)) : code ? reject(new Error(`${name} failed (code ${code}):\n${out.slice(-2000)}`)) : resolve(child)))
    if (waitFor) setTimeout(() => reject(new Error(`${name} did not start in time:\n${out.slice(-2000)}`)), 120_000).unref()
  })
}

// Small, fully local data set (photos that ship with the site; no external links)
function fixture() {
  const G = '/Images/FarmStay/Gurgaon farm/', N = '/Images/FarmStay/Noida Farm/'
  const prop = (id, title, location, images, extra = {}) => ({
    id, title, location, price: '₹10,000', bedrooms: 3, bathrooms: 2, images,
    description: `${title}. A private stay with a pool, lawn and bonfire area, ideal for families and groups.`,
    amenities: ['Swimming Pool', 'Bonfire', 'Parking'], faqs: [{ question: 'Is food available?', answer: 'Yes, on request.' }],
    cardTitle: title, cardLocation: location, cardPrice: '₹10,000 / night', coverImage: images[0],
    propertyType: 'Farmhouse', guests: '10-15 Guests', showPool: true, poolLabel: 'Swimming Pool',
    houseRules: ['No loud music after 10 PM'], mapQuery: location, bookedDates: [], hidden: false, ...extra,
  })
  return {
    hero: { title: 'Private farmhouses for your next getaway', buttonText: 'Explore Farmhouse', buttonLink: '/Gallery', slides: [{ image: G + 'Pool-1.png', alt: 'Pool' }, { image: G + 'Graden-1.png', alt: 'Garden' }] },
    trustedBy: { title: 'Trusted by guests', reels: [] },
    reviews: { title: 'What Our Guests Say', items: [{ id: 1, source: 'Google', reviewer: 'E2E Guest', reviewText: 'Lovely stay, great pool.', image: '', rating: 5, photos: [] }] },
    contact: { formTitle: 'Send Us a Message', formSubtitle: '', buttonText: 'Send Us a Message', successTitle: 'Message Sent Successfully!', successMessage: '', phones: [{ number: '+91 90000 00001', whatsapp: '919000000001' }] },
    properties: [
      prop('1', 'E2E Pool Farmhouse Gurgaon', 'Manesar, Gurgaon', [G + 'Pool-1.png', G + 'Pool-2.png', G + 'Graden-1.png']),
      prop('2', 'E2E Garden Farmhouse Noida', 'Sector 135, Noida', [N + 'Garden_1.png', N + 'pool.png', N + 'Entrance.png']),
      prop('3', 'E2E City Hotel', 'Sohna Road, Gurgaon', [G + 'Room_1.png', G + 'Room_2.png'], { propertyType: 'Hotel', showPool: false }),
    ],
    trash: [],
  }
}

async function stop() {
  for (const c of children) { try { c.kill('SIGTERM') } catch {} }
  await new Promise(r => setTimeout(r, 800))
  for (const c of children) { try { c.kill('SIGKILL') } catch {} }
  try { await mongo?.stop() } catch {}
  try { fs.writeFileSync(tsconfigPath, tsconfigBefore) } catch {}
  try { fs.rmSync(path.join(ROOT, DIST), { recursive: true, force: true }) } catch {}
}

let code = 1
try {
  const require = createRequire(path.join(SERVER, 'package.json'))
  const { MongoMemoryReplSet } = require('mongodb-memory-server')
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ port: MONGO_PORT }] })
  fs.mkdirSync(path.join(tmp, 'uploads'))
  fs.writeFileSync(path.join(tmp, 'content.json'), JSON.stringify(fixture()))

  // Only these variables reach the API: nothing from server/.env is loaded
  const apiEnv = {
    PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', PORT: String(API_PORT), HOST: '127.0.0.1',
    MONGODB_URI: mongo.getUri('farmstay_e2e'), JWT_SECRET: 'e2e-only-secret-0123456789-0123456789-0123456789', JWT_EXPIRES_IN: '12h',
    COOKIE_NAME: 'fs_token', CORS_ORIGINS: `http://localhost:${WEB_PORT}`, UPLOAD_DIR: path.join(tmp, 'uploads'), MAX_UPLOAD_MB: '5',
    ADMIN_EMAIL: ADMIN.email, ADMIN_USERNAME: ADMIN.username, ADMIN_PASSWORD: ADMIN.password, ADMIN_NAME: 'E2E Admin',
  }
  await run(process.execPath, ['src/scripts/seed.js', `--file=${path.join(tmp, 'content.json')}`], { cwd: SERVER, env: apiEnv }, { name: 'seed' })
  await run(process.execPath, ['src/server.js'], { cwd: SERVER, env: apiEnv }, { name: 'api', waitFor: /MongoDB connected/ })
  await run(process.execPath, [path.join(ROOT, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(WEB_PORT)],
    { cwd: ROOT, env: { ...process.env, BACKEND_URL: `http://127.0.0.1:${API_PORT}`, NEXT_DIST_DIR: DIST, NEXT_TELEMETRY_DISABLED: '1' } },
    { name: 'web', waitFor: /Ready in/ })

  const base = `http://localhost:${WEB_PORT}`
  // compile the pages once so the first test doesn't time out
  for (const p of ['/', '/Gallery', '/contact', '/property/1', '/admin']) await fetch(base + p).catch(() => {})

  const only = process.argv[2]
  const files = fs.readdirSync(path.join(ROOT, 'tests/e2e')).filter(f => f.endsWith('.test.mjs') && (!only || f.includes(only))).map(f => path.join('tests/e2e', f))
  const test = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    cwd: ROOT, stdio: 'inherit',
    env: { ...process.env, E2E_BASE: base, E2E_API: `http://127.0.0.1:${API_PORT}`, E2E_ADMIN_USER: ADMIN.username, E2E_ADMIN_PASS: ADMIN.password, E2E_TMP: tmp },
  })
  code = await new Promise(r => test.on('exit', c => r(c ?? 1)))
  if (process.env.E2E_KEEP) { console.log(`\nServers kept running: ${base} (admin: ${ADMIN.username} / ${ADMIN.password}). Ctrl+C to stop.`); await new Promise(r => process.on('SIGINT', r)) }
} catch (e) {
  console.error('❌ e2e setup failed:', e.message)
} finally {
  await stop()
  console.log(`logs: ${tmp}`)
}
process.exit(code)
