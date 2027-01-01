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
  email text UNIQUE,
  username text UNIQUE,
  phone text,
  password text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'viewer')),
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
DO $$ BEGIN -- tables from before the Viewer role; a viewer may have only a login ID
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check' AND conrelid = 'users'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%viewer%') THEN
    ALTER TABLE users DROP CONSTRAINT users_role_check, ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'admin', 'viewer')), ALTER COLUMN email DROP NOT NULL;
  END IF;
END $$;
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
-- Admin → Pricing: { mode, price, weekendPrice, included, extraPerson, minGuests, weekendDays } (NULL = not set; hotels: prices are in "roomTypes")
ALTER TABLE properties ADD COLUMN IF NOT EXISTS pricing jsonb;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS beds double precision NOT NULL DEFAULT 0;
-- Admin-only strict rules of one property (NULL = not filled yet, see utils/strictRules.js) and the common ones per type
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "strictRules" jsonb;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS "strictRules" jsonb;
-- Admin only: Wi-Fi of the property, and extra amenities guests pay for: [{ "name": "Bonfire", "price": "₹1,500 per night" }]
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "wifiName" text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "wifiPassword" text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "paidExtras" jsonb NOT NULL DEFAULT '[]';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "caretakerName" text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "caretakerPhone" text NOT NULL DEFAULT '';
-- Admin only: where guests of this property pay (UPI ID or UPI number) and the name on that account
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "upiId" text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "upiName" text NOT NULL DEFAULT '';
-- picture of the owner's own QR code, shown on the payment page and in the reminder email
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "upiQr" text NOT NULL DEFAULT '';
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
-- readAt = when an admin marked it as read (empty = unread). Enquiries already handled before this existed count as read.
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'enquiries' AND column_name = 'readAt') THEN
    ALTER TABLE enquiries ADD COLUMN "readAt" timestamptz;
    UPDATE enquiries SET "readAt" = "updatedAt" WHERE status <> 'new';
  END IF;
END $do$;

-- Bookings the admin enters. pdfToken / idToken: secret parts of the links guests get. aadhaar: encrypted
CREATE TABLE IF NOT EXISTS bookings (
  id text PRIMARY KEY,
  seq bigserial,
  "pdfToken" text NOT NULL UNIQUE,
  "idToken" text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  "propertyId" text NOT NULL,
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyTitle" text NOT NULL DEFAULT '',
  "guestName" text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL DEFAULT '',
  "checkIn" text NOT NULL,
  "checkOut" text NOT NULL,
  "finalAmount" integer NOT NULL,
  "tokenAmount" integer NOT NULL DEFAULT 0,
  aadhaar bytea,
  details jsonb NOT NULL DEFAULT '{}',
  "emailedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- nights of this booking the admin opened again on the website
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "openDates" jsonb NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS bookings_created_idx ON bookings ("createdAt" DESC);
-- the admin who entered it ('' = before names were kept)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "createdBy" text NOT NULL DEFAULT '';
-- booking ID like FM001-JAN-001 (empty = made before these IDs: shown as BS-0001)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ref text;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_ref_key ON bookings (ref);
-- Bookings from other sites (Airbnb, MakeMyTrip…) the admin enters: they block dates and count in the monthly report
CREATE TABLE IF NOT EXISTS platform_bookings (
  id text PRIMARY KEY,
  "propertyId" text NOT NULL,
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyTitle" text NOT NULL DEFAULT '',
  room text NOT NULL DEFAULT '',
  platform text NOT NULL,
  reference text NOT NULL DEFAULT '',
  "guestName" text NOT NULL,
  phone text NOT NULL DEFAULT '',
  guests integer NOT NULL DEFAULT 0,
  "checkIn" text NOT NULL,
  "checkOut" text NOT NULL,
  amount integer NOT NULL,
  commission integer NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  "openDates" jsonb NOT NULL DEFAULT '[]',
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_bookings_checkin_idx ON platform_bookings ("checkIn");
-- guest did not come: what the owner kept of the money (NULL = normal booking). Such a booking takes no dates
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "noShowKept" integer;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "noShowKept" integer;
-- diesel of a stay: only written down (Admin → Revenue), never part of the booking amount
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS diesel integer NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "dieselMode" text NOT NULL DEFAULT '';
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS diesel integer NOT NULL DEFAULT 0;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "dieselMode" text NOT NULL DEFAULT '';
-- extra amenities the guest takes: added to "finalAmount", worked out from details.extras at every save (0 = none)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "extrasAmount" integer NOT NULL DEFAULT 0;
-- money received after the token: [{ id, amount, date, mode, by }]
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payments jsonb NOT NULL DEFAULT '[]';
-- last payment reminder sent to the guest, and how: 'email' or 'whatsapp' (= the chat was opened with the message)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "remindedAt" timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "remindedVia" text NOT NULL DEFAULT '';
-- Bookings → Guest details: { address, mapUrl, speaker, note } for the check-in message; and when a guest's chat was opened with it
ALTER TABLE properties ADD COLUMN IF NOT EXISTS "stayInfo" jsonb NOT NULL DEFAULT '{}';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "detailsSentAt" timestamptz;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "detailsSentAt" timestamptz;
-- the property and check-in the sent details were about: after a change they have to be sent again
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "detailsFor" text NOT NULL DEFAULT '';
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "detailsFor" text NOT NULL DEFAULT '';
-- "Mark as sent": the admin says that the message opened in WhatsApp was really sent. Empty again when the chat is opened anew
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "detailsDoneAt" timestamptz;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "detailsDoneAt" timestamptz;
-- stay details emailed to a guest of another site, and (like "detailsFor") which property and check-in they were about
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "emailedAt" timestamptz;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "emailedFor" text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "remindedDoneAt" timestamptz;
-- Bookings → Details → Messages: texts to guests. 'checkin' and 'payment' only when the admin changed them (the originals are in lib/guestMessage.ts)
CREATE TABLE IF NOT EXISTS guest_messages (
  id text PRIMARY KEY,
  name text NOT NULL,
  text text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- Admin → Notes & Finance ("propertyId" '' = general, not for one property)
CREATE TABLE IF NOT EXISTS finance_entries (
  id text PRIMARY KEY,
  kind text NOT NULL,
  "propertyId" text NOT NULL DEFAULT '',
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyTitle" text NOT NULL DEFAULT '',
  amount integer NOT NULL,
  date text NOT NULL,
  category text NOT NULL,
  mode text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '',
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- what was bought: [{ name, qty, price }]; "amount" is then worked out from it
ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]';
ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS "paidTo" text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS finance_entries_date_idx ON finance_entries (date);
CREATE TABLE IF NOT EXISTS notes (
  id text PRIMARY KEY,
  "propertyId" text NOT NULL DEFAULT '',
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyTitle" text NOT NULL DEFAULT '',
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  "remindOn" text NOT NULL DEFAULT '',
  pinned boolean NOT NULL DEFAULT false,
  "doneAt" timestamptz,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- Properties being added that are not created yet (Draft Properties, modules/drafts). id = the id the property will get
CREATE TABLE IF NOT EXISTS property_drafts (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  rev integer NOT NULL DEFAULT 1,
  "createdBy" text NOT NULL DEFAULT '',
  "updatedBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
-- ---- booking sites (Channel Manager, modules/channels) ----
-- Bookings that came in by themselves: who sent them (ext…: the site's own id, so the same booking is never stored twice).
-- Rows typed in by hand keep NULL there. status: a booking cancelled on the site stays in the list but takes no dates.
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed';
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS rooms integer NOT NULL DEFAULT 1;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "paymentStatus" text NOT NULL DEFAULT '';
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "bookedAt" timestamptz;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extProvider" text;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extId" text;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extPart" integer NOT NULL DEFAULT 0;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extRevision" text;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extAt" timestamptz;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extMissing" integer NOT NULL DEFAULT 0;
ALTER TABLE platform_bookings ADD COLUMN IF NOT EXISTS "extFreed" boolean NOT NULL DEFAULT false;
-- The full booking (PDF, links, messages, payments, guest IDs) of a booking from another site: a row of "bookings" that belongs to it.
-- The platform row stays the one that takes the dates and counts in the reports; the trigger hands its changes on, whoever made them.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "platformId" text REFERENCES platform_bookings (id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_platform_key ON bookings ("platformId") WHERE "platformId" IS NOT NULL;
CREATE OR REPLACE FUNCTION follow_platform_booking() RETURNS trigger LANGUAGE plpgsql AS $follow$ BEGIN
  UPDATE bookings SET "propertyId" = NEW."propertyId", "propertyCode" = NEW."propertyCode", "propertyTitle" = NEW."propertyTitle", "guestName" = NEW."guestName", phone = NEW.phone, email = NEW.email,
    "checkIn" = NEW."checkIn", "checkOut" = NEW."checkOut", status = NEW.status, "noShowKept" = NEW."noShowKept", "openDates" = NEW."openDates", "finalAmount" = NEW.amount,
    "tokenAmount" = CASE WHEN NEW."paymentStatus" IN ('', 'Paid to the platform') THEN NEW.amount WHEN NEW."paymentStatus" = 'Pay at the property' THEN 0 ELSE least("tokenAmount", NEW.amount) END,
    details = details || jsonb_build_object('room', NEW.room, 'rooms', NEW.rooms) || CASE WHEN NEW.guests <> OLD.guests AND NEW.guests > 0 THEN jsonb_build_object('visitors', NEW.guests, 'staying', NEW.guests) ELSE '{}'::jsonb END,
    "updatedAt" = greatest("updatedAt", NEW."updatedAt")
  WHERE "platformId" = NEW.id;
  RETURN NULL;
END $follow$;
DROP TRIGGER IF EXISTS platform_booking_changed ON platform_bookings;
CREATE TRIGGER platform_booking_changed AFTER UPDATE ON platform_bookings FOR EACH ROW
  WHEN (ROW(OLD."propertyId", OLD."propertyCode", OLD."propertyTitle", OLD."guestName", OLD.phone, OLD.email, OLD."checkIn", OLD."checkOut", OLD.status, OLD."noShowKept", OLD."openDates", OLD.amount, OLD."paymentStatus", OLD.room, OLD.rooms, OLD.guests)
    IS DISTINCT FROM ROW(NEW."propertyId", NEW."propertyCode", NEW."propertyTitle", NEW."guestName", NEW.phone, NEW.email, NEW."checkIn", NEW."checkOut", NEW.status, NEW."noShowKept", NEW."openDates", NEW.amount, NEW."paymentStatus", NEW.room, NEW.rooms, NEW.guests))
  EXECUTE FUNCTION follow_platform_booking();
CREATE UNIQUE INDEX IF NOT EXISTS platform_bookings_ext_idx ON platform_bookings ("extProvider", "extId", "extPart") WHERE "extId" IS NOT NULL;
-- Accounts at the services that carry the updates. secret: encrypted, never sent to the browser
CREATE TABLE IF NOT EXISTS channel_accounts (
  provider text PRIMARY KEY,
  secret bytea NOT NULL,
  config jsonb NOT NULL DEFAULT '{}',
  state jsonb NOT NULL DEFAULT '{}',
  error text NOT NULL DEFAULT '',
  "checkedAt" timestamptz,
  "pulledAt" timestamptz,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
-- Booking sites added by the admin, beside the built-in ones (channel.catalog.js). Their key in channel_links.channel is 'own:<name>'
CREATE TABLE IF NOT EXISTS channel_sites (
  name text PRIMARY KEY,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE channel_sites ADD COLUMN IF NOT EXISTS logo text NOT NULL DEFAULT ''; -- small PNG as a data: address, made in the browser
-- Platforms the admin took off the list of a property (built-in or own)
CREATE TABLE IF NOT EXISTS channel_hidden (
  "propertyId" text NOT NULL,
  channel text NOT NULL,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("propertyId", channel)
);
-- One property (or room category) here ↔ the same one at a service / booking site.
-- pushed: rooms free per night as last accepted by the service; served: nights in the calendar the site read last
CREATE TABLE IF NOT EXISTS channel_links (
  id text PRIMARY KEY,
  provider text NOT NULL,
  channel text NOT NULL,
  "propertyId" text NOT NULL,
  room text NOT NULL DEFAULT '',
  "remoteProperty" text NOT NULL DEFAULT '',
  "remoteRoom" text NOT NULL DEFAULT '',
  "remoteName" text NOT NULL DEFAULT '',
  secret bytea,
  token text UNIQUE,
  pushed jsonb NOT NULL DEFAULT '{}',
  served jsonb NOT NULL DEFAULT '[]',
  "sentAt" timestamptz,
  "fullAt" timestamptz,
  "readAt" timestamptz,
  error text NOT NULL DEFAULT '',
  "errorAt" timestamptz,
  "readError" text NOT NULL DEFAULT '',
  "alertedAt" timestamptz,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
-- One property can have several accounts at the same site (e.g. two MakeMyTrip logins). account: '' = the first one, else a random name of its own
ALTER TABLE channel_links ADD COLUMN IF NOT EXISTS account text NOT NULL DEFAULT '';
ALTER TABLE channel_links ADD COLUMN IF NOT EXISTS "accountName" text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS channel_links_account_idx ON channel_links ("propertyId", room, channel, account);
ALTER TABLE channel_links DROP CONSTRAINT IF EXISTS "channel_links_propertyId_room_channel_key"; -- was: one account per site
-- nights closed at the site that are no bookings: its calendar is not open that far, or they were taken here already when it was connected
-- last try to reach the site, whether it worked or not
ALTER TABLE channel_links ADD COLUMN IF NOT EXISTS "triedAt" timestamptz;
ALTER TABLE channel_links ADD COLUMN IF NOT EXISTS "ignored" jsonb NOT NULL DEFAULT '[]';
CREATE UNIQUE INDEX IF NOT EXISTS channel_links_remote_idx ON channel_links (provider, "remoteProperty", "remoteRoom") WHERE provider <> 'ical';
CREATE TABLE IF NOT EXISTS sync_logs (
  id text PRIMARY KEY,
  "linkId" text,
  key text UNIQUE,
  direction text NOT NULL,
  "propertyId" text NOT NULL DEFAULT '',
  "propertyCode" text NOT NULL DEFAULT '',
  "propertyTitle" text NOT NULL DEFAULT '',
  "bookingId" text NOT NULL DEFAULT '',
  "bookingRef" text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  target text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('pending', 'synced', 'retrying', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  error text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sync_logs_created_idx ON sync_logs ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS sync_logs_open_idx ON sync_logs ("linkId") WHERE status <> 'synced';
-- Who blocked each date by hand (room: '' = whole property, else the room category's name)
CREATE TABLE IF NOT EXISTS blocked_by (
  "propertyId" text NOT NULL,
  room text NOT NULL DEFAULT '',
  day text NOT NULL,
  by text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("propertyId", room, day)
);
-- ID photos uploaded by guests through the booking's link (front / back: encrypted JPEG)
CREATE TABLE IF NOT EXISTS booking_guest_ids (
  id text PRIMARY KEY,
  "bookingId" text NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  name text NOT NULL,
  "idType" text NOT NULL,
  front bytea NOT NULL,
  back bytea,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
-- front is emptied when the photos are deleted, some time after the stay (name + ID type stay as a record)
ALTER TABLE booking_guest_ids ALTER COLUMN front DROP NOT NULL;
-- '' for IDs from before the form asked for them
ALTER TABLE booking_guest_ids ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE booking_guest_ids ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS booking_guest_ids_booking_idx ON booking_guest_ids ("bookingId");
-- the photos in the owner's Google Drive (front / back stay for the admin panel) and what still has to be deleted there
ALTER TABLE booking_guest_ids ADD COLUMN IF NOT EXISTS "driveFront" text;
ALTER TABLE booking_guest_ids ADD COLUMN IF NOT EXISTS "driveBack" text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "driveFolderId" text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "driveFolderName" text;
-- "updatedAt" of the booking when its PDF was put in Drive: another value = the PDF there is old
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "drivePdfFor" timestamptz;
CREATE TABLE IF NOT EXISTS drive_deletes (id text PRIMARY KEY, kind text NOT NULL, at timestamptz NOT NULL DEFAULT now());

-- ---- leads (Admin → Leads, modules/leads). category = step inside its section, stage = the same for all sections (lead.catalog.js) ----
CREATE TABLE IF NOT EXISTS leads (
  id text PRIMARY KEY,
  source text NOT NULL,
  category text NOT NULL,
  stage text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]',
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  whatsapp text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  campaign text NOT NULL DEFAULT '',
  property text NOT NULL DEFAULT '',
  budget text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  requirements text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'warm' CHECK (priority IN ('hot', 'warm', 'cold')),
  "assignedTo" text NOT NULL DEFAULT '',
  "leadDate" text NOT NULL,
  "lastFollowUp" text NOT NULL DEFAULT '',
  "nextFollowUp" text NOT NULL DEFAULT '',
  "waitingFor" text NOT NULL DEFAULT '' CHECK ("waitingFor" IN ('', 'customer', 'decision')),
  "visitDate" text NOT NULL DEFAULT '',
  "visitAt" timestamptz,
  "convertedAt" timestamptz,
  "lostReason" text NOT NULL DEFAULT '',
  "enquiryId" text,
  "createdBy" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_section_idx ON leads (source, category);
CREATE INDEX IF NOT EXISTS leads_next_idx ON leads ("nextFollowUp");
CREATE INDEX IF NOT EXISTS leads_date_idx ON leads ("leadDate");
CREATE UNIQUE INDEX IF NOT EXISTS leads_enquiry_idx ON leads ("enquiryId") WHERE "enquiryId" IS NOT NULL;
-- the same person is found by the last 10 digits of either number
CREATE INDEX IF NOT EXISTS leads_phone_idx ON leads (right(regexp_replace(phone, '\\D', '', 'g'), 10));
CREATE INDEX IF NOT EXISTS leads_whatsapp_idx ON leads (right(regexp_replace(whatsapp, '\\D', '', 'g'), 10));
-- everything that happened with a lead, oldest first. kind: created, follow_up, change, enquiry
CREATE TABLE IF NOT EXISTS lead_events (
  id text PRIMARY KEY,
  "leadId" text NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  kind text NOT NULL,
  channel text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  "from" text NOT NULL DEFAULT '',
  "to" text NOT NULL DEFAULT '',
  "assignedTo" text NOT NULL DEFAULT '',
  day text NOT NULL,
  by text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS lead_events_lead_idx ON lead_events ("leadId", at);
CREATE INDEX IF NOT EXISTS lead_events_day_idx ON lead_events (day) WHERE kind = 'follow_up';
-- when this enquiry was put into the leads (empty = from before the leads existed). Stays when the lead is deleted: it is not offered again
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS "leadAt" timestamptz;
-- One visit to the website, without name, number or IP address (the id lives in the browser tab only). Deleted after 90 days
CREATE TABLE IF NOT EXISTS lead_visits (
  id text PRIMARY KEY,
  pages jsonb NOT NULL DEFAULT '[]',
  clicked text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  campaign text NOT NULL DEFAULT '',
  "leadAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lead_visits_created_idx ON lead_visits ("createdAt" DESC);

-- background work (utils/jobs.js)
CREATE TABLE IF NOT EXISTS jobs (
  id text PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  "maxAttempts" integer NOT NULL DEFAULT 1,
  "uniqueKey" text,
  "runAt" timestamptz NOT NULL DEFAULT now(),
  "lockedAt" timestamptz,
  "lockedBy" text,
  result jsonb,
  error text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "finishedAt" timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_unique_idx ON jobs ("uniqueKey") WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS jobs_waiting_idx ON jobs ("runAt") WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS jobs_finished_idx ON jobs (type, "finishedAt" DESC);
-- requests already carried out, with their answer (middlewares/idempotent.js); answer is encrypted
CREATE TABLE IF NOT EXISTS idempotency_keys (
  "userId" text NOT NULL,
  key text NOT NULL,
  hash text NOT NULL,
  status integer,
  answer bytea,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", key)
);
CREATE INDEX IF NOT EXISTS bookings_property_idx ON bookings ("propertyId", "checkIn");
CREATE INDEX IF NOT EXISTS platform_bookings_property_idx ON platform_bookings ("propertyId", "checkIn");

-- one-time data changes already made
CREATE TABLE IF NOT EXISTS data_fixes (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());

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
-- Fingerprints of the website's photos in S3, as chosen by the admin and as stored: the same photo is recognised later
CREATE TABLE IF NOT EXISTS photo_hashes (
  sha256 text NOT NULL,
  "propertyId" text NOT NULL,
  file text NOT NULL,
  PRIMARY KEY (sha256, "propertyId", file)
);
CREATE INDEX IF NOT EXISTS photo_hashes_file_idx ON photo_hashes ("propertyId", file);
-- What every photo in S3 looks like (16×16 colours), by its content: finds the same photo in another size, type or quality.
-- look NULL = cannot be read (broken file): not tried again
CREATE TABLE IF NOT EXISTS photo_looks (
  etag text NOT NULL,
  size bigint NOT NULL,
  ratio real,
  look bytea,
  PRIMARY KEY (etag, size)
);
-- Photos taken from S3 again but perhaps not saved yet: the cleanup leaves them alone until then
CREATE TABLE IF NOT EXISTS media_holds (
  url text PRIMARY KEY,
  until timestamptz NOT NULL
);
`

/** Runs fn while no other server runs something under the same number (waits for its turn) */
export async function alone(number, fn) {
  const c = await pool.connect()
  try { await c.query('SELECT pg_advisory_lock($1)', [number]); return await fn() }
  finally { await c.query('SELECT pg_advisory_unlock($1)', [number]).then(() => c.release(), e => c.release(e)) }
}
/** Inside tx(): everything that takes dates of one property goes one after the other, so two people cannot book the same night */
export const lockDates = propertyId => query(`SELECT pg_advisory_xact_lock(hashtextextended('dates:' || $1, 0))`, [propertyId])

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
