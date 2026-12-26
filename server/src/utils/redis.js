// Redis (optional, REDIS_URL): shared by all running copies of the API. Used for cached public answers and for counting
// requests (rate limits, wrong passwords). Without REDIS_URL, or while Redis is down, everything works from the database / this
// process's memory: Redis is never needed to answer a request. Only public website data is ever cached, no personal data.
import { createClient } from 'redis'
import { env } from '../config/env.js'
import { breaker } from './breaker.js'

const P = env.REDIS_PREFIX, VERSION = `${P}content-version`
let client = null, dirty = false
const COMMAND_MS = 500
const guard = breaker('Redis', { fails: 3, coolMs: 5000, counts: () => true }) // hanging: do not make every visitor wait half a second

export async function connectRedis(url = env.REDIS_URL) {
  if (!url || client) return
  client = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 3000, reconnectStrategy: n => Math.min(200 * 2 ** n, 10_000) } })
  let said = ''
  client.on('error', e => { const m = e?.code ?? e?.message; if (m !== said) console.error('Redis is not reachable, working without it:', said = m) })
  client.on('ready', () => { said = ''; console.log('✅ Redis connected') })
  await Promise.race([client.connect().catch(() => {}), new Promise(r => setTimeout(r, 3000).unref())]) // it keeps trying in the background
}
export async function disconnectRedis() { const c = client; client = null; dirty = false; if (c?.isReady) await c.close().catch(() => {}); else c?.destroy?.() }
export const redisState = () => (!env.REDIS_URL && !client ? 'off' : client?.isReady ? 'up' : 'down')

/** Runs one command, or throws within half a second (callers have another way) */
export async function command(fn) {
  if (!client?.isReady) throw new Error('Redis is not connected')
  return guard(async () => {
    let timer
    try { return await Promise.race([fn(client), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Redis did not answer in time')), COMMAND_MS) })]) } finally { clearTimeout(timer) }
  })
}

// Every cached answer belongs to a version number. A change raises it, so nothing older is ever read again,
// not even an answer that was being prepared while the change was saved.
const loading = new Map()
/** The answer of load(), kept for `seconds`. load must return plain JSON data that everybody may see. */
export async function cached(name, seconds, load) {
  if (!client?.isReady) return load()
  let key
  try {
    if (dirty) await dropCache()
    if (dirty) return load()
    key = `${P}cache:${(await command(c => c.get(VERSION))) ?? 0}:${name}`
    const hit = await command(c => c.get(key))
    if (hit) return JSON.parse(hit)
  } catch { return load() }
  if (!loading.has(key)) loading.set(key, (async () => {
    const data = await load()
    command(c => c.set(key, JSON.stringify(data), { EX: seconds })).catch(() => {})
    return data
  })().finally(() => loading.delete(key)))
  return loading.get(key)
}
/** After a change of anything the website shows. Not reached: done before the cache is used again. */
export async function dropCache() {
  if (!client) return
  try { await command(c => c.incr(VERSION)); dirty = false } catch { dirty = true }
}

/** +1 for a key that is forgotten after `ms` → { n, ms: time left }. Throws when Redis is not reachable. */
const COUNT = "local n=redis.call('INCR',KEYS[1]) local t=redis.call('PTTL',KEYS[1]) if t<0 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) t=tonumber(ARGV[1]) end return {n,t}"
export async function countUp(key, ms) {
  const [n, left] = await command(c => c.eval(COUNT, { keys: [P + key], arguments: [String(ms)] }))
  return { n: Number(n), ms: Number(left) }
}
export const countDown = key => command(async c => { if ((await c.decr(P + key)) < 0) await c.del(P + key) })
export const forget = key => command(c => c.del(P + key))
export const peek = async key => command(async c => { const n = await c.get(P + key); return n === null ? null : { n: Number(n), ms: Number(await c.pTTL(P + key)) } })
export const putCount = (key, n, ms) => command(c => c.set(P + key, String(n), { PX: ms }))
