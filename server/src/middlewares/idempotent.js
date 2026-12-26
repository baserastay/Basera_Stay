// The same request sent twice (double click, bad connection, browser retry) is carried out once.
// The admin panel sends an "Idempotency-Key" with every POST and repeats it when it tries again; the second one gets the first one's answer.
// Use after authenticate: a key belongs to one user. Answers are stored encrypted (they contain guests' details) for 24 hours.
import crypto from 'node:crypto'
import { query } from '../config/db.js'
import { ApiError } from '../utils/ApiError.js'
import { open, seal } from '../utils/secretBox.js'

const KEY = /^[\w-]{8,100}$/, WAIT_MS = 15_000
export async function idempotent(req, res, next) {
  const key = req.get('idempotency-key')
  if (req.method !== 'POST' || !key || !req.user) return next()
  try {
    if (!KEY.test(key)) throw ApiError.badRequest('Invalid Idempotency-Key')
    const user = String(req.user._id), hash = crypto.createHash('sha256').update(`${req.originalUrl}\n${JSON.stringify(req.body ?? null)}`).digest('hex')
    const drop = () => query('DELETE FROM idempotency_keys WHERE "userId" = $1 AND key = $2 AND status IS NULL', [user, key])
    for (const end = Date.now() + WAIT_MS; ;) {
      if ((await query('INSERT INTO idempotency_keys ("userId", key, hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [user, key, hash])).rowCount) break
      const old = (await query('SELECT hash, status, answer FROM idempotency_keys WHERE "userId" = $1 AND key = $2', [user, key])).rows[0]
      if (old && old.hash !== hash) throw new ApiError(422, 'This Idempotency-Key was already used for something else')
      if (old?.status) return res.status(old.status).set('Idempotency-Replayed', 'true').json(JSON.parse(open(old.answer).toString('utf8')))
      if (old && Date.now() > end) throw ApiError.conflict('This was already sent and is still being worked on. Reload the page and check before you send it again.')
      if (old) await new Promise(r => setTimeout(r, 200))
    }
    // only what was carried out is remembered: after an error the same thing may be tried again
    const json = res.json.bind(res)
    res.json = body => {
      const saved = res.statusCode < 300 ? query('UPDATE idempotency_keys SET status = $3, answer = $4 WHERE "userId" = $1 AND key = $2', [user, key, res.statusCode, seal(JSON.stringify(body))]) : drop()
      saved.catch(e => console.error('Idempotency key could not be saved:', e?.message ?? e)).finally(() => json(body))
      return res
    }
    next()
  } catch (e) { next(e) }
}
export const removeOldKeys = () => query(`DELETE FROM idempotency_keys WHERE at < now() - interval '24 hours'`)
