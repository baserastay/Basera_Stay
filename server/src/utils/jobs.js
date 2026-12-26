// Background work: a queue in PostgreSQL (table "jobs"), so nothing is lost when the server restarts and several copies of the
// API can share the work: each job is taken by exactly one of them. Run inside the API (default) or alone: `npm run worker`.
//   handle('name', fn)            what to do; fn(payload, { last: no further try }) → result (small JSON, no personal data: it stays in the table for a week)
//   enqueue('name', payload, …)   unique: at most one waiting and one running job with that key
import os from 'node:os'
import { query, newId, isDuplicate } from '../config/db.js'

const ME = `${os.hostname()}:${process.pid}`
const POLL_MS = 2000, BEAT_MS = 15_000, LOST_MS = 90_000, PARALLEL = 3
const handlers = new Map()
let on = false, timer = null, beat = null, busy = false, again = false
const running = new Map() // id → promise

/** onLost(payload): the server stopped in the middle of the job and it may not be repeated (retries: 0) */
export const handle = (type, fn, { retries = 3, backoffMs = 30_000 } = {}) => { handlers.set(type, { fn, retries, backoffMs }) }
/** true once this server uses the queue (server.js / worker.js); tests and scripts do the work directly */
export const queueOn = () => on
export const useQueue = () => { on = true }

export async function enqueue(type, payload = {}, { unique = null, delayMs = 0, join = false } = {}) {
  const h = handlers.get(type)
  if (!h) throw new Error(`Unknown job: ${type}`)
  // join: the same thing is being done right now → that job, instead of doing it once more afterwards
  const now = join && (await query(`SELECT id FROM jobs WHERE "uniqueKey" = $1 AND status = 'running'`, [unique])).rows[0]
  if (now) return now.id
  for (let i = 0; ; i++) {
    const { rows } = await query(`INSERT INTO jobs (id, type, payload, "uniqueKey", "maxAttempts", "runAt") VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 millisecond')
      ON CONFLICT ("uniqueKey") WHERE status = 'queued' DO NOTHING RETURNING id`, [newId(), type, JSON.stringify(payload), unique, h.retries + 1, delayMs])
    if (rows[0]) { if (!delayMs) setImmediate(work); return rows[0].id }
    const same = (await query(`SELECT id FROM jobs WHERE "uniqueKey" = $1 AND status = 'queued'`, [unique])).rows[0]
    if (same) return same.id
    if (i > 5) throw new Error(`Job ${type} could not be queued`) // it was taken in between: try again
  }
}
export const jobById = async id => (await query('SELECT status, result, error FROM jobs WHERE id = $1', [id])).rows[0] ?? null
/** Result of the last finished job of a kind */
export const lastResult = async type => (await query(`SELECT result FROM jobs WHERE type = $1 AND status = 'done' ORDER BY "finishedAt" DESC LIMIT 1`, [type])).rows[0]?.result ?? null
/** Waits for a job → { status, result, error }; status is still queued / running when it takes longer than `ms` */
export async function waitFor(id, ms) {
  for (const end = Date.now() + ms; ;) {
    const j = await jobById(id)
    if (!j || j.status === 'done' || j.status === 'failed' || Date.now() > end) return j ?? { status: 'failed', error: 'gone' }
    await new Promise(r => setTimeout(r, 150))
  }
}

// FOR UPDATE SKIP LOCKED: two servers never take the same job. Jobs with the same key never run side by side.
const TAKE = `UPDATE jobs SET status = 'running', attempts = attempts + 1, "lockedAt" = now(), "lockedBy" = $1 WHERE id = (
  SELECT id FROM jobs j WHERE status = 'queued' AND "runAt" <= now() AND type = ANY($2)
    AND ("uniqueKey" IS NULL OR NOT EXISTS (SELECT 1 FROM jobs r WHERE r.status = 'running' AND r."uniqueKey" = j."uniqueKey"))
  ORDER BY "runAt", "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`

async function run(job) {
  const h = handlers.get(job.type), mine = [job.id, ME, job.attempts]
  try {
    const result = await h.fn(job.payload, { last: job.attempts >= job.maxAttempts })
    await query(`UPDATE jobs SET status = 'done', result = $4, error = '', "finishedAt" = now() WHERE id = $1 AND "lockedBy" = $2 AND attempts = $3`, [...mine, JSON.stringify(result ?? null)])
  } catch (e) {
    const error = String(e?.message ?? e).slice(0, 500), retry = job.attempts < job.maxAttempts && !e?.final // final: trying again cannot help (e.g. a wrong key)
    console.error(`Job ${job.type} failed (${job.attempts} of ${job.maxAttempts}):`, error)
    if (!retry) return void await query(`UPDATE jobs SET status = 'failed', error = $4, "finishedAt" = now() WHERE id = $1 AND "lockedBy" = $2 AND attempts = $3`, [...mine, error])
    try { await query(`UPDATE jobs SET status = 'queued', error = $4, "runAt" = now() + $5 * interval '1 millisecond' WHERE id = $1 AND "lockedBy" = $2 AND attempts = $3`, [...mine, error, Math.max(h.backoffMs * 2 ** (job.attempts - 1), e?.waitMs ?? 0)]) }
    catch (x) { if (!isDuplicate(x)) throw x; await query(`UPDATE jobs SET status = 'failed', error = $4, "finishedAt" = now() WHERE id = $1 AND "lockedBy" = $2 AND attempts = $3`, [...mine, error]) } // a newer one is already waiting
  }
}

async function work() {
  if (!timer) return
  if (busy) { again = true; return }
  busy = true
  try {
    do {
      again = false
      while (timer && running.size < PARALLEL) {
        const job = (await query(TAKE, [ME, [...handlers.keys()]])).rows[0]
        if (!job) break
        const p = run(job).catch(e => console.error('Job result could not be saved:', e?.message ?? e)).finally(() => { running.delete(job.id); setImmediate(work) })
        running.set(job.id, p)
      }
    } while (again)
  } catch (e) { if (!/not connected/.test(e?.message)) console.error('Job queue:', e?.message ?? e) } finally { busy = false }
}

// A server that stopped in the middle: jobs that may be repeated wait again, the others (an email may already be out) are closed
async function rescue() {
  if (running.size) await query('UPDATE jobs SET "lockedAt" = now() WHERE id = ANY($1) AND "lockedBy" = $2', [[...running.keys()], ME])
  const lost = `status = 'running' AND "lockedAt" < now() - ${LOST_MS} * interval '1 millisecond'`
  await query(`UPDATE jobs SET status = 'failed', error = 'interrupted', "finishedAt" = now() WHERE ${lost} AND (attempts >= "maxAttempts" OR EXISTS (SELECT 1 FROM jobs w WHERE w.status = 'queued' AND w."uniqueKey" = jobs."uniqueKey"))`)
  await query(`UPDATE jobs SET status = 'queued', "runAt" = now() WHERE ${lost}`)
}

export function startWorker() {
  if (timer) return
  timer = setInterval(work, POLL_MS)
  beat = setInterval(() => rescue().catch(e => console.error('Job queue:', e?.message ?? e)), BEAT_MS)
  rescue().catch(() => {}).then(work)
}
/** Takes nothing new and waits (at most `ms`) for what is running */
export async function stopWorker(ms = 8000) {
  clearInterval(timer); clearInterval(beat); timer = beat = null
  await Promise.race([Promise.allSettled([...running.values()]), new Promise(r => setTimeout(r, ms).unref())])
}
export const removeOldJobs = () => query(`DELETE FROM jobs WHERE status IN ('done', 'failed') AND "finishedAt" < now() - interval '7 days'`)
