// npm run seed  → imports the existing website content (../data/content.json) into PostgreSQL
//                  and creates the admin account. Safe to run again: it overwrites content from the file.
// npm run seed -- --file=path/to/content.json   ·   npm run seed -- --force  (overwrite existing data)
import fs from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env.js'
import { connectDB, disconnectDB } from '../config/db.js'
import { contentBody } from '../modules/legacy/legacy.validation.js'
import { legacyService } from '../modules/legacy/legacy.service.js'
import { ensureAdmins } from './ensureAdmin.js'

const arg = process.argv.find(a => a.startsWith('--file='))
const file = path.resolve(process.cwd(), arg ? arg.slice(7) : '../data/content.json')

await connectDB(env.DATABASE_URL)
try {
  const raw = JSON.parse(await fs.readFile(file, 'utf8'))
  const parsed = contentBody.safeParse(raw)
  if (!parsed.success) throw new Error('content.json is invalid: ' + parsed.error.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; '))
  const { propertyRepository } = await import('../modules/properties/property.repository.js')
  const existing = await propertyRepository.count()
  if (existing && !process.argv.includes('--force'))
    throw new Error(`The database already has ${existing} properties. Seeding would overwrite changes made in the admin panel. Run "npm run seed -- --force" if you really want that.`)
  await legacyService.saveContent(parsed.data, { force: true })
  console.log(`✅ Imported ${parsed.data.properties.length} properties (+${parsed.data.trash.length} in Recovery), hero, reviews, videos and contact settings from ${file}`)
  if (!(await ensureAdmins())) process.exitCode = 1
} catch (e) { console.error('❌ Seed failed:', e.message); process.exitCode = 1 }
finally { await disconnectDB() }
