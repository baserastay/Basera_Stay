// Background worker on its own (npm run worker): use it with RUN_WORKER=false on the API servers, so sending emails or
// copying photos to Google Drive never competes with visitors. One is enough; more may run at the same time.
import { env } from './config/env.js'
import { connectDB, disconnectDB } from './config/db.js'
import { startBackground } from './background.js'
import { stopWorker } from './utils/jobs.js'
import { connectRedis, disconnectRedis } from './utils/redis.js'

for (;;) {
  try { await connectDB(env.DATABASE_URL); break }
  catch (e) { console.error('❌ PostgreSQL connection failed, retrying in 15s:', String(e?.message).split('\n')[0]); await new Promise(r => setTimeout(r, 15_000)) }
}
await connectRedis()
await startBackground({ worker: true })
console.log('🛠️  Background worker running')
const stop = async () => { await stopWorker(); await disconnectRedis(); await disconnectDB().catch(() => {}); process.exit(0) }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
process.on('unhandledRejection', err => console.error('Unhandled rejection:', err))
