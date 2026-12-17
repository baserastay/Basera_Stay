// One-off: makes the photos already on S3 web-sized (same rules as new uploads, see utils/compressImage.js).
//   npm run compress-photos            → dry run: lists what would change, changes nothing
//   npm run compress-photos -- --apply → does it
// Every photo keeps its key and URL (/media/<id>/<file>), so nothing in the database changes. The untouched
// original is first copied to "_originals/<key>" in the same bucket: a photo that already has that copy is skipped,
// so running it again is safe. Only photos used by the website (properties, hero, reviews…) are touched.
import { query, connectDB, disconnectDB } from '../config/db.js'
import { env } from '../config/env.js'
import { s3, objectKey, location } from '../utils/propertyStorage.js'
import { compressBuffer } from '../utils/compressImage.js'

const APPLY = process.argv.includes('--apply')
const MIN_BYTES = 400 * 1024 // smaller photos are already fine

if (!env.s3) { console.log('S3 is not set up: nothing to do'); process.exit(0) }
await connectDB(env.DATABASE_URL)
const { c, sdk } = await s3()

// every /media/<owner>/<file> the site uses (properties + settings: hero slides, reviews, …)
const rows = [...(await query('SELECT to_jsonb(p) AS j FROM properties p')).rows, ...(await query('SELECT to_jsonb(s) AS j FROM settings s')).rows]
const urls = new Set()
for (const r of rows) for (const m of JSON.stringify(r.j).matchAll(/\/media\/([a-z0-9]+)\/(\d+-[0-9a-f]{12}\.(?:jpe?g|png|webp|avif))/gi)) urls.add(`${m[1]}/${m[2]}`)
console.log(`${urls.size} photos in use · ${APPLY ? 'APPLYING' : 'dry run (add --apply to change them)'}`)

const body = async o => Buffer.from(await o.Body.transformToByteArray())
let before = 0, after = 0, done = 0, skipped = 0, failed = 0
for (const id of [...urls].sort()) {
  const [pid, file] = id.split('/')
  try {
    const Bucket = location(pid).Bucket, Key = await objectKey(pid, file), Backup = `_originals/${Key}`
    const head = await c.send(new sdk.HeadObjectCommand({ Bucket, Key }))
    if (head.Metadata?.compressed === '1') { skipped++; continue }
    if ((head.ContentLength ?? 0) < MIN_BYTES) { skipped++; continue }
    const input = await body(await c.send(new sdk.GetObjectCommand({ Bucket, Key })))
    const r = await compressBuffer(input, head.ContentType ?? 'image/jpeg')
    if (!r.changed) { skipped++; continue }
    before += input.length; after += r.buffer.length; done++
    console.log(`${APPLY ? '✔' : '·'} ${id}  ${(input.length / 1e6).toFixed(1)} MB → ${(r.buffer.length / 1e3).toFixed(0)} KB (${r.mimetype}, ${r.width}×${r.height})`)
    if (!APPLY) continue
    // 1) keep the original  2) replace it under the same key
    await c.send(new sdk.CopyObjectCommand({ Bucket, Key: Backup, CopySource: `${Bucket}/${Key.split('/').map(encodeURIComponent).join('/')}`, MetadataDirective: 'COPY' }))
    await c.send(new sdk.PutObjectCommand({
      Bucket, Key, Body: r.buffer, ContentLength: r.buffer.length, ContentType: r.mimetype,
      CacheControl: head.CacheControl ?? 'public, max-age=31536000, immutable', Metadata: { ...head.Metadata, compressed: '1' },
    }))
  } catch (e) { failed++; console.log(`✖ ${id}: ${e.name ?? ''} ${e.message}`) }
}
console.log(`\n${done} photos ${APPLY ? 'compressed' : 'would be compressed'}: ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB · ${skipped} already small · ${failed} failed`)
await disconnectDB()
process.exit(failed ? 1 : 0)
