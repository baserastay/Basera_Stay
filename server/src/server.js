import { env } from './config/env.js'
import { connectDB, disconnectDB } from './config/db.js'
import { createApp } from './app.js'
import { scheduleMediaCleanup } from './utils/mediaCleanup.js'
import { s3Enabled } from './utils/propertyStorage.js'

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
  connectWithRetry().then(async () => {
    await import('./utils/propertyCode.js').then(m => m.migratePropertyCodes()).catch(e => console.error('Property code update failed:', e?.message ?? e))
    if (!s3Enabled()) return
    console.log(`🪣 Property photos are stored on S3 (${env.s3.mode === 'shared' ? `bucket ${env.s3.bucket}` : `one bucket per property: ${env.s3.bucketPrefix}-property-<id>`}, ${env.s3.region})`)
    scheduleMediaCleanup() // once at start, then daily: removes photos uploaded but never saved
    setInterval(scheduleMediaCleanup, 24 * 60 * 60 * 1000).unref()
  })

  // Graceful shutdown: finish open requests, then close the DB
  const shutdown = sig => {
    console.log(`${sig} received, shutting down…`)
    server.close(async () => { await disconnectDB().catch(() => {}); process.exit(0) })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('unhandledRejection', err => console.error('Unhandled rejection:', err))
}

start()
