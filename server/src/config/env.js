// Loads and validates environment variables once. The app refuses to start with bad config.
import path from 'node:path'
import { z } from '../utils/zod.js'

// "Today", "this week" and occupancy are counted in the business's time zone, not the server's.
// Hosting servers usually run in UTC, which would make India's day start at 5:30 AM.
process.env.TZ = process.env.TIMEZONE || process.env.TZ || 'Asia/Kolkata'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5050),
  // Address to listen on. Empty = all network interfaces. 127.0.0.1 = only this machine (website on the same server).
  HOST: z.string().trim().optional(),
  // PostgreSQL connection link, e.g. postgres://user:password@localhost:5432/basera
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  // Old MongoDB link: only used by `npm run migrate-from-mongo` (one-time copy of the data)
  MONGODB_URI: z.string().optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/, 'JWT_EXPIRES_IN must look like 30m, 12h or 7d').default('12h'),
  // Redis shared by all copies of the API: cached public answers, request counters. Empty = works without it (one copy only)
  REDIS_URL: z.string().trim().regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://').optional().or(z.literal('')),
  REDIS_PREFIX: z.string().trim().default('basera:'),
  // false = this copy only answers requests; the background work (emails, Google Drive, clean-up) is done by `npm run worker`
  RUN_WORKER: z.enum(['true', 'false']).default('true').transform(v => v === 'true'),
  COOKIE_NAME: z.string().default('fs_token'),
  // How many proxies sit in front of the API (Next.js rewrite = 1). Used for real client IPs in rate limits.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  // Calls one address may make to the API in 15 minutes (the browser tests set it higher: they do a day's work in minutes)
  API_LIMIT: z.coerce.number().int().min(100).default(600),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001'),
  UPLOAD_DIR: z.string().default('../public/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(200),
  // First admin account, created by `npm run create-admin` / `npm run seed`
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_USERNAME: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().default('Admin'),
  TIMEZONE: z.string().optional(),
  // Public sign-up (POST /api/v1/auth/register). The website has no sign-up page, so "false" is recommended.
  // AWS S3 for property photos (empty = photos stay on this server's disk, as before).
  // per-property: one bucket per property, named <S3_BUCKET_PREFIX>-property-<id> (created automatically).
  // shared: one bucket S3_BUCKET, one folder per property (properties/<id>/).
  S3_BUCKET_MODE: z.enum(['per-property', 'shared']).default('per-property'),
  S3_BUCKET_PREFIX: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, 'S3_BUCKET_PREFIX: 2-41 lowercase letters, digits or dashes').optional().or(z.literal('')),
  S3_BUCKET: z.string().trim().optional(),
  AWS_REGION: z.string().trim().optional(),
  // Address guests open (links in booking PDFs / messages). Empty = https://baserastay.in in production, else the first CORS_ORIGINS entry
  SITE_URL: z.string().trim().url().optional().or(z.literal('')),
  // Key for guests' ID photos and Aadhaar numbers (empty = JWT_SECRET is used). Never change it once bookings exist.
  ID_ENCRYPTION_KEY: z.string().min(32, 'ID_ENCRYPTION_KEY must be at least 32 characters').optional().or(z.literal('')),
  // Google script that saves guests' ID photos in the owner's Drive (empty = they stay in the database). See server/google-drive/README.md
  GOOGLE_DRIVE_SCRIPT_URL: z.string().trim().regex(/^(https:\/\/script\.google\.com\/|http:\/\/127\.0\.0\.1[:/])/, 'GOOGLE_DRIVE_SCRIPT_URL must start with https://script.google.com/').optional().or(z.literal('')),
  GOOGLE_DRIVE_SCRIPT_KEY: z.string().trim().min(32, 'GOOGLE_DRIVE_SCRIPT_KEY must be at least 32 characters').optional().or(z.literal('')),
  // Email account that sends booking PDFs (empty = no emails)
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().optional(),
  ALLOW_REGISTRATION: z.enum(['true', 'false']).default('true').transform(v => v === 'true'),
})

const parsed = schema.superRefine((v, ctx) => {
  const on = v.S3_BUCKET_MODE === 'shared' ? !!v.S3_BUCKET : !!v.S3_BUCKET_PREFIX
  if (on && !v.AWS_REGION) ctx.addIssue({ code: 'custom', path: ['AWS_REGION'], message: 'AWS_REGION is required when S3 is used (e.g. ap-south-1)' })
}).safeParse(process.env)
if (!parsed.success) {
  console.error('❌ Invalid environment configuration:')
  for (const i of parsed.error.issues) console.error(`   - ${i.path.join('.')}: ${i.message}`)
  process.exit(1)
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean),
  siteUrl: (parsed.data.SITE_URL || (parsed.data.NODE_ENV === 'production' ? 'https://baserastay.in' : parsed.data.CORS_ORIGINS.split(',')[0].trim())).replace(/\/$/, ''),
  uploadDir: path.resolve(process.cwd(), parsed.data.UPLOAD_DIR),
  s3: (parsed.data.S3_BUCKET_MODE === 'shared' ? parsed.data.S3_BUCKET : parsed.data.S3_BUCKET_PREFIX)
    ? { mode: parsed.data.S3_BUCKET_MODE, bucketPrefix: parsed.data.S3_BUCKET_PREFIX, bucket: parsed.data.S3_BUCKET, region: parsed.data.AWS_REGION }
    : null,
}
