// Loads and validates environment variables once. The app refuses to start with bad config.
import path from 'node:path'
import { z } from 'zod'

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
  COOKIE_NAME: z.string().default('fs_token'),
  // How many proxies sit in front of the API (Next.js rewrite = 1). Used for real client IPs in rate limits.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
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
  uploadDir: path.resolve(process.cwd(), parsed.data.UPLOAD_DIR),
  s3: (parsed.data.S3_BUCKET_MODE === 'shared' ? parsed.data.S3_BUCKET : parsed.data.S3_BUCKET_PREFIX)
    ? { mode: parsed.data.S3_BUCKET_MODE, bucketPrefix: parsed.data.S3_BUCKET_PREFIX, bucket: parsed.data.S3_BUCKET, region: parsed.data.AWS_REGION }
    : null,
}
