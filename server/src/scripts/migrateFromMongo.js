// npm run migrate-from-mongo → copies EVERYTHING from MongoDB (MONGODB_URI) into PostgreSQL (DATABASE_URL).
// Read-only on MongoDB: nothing there is changed or deleted. Ids are kept, so links/logins keep working.
// Runs in one PostgreSQL transaction: if anything fails, PostgreSQL is left exactly as it was.
// If PostgreSQL already has data it stops, unless run with --force (then the PostgreSQL tables are replaced).
import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { connectDB, disconnectDB, query, tx, q } from '../config/db.js'

if (!env.MONGODB_URI) { console.error('❌ Set MONGODB_URI in server/.env (the old MongoDB link) to copy from it.'); process.exit(1) }

const TABLES = { users: 'users', properties: 'properties', settings: 'settings', enquiries: 'enquiries', contentsnapshots: 'content_snapshots' }
const id = v => (v == null ? null : String(v))
const json = v => (v === undefined || v === null ? null : JSON.stringify(v))
// copy of a plain value without Mongo types (ObjectId → string, Date stays Date inside JSON as ISO text)
const plain = v => JSON.parse(JSON.stringify(v ?? null))

async function insert(table, row) {
  const cols = Object.keys(row)
  await query(`INSERT INTO ${table} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row))
}

await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })
const mdb = mongoose.connection.db
console.log(`📥 Reading MongoDB database "${mdb.databaseName}"`)
await connectDB(env.DATABASE_URL)

try {
  const src = {}
  for (const c of Object.keys(TABLES)) src[c] = await mdb.collection(c).find({}).toArray()

  const existing = {}
  for (const t of Object.values(TABLES)) existing[t] = Number((await query(`SELECT count(*) FROM ${t}`)).rows[0].count)
  if (Object.values(existing).some(n => n > 0) && !process.argv.includes('--force'))
    throw new Error(`PostgreSQL already has data (${JSON.stringify(existing)}). Run "npm run migrate-from-mongo -- --force" to replace it with the MongoDB data.`)

  await tx(async () => {
    await query('TRUNCATE content_snapshots, enquiries, properties, settings, users')

    for (const u of src.users) await insert('users', {
      id: id(u._id), name: u.name, email: u.email, username: u.username ?? null, phone: u.phone ?? null, password: u.password,
      role: u.role ?? 'user', status: u.status ?? 'active', blockedReason: u.blockedReason ?? null, blockedAt: u.blockedAt ?? null,
      tokenVersion: u.tokenVersion ?? 0, lastLoginAt: u.lastLoginAt ?? null, failedLogins: u.failedLogins ?? 0, lockUntil: u.lockUntil ?? null,
      createdAt: u.createdAt ?? new Date(), updatedAt: u.updatedAt ?? new Date(),
    })

    for (const p of src.properties) await insert('properties', {
      publicId: p.publicId, title: p.title ?? '', location: p.location ?? '', price: p.price ?? '', bedrooms: p.bedrooms ?? 0, bathrooms: p.bathrooms ?? 0,
      images: json(p.images ?? []), description: p.description ?? '', amenities: json(p.amenities ?? []), faqs: json(plain(p.faqs ?? [])),
      cardTitle: p.cardTitle ?? '', cardLocation: p.cardLocation ?? '', cardPrice: p.cardPrice ?? '', coverImage: p.coverImage ?? '',
      propertyType: p.propertyType ?? 'Farmhouse', guests: p.guests ?? '', showPool: !!p.showPool, poolLabel: p.poolLabel ?? 'Swimming Pool',
      houseRules: json(p.houseRules ?? []), mapQuery: p.mapQuery ?? '', airbnbUrl: p.airbnbUrl ?? '', mmtUrl: p.mmtUrl ?? '', bookingUrl: p.bookingUrl ?? '',
      listings: json(p.listings ? plain(p.listings) : null), bookedDates: json(p.bookedDates ?? []), hidden: !!p.hidden, order: p.order ?? 0,
      deletedAt: p.deletedAt ?? null, createdAt: p.createdAt ?? new Date(), updatedAt: p.updatedAt ?? new Date(),
    })

    for (const s of src.settings) await insert('settings', {
      key: s.key ?? 'site', contentVersion: s.contentVersion ?? 0, propertySeq: s.propertySeq ?? 0,
      hero: json(plain(s.hero ?? {})), trustedBy: json(plain(s.trustedBy ?? {})), reviews: json(plain(s.reviews ?? {})), contact: json(plain(s.contact ?? {})),
      stayTypes: json(s.stayTypes ? plain(s.stayTypes) : null), createdAt: s.createdAt ?? new Date(), updatedAt: s.updatedAt ?? new Date(),
    })

    const userIds = new Set(src.users.map(u => id(u._id)))
    for (const e of src.enquiries) await insert('enquiries', {
      id: id(e._id), name: e.name, phone: e.phone ?? null, email: e.email ?? null, propertyId: e.propertyId ?? null, propertyTitle: e.propertyTitle ?? null,
      checkIn: e.checkIn ?? null, checkOut: e.checkOut ?? null, guests: e.guests ?? null, message: e.message ?? null,
      source: e.source ?? 'other', status: e.status ?? 'new', adminNote: e.adminNote ?? null,
      user: e.user && userIds.has(id(e.user)) ? id(e.user) : null, dedupeKey: e.dedupeKey ?? null,
      createdAt: e.createdAt ?? new Date(), updatedAt: e.updatedAt ?? new Date(),
    })

    // oldest first, so the newest backup also gets the highest seq
    for (const b of [...src.contentsnapshots].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) await insert('content_snapshots', {
      id: id(b._id), version: b.version ?? null, properties: b.properties ?? null, trash: b.trash ?? null, content: json(plain(b.content)), createdAt: b.createdAt ?? new Date(),
    })

    // check: every record arrived
    for (const [c, t] of Object.entries(TABLES)) {
      const n = Number((await query(`SELECT count(*) FROM ${t}`)).rows[0].count)
      if (n !== src[c].length) throw new Error(`${t}: copied ${n} of ${src[c].length} — nothing was saved`)
      console.log(`   ${t.padEnd(18)} ${n} copied`)
    }
  })
  console.log('✅ All data copied from MongoDB to PostgreSQL. MongoDB was not changed.')
} catch (e) { console.error('❌ Migration failed:', e.message); process.exitCode = 1 }
finally { await disconnectDB(); await mongoose.disconnect() }
