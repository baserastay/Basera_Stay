import { env } from './config/env.js'
import { connectDB, disconnectDB } from './config/db.js'
import { createApp } from './app.js'
import { startBackground } from './background.js'
import { stopWorker } from './utils/jobs.js'
import { connectRedis, disconnectRedis } from './utils/redis.js'

// Keep trying to reach PostgreSQL (not started yet, network down) instead of crashing.
// Until it connects, API calls get a clear 503 "database not reachable" answer.
async function connectWithRetry() {
  for (let attempt = 1; ; attempt++) {
    try { await connectDB(env.DATABASE_URL); return }
    catch (err) {
      const hint = /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|does not exist|password authentication/i.test(String(err?.message))
        ? ' (Is PostgreSQL running? Is DATABASE_URL in server/.env right?)' : ''
      console.error(`❌ PostgreSQL connection failed (attempt ${attempt}): ${String(err?.message).split('\n')[0]}${hint} — retrying in 15s`)
      await new Promise(r => setTimeout(r, 15_000))
    }
  }
}

function start() {
  const server = createApp().listen(env.PORT, ...(env.HOST ? [env.HOST] : []), () => console.log(`🚀 API running on http://${env.HOST || 'localhost'}:${env.PORT} (${env.NODE_ENV})`))
  server.on('error', err => { console.error(err.code === 'EADDRINUSE' ? `❌ Port ${env.PORT} is already in use. Stop the other server or change PORT in .env` : err); process.exit(1) })
  connectRedis()
  connectWithRetry().then(() => startBackground()).catch(e => console.error('Background work could not start:', e))

  // Graceful shutdown: finish open requests and running jobs, then close the DB
  const shutdown = sig => {
    console.log(`${sig} received, shutting down…`)
    const jobs = stopWorker()
    server.close(async () => { await jobs; await disconnectRedis(); await disconnectDB().catch(() => {}); process.exit(0) })
    server.closeIdleConnections()
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('unhandledRejection', err => console.error('Unhandled rejection:', err))
}

start()
