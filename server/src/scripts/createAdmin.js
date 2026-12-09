// npm run create-admin  → creates/updates the admin from .env
import { env } from '../config/env.js'
import { connectDB, disconnectDB } from '../config/db.js'
import { ensureAdmins } from './ensureAdmin.js'

await connectDB(env.DATABASE_URL)
try { if (!(await ensureAdmins())) process.exitCode = 1 }
catch (e) { console.error('❌', e.message); process.exitCode = 1 }
finally { await disconnectDB() }
