// PostgreSQL connection, transactions and table setup.
// Repositories call query(); inside tx(fn) the same calls automatically run on the transaction's connection.
import crypto from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'

let pool = null
let up = false
const txClient = new AsyncLocalStorage()

/** New record id: 24 hex characters (same format as the ids imported from MongoDB) */
export const newId = () => crypto.randomBytes(12).toString('hex')
export const isId = v => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v)
/** Unique constraint violated (duplicate email, login ID, property id…) */
export const isDuplicate = e => e?.code === '23505'
/** Name of the duplicated column, read from Postgres' message: Key (email)=(x) already exists. */
export const duplicateField = e => /Key \("?([\w]+)"?\)/.exec(e?.detail ?? '')?.[1] ?? 'value'
export const isDbUp = () => up && !!pool

export async function connectDB(url) {
  const p = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 10_000 })
  p.on('error', err => console.error('PostgreSQL error:', err.message)) // idle connection dropped: the pool reconnects
  try {
    await p.query('select 1')
    pool = p
    await migrate()
  } catch (e) { pool = null; await p.end().catch(() => {}); throw e }
  up = true
  const { rows } = await pool.query('select current_database() as db')
  console.log(`✅ PostgreSQL connected (${rows[0].db})`)
}

export async function disconnectDB() {
  up = false
  const p = pool
  pool = null
  await p?.end()
}

export function query(text, params) {
  const c = txClient.getStore() ?? pool
  if (!c) throw new Error('Database is not connected')
  return c.query(text, params)
}

/** Runs fn in one transaction: everything it writes is saved together, or nothing is (on any error). */
export async function tx(fn) {
  if (txClient.getStore()) return fn() // already inside a transaction
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await txClient.run(client, fn)
    await client.query('COMMIT')
    return result
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally { client.release() }
}

// Tables. Column names keep the app's camelCase field names (quoted) so the code reads the same everywhere.
// Safe to run on every start: only creates what is missing.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  username text UNIQUE,
  phone text,
  password text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  "blockedReason" text,
  "blockedAt" timestamptz,
  "tokenVersion" integer NOT NULL DEFAULT 0,
  "lastLoginAt" timestamptz,
  "failedLogins" integer NOT NULL DEFAULT 0,
  "lockUntil" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);
CREATE INDEX IF NOT EXISTS users_status_idx ON users (status);

CREATE TABLE IF NOT EXISTS properties (
  "publicId" text PRIMARY KEY,
  title text NOT NULL,
  location text NOT NULL DEFAULT '',
  price text NOT NULL DEFAULT '',
  bedrooms double precision NOT NULL DEFAULT 0,
  bathrooms double precision NOT NULL DEFAULT 0,
  images jsonb NOT NULL DEFAULT '[]',
  description text NOT NULL DEFAULT '',
  amenities jsonb NOT NULL DEFAULT '[]',
  faqs jsonb NOT NULL DEFAULT '[]',
  "cardTitle" text NOT NULL DEFAULT '',
  "cardLocation" text NOT NULL DEFAULT '',
  "cardPrice" text NOT NULL DEFAULT '',
  "coverImage" text NOT NULL DEFAULT '',
  "propertyType" text NOT NULL DEFAULT 'Farmhouse',
  guests text NOT NULL DEFAULT '',
  "showPool" boolean NOT NULL DEFAULT false,
  "poolLabel" text NOT NULL DEFAULT 'Swimming Pool',
  "houseRules" jsonb NOT NULL DEFAULT '[]',
  "mapQuery" text NOT NULL DEFAULT '',
  "airbnbUrl" text NOT NULL DEFAULT '',
  "mmtUrl" text NOT NULL DEFAULT '',
  "bookingUrl" text NOT NULL DEFAULT '',
  listings jsonb,
  "bookedDates" jsonb NOT NULL DEFAULT '[]',
  hidden boolean NOT NULL DEFAULT false,
  "order" integer NOT NULL DEFAULT 0,
  "deletedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS properties_deleted_idx ON properties ("deletedAt");
CREATE INDEX IF NOT EXISTS properties_order_idx ON properties ("order");

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  "contentVersion" integer NOT NULL DEFAULT 0,
  "propertySeq" integer NOT NULL DEFAULT 0,
  hero jsonb NOT NULL DEFAULT '{}',
  "trustedBy" jsonb NOT NULL DEFAULT '{}',
  reviews jsonb NOT NULL DEFAULT '{}',
  contact jsonb NOT NULL DEFAULT '{}',
  "stayTypes" jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- Own property code (empty = automatic BAS + id)
ALTER TABLE properties ADD COLUMN IF NOT EXISTS code text NOT NULL DEFAULT '';
-- Exact Google Maps link for a property (Admin → property → Location link)
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "mapUrl" text NOT NULL DEFAULT '';
-- Photo descriptions (alt text) for SEO: { "<photo link>": "Private swimming pool at farmhouse in Gurgaon" }
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "imageAlts" jsonb NOT NULL DEFAULT '{}';
-- Web address of the property page: /farmhouse/<slug> (empty = made from its name + town)
ALTER TABLE properties ADD COLUMN IF NOT EXISTS slug text NOT NULL DEFAULT '';
-- Hotel room categories: [{ "name": "Deluxe", "price": 3500, "count": 4, "guests": 2, "features": "King bed · City view" }]
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "roomTypes" jsonb NOT NULL DEFAULT '[]';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS beds double precision NOT NULL DEFAULT 0;
-- Website texts edited in Admin → Website Texts ({ "page.key": "text" }; a missing key = built-in default)
ALTER TABLE settings ADD COLUMN IF NOT EXISTS texts jsonb NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS enquiries (
  id text PRIMARY KEY,
  name text NOT NULL,
  phone text,
  email text,
  "propertyId" text,
  "propertyTitle" text,
  "checkIn" text,
  "checkOut" text,
  guests text,
  message text,
  source text NOT NULL DEFAULT 'other' CHECK (source IN ('property', 'contact', 'search', 'other')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed')),
  "adminNote" text,
  "user" text REFERENCES users (id) ON DELETE SET NULL,
  "dedupeKey" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS enquiries_dedupe_idx ON enquiries ("dedupeKey") WHERE "dedupeKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS enquiries_created_idx ON enquiries ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS enquiries_status_idx ON enquiries (status);
CREATE INDEX IF NOT EXISTS enquiries_property_idx ON enquiries ("propertyId");

CREATE TABLE IF NOT EXISTS content_snapshots (
  id text PRIMARY KEY,
  seq bigserial,
  version text,
  properties integer,
  trash integer,
  content jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_snapshots_created_idx ON content_snapshots ("createdAt" DESC, seq DESC);

-- S3 shared bucket: each property's folder ("Raj Residency/"), fixed once chosen (a later rename keeps it).
-- Keyed by the property id, not the name. Rows are kept even if the property is deleted (its photos stay findable).
CREATE TABLE IF NOT EXISTS property_folders (
  "propertyId" text PRIMARY KEY,
  folder text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
-- saved = the property existed in the database at some point (so its disappearing means "deleted permanently")
ALTER TABLE property_folders ADD COLUMN IF NOT EXISTS saved boolean NOT NULL DEFAULT false;
-- One row per photo/video uploaded to a property folder in S3 (the website links it as /media/<propertyId>/<file>)
CREATE TABLE IF NOT EXISTS property_photos (
  id text PRIMARY KEY,
  "propertyId" text NOT NULL,
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyName" text NOT NULL DEFAULT '',
  "originalName" text NOT NULL DEFAULT '',
  file text NOT NULL,
  "storageKey" text NOT NULL UNIQUE,
  url text NOT NULL,
  "uploadedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("propertyId", file)
);
`

async function migrate() {
  // one start at a time creates tables (two servers starting together must not collide)
  await tx(async () => {
    await query('SELECT pg_advisory_xact_lock(424242)')
    await query(SCHEMA)
  })
}

// ── small helpers shared by the repositories ──────────────────────────────────────────────
export const q = name => `"${name}"` // quoted column name

/** Builds "SET col = $n, ..." from a plain object of column → value (columns must be whitelisted by the caller) */
export function setClause(values, params, jsonCols = new Set()) {
  return Object.entries(values).map(([k, v]) => {
    params.push(jsonCols.has(k) && v !== null ? JSON.stringify(v) : v)
    return `${q(k)} = $${params.length}`
  })
}

/** Plain JSON copy without null/undefined fields (keeps API answers the same as before: absent, not null) */
export const dropNulls = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined))
