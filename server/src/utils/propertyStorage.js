// Property photos/videos on AWS S3, kept separate per property.
//
// S3_BUCKET_MODE=per-property (default): every property gets its own bucket "<S3_BUCKET_PREFIX>-property-<id>".
//   On upload the bucket is checked (HeadBucket); if it does not exist it is created (private, encrypted) first.
// S3_BUCKET_MODE=shared: one bucket (S3_BUCKET), each property in its own folder named after it ("Raj Residency/").
//   The folder is chosen on the first upload (from the property name, cleaned) and saved in property_folders
//   by property id, so renaming a property later does not move or mix up its photos. Every uploaded file
//   gets a row in property_photos. Files uploaded before this (properties/<id>/) keep working.
//
// Files are saved under random names and never overwritten, so their URLs can be cached "forever".
// The website gets them as /media/<propertyId>/<file>: the API streams them from S3 with a 1-year cache header,
// and Next.js' image optimizer (lib/img.ts) resizes them to WebP and caches that for 30 days.
// Photos the admin removed (and that no backup still uses) are deleted from S3 by cleanupPropertyMedia().
import fs from 'node:fs'
import { env } from '../config/env.js'
import { query, newId, isDuplicate, tx } from '../config/db.js'
import { breaker, CircuitOpenError } from './breaker.js'
import { ApiError } from './ApiError.js'

const aws = breaker('Photo storage (S3)', { fails: 8, coolMs: 15_000 })

export const s3Enabled = () => !!env.s3
export const isPropertyId = v => typeof v === 'string' && /^\d{1,9}$/.test(v)
// 'site' = photos not tied to a property (hero slides, logos, reviews…). Only in shared-bucket mode (folder site/).
export const SITE = 'site'
const isOwner = v => isPropertyId(v) || (v === SITE && env.s3?.mode === 'shared')
export const siteToS3 = () => env.s3?.mode === 'shared'
export const isMediaFile = v => typeof v === 'string' && /^\d+-[0-9a-f]{12}\.[a-z0-9]{2,5}$/.test(v)
export const mediaUrl = (pid, file) => `/media/${pid}/${file}`
const CACHE = 'public, max-age=31536000, immutable'
const GRACE_MS = 24 * 60 * 60 * 1000 // a photo uploaded but not saved yet is kept at least this long

let sdk, client
export async function s3() {
  if (!client) {
    sdk = await import('@aws-sdk/client-s3')
    const c = new sdk.S3Client({ region: env.s3.region }), send = c.send.bind(c) // credentials: env vars / ~/.aws / IAM role (standard AWS chain)
    c.send = (...a) => aws(() => send(...a)) // also used by the SDK's own waiters
    client = c
  }
  return { c: client, sdk }
}

// Where a property's files live: { Bucket, prefix }
export function location(pid) {
  return env.s3.mode === 'shared'
    ? { Bucket: env.s3.bucket, prefix: pid === SITE ? `${SITE}/` : `properties/${pid}/` }
    : { Bucket: `${env.s3.bucketPrefix}-property-${pid}`, prefix: '' }
}

const ready = new Map() // bucket → Promise (checked/created once per process; parallel uploads share the check)
const notFound = e => e?.$metadata?.httpStatusCode === 404 || ['NotFound', 'NoSuchBucket'].includes(e?.name)

/** Makes sure the property's bucket exists: uses it if it does, creates it if it does not. */
export function ensureLocation(pid) {
  const { Bucket } = location(pid)
  if (env.s3.mode === 'shared') return Promise.resolve(Bucket)
  if (!ready.has(Bucket)) {
    const p = (async () => {
      const { c, sdk } = await s3()
      try { await c.send(new sdk.HeadBucketCommand({ Bucket })); return Bucket }
      catch (e) { if (!notFound(e)) throw e }
      try {
        await c.send(new sdk.CreateBucketCommand({ Bucket, ...(env.s3.region !== 'us-east-1' && { CreateBucketConfiguration: { LocationConstraint: env.s3.region } }) }))
      } catch (e) { if (e?.name !== 'BucketAlreadyOwnedByYou') throw e } // created by a parallel request
      await sdk.waitUntilBucketExists({ client: c, maxWaitTime: 60 }, { Bucket })
      // private: only this API reads it; visitors get the files through /media
      await c.send(new sdk.PutPublicAccessBlockCommand({ Bucket, PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true } }))
      await c.send(new sdk.PutBucketTaggingCommand({ Bucket, Tagging: { TagSet: [{ Key: 'app', Value: 'basera-stays' }, { Key: 'property', Value: pid }] } })).catch(() => {})
      console.log(`🪣 Created S3 bucket ${Bucket} for property ${pid}`)
      return Bucket
    })()
    ready.set(Bucket, p)
    p.catch(() => ready.delete(Bucket)) // try again on the next upload
  }
  return ready.get(Bucket)
}

/** The buckets photos may come from. `only` = asking about this one bucket: is it one of ours? */
export async function bucketsInUse(owner, only) {
  if (env.s3.mode === 'shared') return [env.s3.bucket]
  const start = `${env.s3.bucketPrefix}-property-`
  if (only) return only.startsWith(start) && isPropertyId(only.slice(start.length)) ? [only] : []
  const own = isPropertyId(owner) ? [location(owner).Bucket] : []
  // not allowed to list buckets: this property's own is enough
  const all = await listLocations().catch(e => { if (e?.$metadata?.httpStatusCode !== 403) throw e; return [] })
  return [...new Set([...own, ...all.map(pid => location(pid).Bucket)])]
}

/** Keeps a photo from the cleanup for as long as a new upload: it was chosen again, but the page is perhaps not saved yet */
export const holdMedia = url => query(`INSERT INTO media_holds (url, until) VALUES ($1, $2) ON CONFLICT (url) DO UPDATE SET until = EXCLUDED.until`, [url, new Date(Date.now() + GRACE_MS)])

// ---- Property folders (shared mode) ------------------------------------------------------------------------

/**
 * Folder name = the property's name exactly as in the admin panel ("Aravali Farm – A Unit of Basera Stay's").
 * Only characters that break or are unsafe in S3 keys are replaced: / (folder separator), \ { } [ ] ^ % ~ # | < > " `
 */
export function folderName(title, pid) {
  const n = String(title ?? '')
    .replace(/[\u0000-\u001f\u007f/\\#%|"<>{}[\]^~`]/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').trim().slice(0, 80).trim()
  return n || `Property ${pid}`
}

const folders = new Map() // propertyId → folder (cache; the table is the truth)
const renaming = new Map() // propertyId → Promise of a running folder rename
const uploading = new Map() // propertyId → Set of running uploads (a rename waits for them)
const s3Key = (Bucket, key) => `${Bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
const candidates = (name, code, pid) => [name, code ? `${name} (${code})` : null, `${name} (${pid})`].filter(Boolean)

/**
 * Keeps folder names in step with property names: a property renamed in the admin panel gets its folder
 * renamed too ("Raj Residency/" → "Raj Residency Deluxe/"). S3 has no rename, so every file is copied to the
 * new folder, the database is pointed at the copies, and only then the old files are deleted. The website's
 * links (/media/<id>/<file>) do not change. Uploads to that property wait until the rename is done.
 */
export async function syncPropertyFolders() {
  if (env.s3?.mode !== 'shared') return
  await removeDeletedPropertyFolders()
  const { rows } = await query(`SELECT f."propertyId", f.folder, p.title, p.code FROM property_folders f JOIN properties p ON p."publicId" = f."propertyId"`)
  const prefix = (await query(`SELECT contact->>'codePrefix' AS p FROM settings LIMIT 1`).catch(() => ({ rows: [] }))).rows[0]?.p
  const { codeOf } = await import('./propertyCode.js')
  for (const row of rows) {
    const pid = row.propertyId, code = codeOf({ code: row.code, publicId: pid }, prefix)
    const want = candidates(folderName(row.title, pid), code, pid)
    if (want.includes(row.folder)) continue // already matches the name (or its name + code, when two share a name)
    const job = renameFolder(pid, row.folder, want).catch(e => console.error(`Renaming the S3 folder of property ${pid} failed:`, e?.message ?? e))
    renaming.set(pid, job)
    await job
    renaming.delete(pid)
  }
}

/**
 * A property deleted permanently (not in the site, not in Recovery) loses its whole folder in the bucket:
 * every photo, the folder itself and their database rows. A property moved to Recovery keeps everything,
 * so a restore brings its photos back. A folder made by the Add-property wizard for a property that was
 * never saved is removed after 24 hours, except files somebody put into it by hand. While there is a draft of it
 * (Draft Properties) it stays.
 */
async function removeDeletedPropertyFolders() {
  await query(`UPDATE property_folders f SET saved = true FROM properties p WHERE p."publicId" = f."propertyId" AND NOT f.saved`)
  const { rows } = await query(`SELECT f."propertyId", f.folder, f.saved FROM property_folders f
    LEFT JOIN properties p ON p."publicId" = f."propertyId"
    WHERE p."publicId" IS NULL AND (f.saved OR f."createdAt" < now() - interval '24 hours')
      AND NOT EXISTS (SELECT 1 FROM property_drafts d WHERE d.id = f."propertyId")`)
  if (!rows.length) return
  const { c, sdk } = await s3()
  const Bucket = env.s3.bucket
  for (const { propertyId: pid, folder, saved } of rows) {
    try {
      await Promise.allSettled([...(uploading.get(pid) ?? [])])
      let token, n = 0
      do {
        const r = await c.send(new sdk.ListObjectsV2Command({ Bucket, Prefix: `${folder}/`, ContinuationToken: token }))
        const all = r.Contents ?? []
        const byHand = saved ? [] : all.filter(o => !o.Key.endsWith('/') && !isMediaFile(o.Key.split('/').pop()))
        const objs = all.filter(o => !byHand.includes(o) && !(byHand.length && o.Key.endsWith('/'))).map(o => ({ Key: o.Key }))
        if (objs.length) await c.send(new sdk.DeleteObjectsCommand({ Bucket, Delete: { Objects: objs, Quiet: true } }))
        n += objs.length
        token = r.NextContinuationToken
      } while (token)
      await tx(async () => {
        await query('DELETE FROM property_photos WHERE "propertyId" = $1', [pid])
        await query('DELETE FROM photo_hashes WHERE "propertyId" = $1', [pid])
        await query('DELETE FROM property_folders WHERE "propertyId" = $1', [pid])
      })
      folders.delete(pid)
      for (const k of [...keys.keys()]) if (k.startsWith(`${pid}/`)) keys.delete(k)
      console.log(`🗑️  Removed S3 folder "${folder}/" (${n} object(s)): property ${pid} ${saved ? 'was deleted permanently' : 'was never saved'}`)
    } catch (e) { console.error(`Removing the S3 folder of property ${pid} failed:`, e?.message ?? e) }
  }
}

async function renameFolder(pid, from, want) {
  await Promise.allSettled([...(uploading.get(pid) ?? [])])
  const taken = new Set((await query('SELECT folder FROM property_folders WHERE "propertyId" <> $1', [pid])).rows.map(r => r.folder))
  const to = want.find(n => !taken.has(n))
  if (!to) return
  const { c, sdk } = await s3()
  const Bucket = env.s3.bucket
  const old = []
  let token
  do {
    const r = await c.send(new sdk.ListObjectsV2Command({ Bucket, Prefix: `${from}/`, ContinuationToken: token }))
    old.push(...(r.Contents ?? []).map(o => o.Key))
    token = r.NextContinuationToken
  } while (token)
  const moved = k => `${to}/${k.slice(from.length + 1)}`
  // 1. copy (old files stay until the database points at the copies)
  for (let i = 0; i < old.length; i += 20)
    await Promise.all(old.slice(i, i + 20).map(k => c.send(new sdk.CopyObjectCommand({ Bucket, CopySource: s3Key(Bucket, k), Key: moved(k), MetadataDirective: 'COPY' }))))
  if (!old.includes(`${from}/`)) await c.send(new sdk.PutObjectCommand({ Bucket, Key: `${to}/`, Body: '', ContentLength: 0 }))
  // 2. database: folder + every photo's path, together
  await tx(async () => {
    await query('UPDATE property_folders SET folder = $2 WHERE "propertyId" = $1', [pid, to])
    await query(`UPDATE property_photos SET "storageKey" = $3 || substr("storageKey", length($2) + 1), "propertyName" = $4 WHERE "propertyId" = $1 AND "storageKey" LIKE $2 || '%'`, [pid, `${from}/`, `${to}/`, to])
  })
  folders.set(pid, to)
  for (const k of [...keys.keys()]) if (k.startsWith(`${pid}/`)) keys.delete(k)
  // 3. remove the old folder
  for (let i = 0; i < old.length; i += 1000)
    await c.send(new sdk.DeleteObjectsCommand({ Bucket, Delete: { Objects: old.slice(i, i + 1000).map(Key => ({ Key })), Quiet: true } }))
  console.log(`📁 Renamed S3 folder "${from}/" → "${to}/" (property ${pid}, ${old.length} object(s))`)
}

/**
 * The property's folder in the bucket. First time: picks a name (adds the code / id when another property
 * already has that name), saves it, and creates the folder in S3 if it does not exist yet.
 */
export async function ensureFolder(pid, { name, code } = {}) {
  await renaming.get(pid) // a rename of this folder is running: upload into the new name once it is done
  if (folders.has(pid)) return folders.get(pid)
  const found = (await query('SELECT folder FROM property_folders WHERE "propertyId" = $1', [pid])).rows[0]
  let folder = found?.folder
  if (!folder) {
    const base = folderName(name, pid)
    for (const candidate of candidates(base, code, pid)) {
      try {
        const r = await query('INSERT INTO property_folders ("propertyId", folder) VALUES ($1, $2) ON CONFLICT ("propertyId") DO NOTHING RETURNING folder', [pid, candidate])
        folder = r.rows[0]?.folder ?? (await query('SELECT folder FROM property_folders WHERE "propertyId" = $1', [pid])).rows[0].folder
        break
      } catch (e) { if (!isDuplicate(e)) throw e } // name used by another property → next candidate
    }
    if (!folder) throw new Error(`No free folder name for property ${pid}`)
  }
  const { c, sdk } = await s3()
  const Bucket = env.s3.bucket
  const exists = (await c.send(new sdk.ListObjectsV2Command({ Bucket, Prefix: `${folder}/`, MaxKeys: 1 }))).KeyCount > 0
  if (!exists) { // an empty "folder" object, so the folder shows in the S3 console right away
    await c.send(new sdk.PutObjectCommand({ Bucket, Key: `${folder}/`, Body: '', ContentLength: 0 }))
    console.log(`📁 Created S3 folder "${folder}/" for property ${pid}`)
  }
  folders.set(pid, folder)
  return folder
}

/** Name and code of a property: from the database, or (property not saved yet) what the admin panel sent. */
async function propertyInfo(pid, sent = {}) {
  const row = (await query('SELECT title, code FROM properties WHERE "publicId" = $1', [pid])).rows[0]
  const prefix = (await query(`SELECT contact->>'codePrefix' AS p FROM settings LIMIT 1`).catch(() => ({ rows: [] }))).rows[0]?.p
  const { codeOf } = await import('./propertyCode.js')
  const name = row?.title || sent.name || ''
  const code = codeOf({ code: row ? row.code : (sent.code ?? ''), publicId: pid }, prefix)
  return { name: folderName(name, pid), code }
}

/** Moves uploaded temp files (from multer) into the property's S3 location. Returns their /media URLs. */
export async function storePropertyFiles(pid, files, sent = {}) {
  const { c, sdk } = await s3()
  try {
    if (env.s3.mode !== 'shared' || pid === SITE) {
      await ensureLocation(pid)
      const { Bucket, prefix } = location(pid)
      await Promise.all(files.map(f => c.send(new sdk.PutObjectCommand({
        Bucket, Key: prefix + f.filename, Body: fs.createReadStream(f.path), ContentLength: f.size,
        ContentType: f.mimetype, CacheControl: CACHE, Metadata: { property: pid },
      }))))
      return files.map(f => mediaUrl(pid, f.filename))
    }
    const info = await propertyInfo(pid, sent)
    let done
    const running = new Promise(res => { done = res })
    await renaming.get(pid)
    if (!uploading.has(pid)) uploading.set(pid, new Set())
    uploading.get(pid).add(running)
    try { return await putInFolder(pid, files, info) } finally { uploading.get(pid)?.delete(running); done() }
  } finally {
    await Promise.all(files.map(f => fs.promises.unlink(f.path).catch(() => {})))
  }
}

async function putInFolder(pid, files, info) {
  const { c, sdk } = await s3()
  {
    const folder = await ensureFolder(pid, info)
    const Bucket = env.s3.bucket
    const key = f => `${folder}/${f.filename}`
    const results = await Promise.allSettled(files.map(f => c.send(new sdk.PutObjectCommand({
      Bucket, Key: key(f), Body: fs.createReadStream(f.path), ContentLength: f.size,
      ContentType: f.mimetype, CacheControl: CACHE, Metadata: { property: pid, code: info.code },
    }))))
    const failed = results.find(r => r.status === 'rejected')
    if (failed) { // all or nothing: remove the ones that did go up
      await Promise.all(files.filter((_, i) => results[i].status === 'fulfilled').map(f => c.send(new sdk.DeleteObjectCommand({ Bucket, Key: key(f) })).catch(() => {})))
      throw failed.reason
    }
    for (const f of files) {
      await query(`INSERT INTO property_photos (id, "propertyId", "propertyCode", "propertyName", "originalName", file, "storageKey", url)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [newId(), pid, info.code, info.name, String(f.originalname ?? '').slice(0, 300), f.filename, key(f), mediaUrl(pid, f.filename)])
      keys.set(`${pid}/${f.filename}`, key(f))
    }
    return files.map(f => mediaUrl(pid, f.filename))
  }
}

const keys = new Map() // "<pid>/<file>" → S3 key (cache for /media requests)
export async function objectKey(pid, file) {
  const id = `${pid}/${file}`
  if (keys.has(id)) return keys.get(id)
  let k
  if (env.s3.mode === 'shared' && pid !== SITE)
    k = (await query('SELECT "storageKey" FROM property_photos WHERE "propertyId" = $1 AND file = $2', [pid, file])).rows[0]?.storageKey
  k ??= location(pid).prefix + file // files from before folders (properties/<id>/…) and per-property buckets
  if (keys.size > 20000) keys.clear()
  keys.set(id, k)
  return k
}

/** Streams /media/<pid>/<file> from S3 (with ETag / 304 support). */
export async function sendPropertyFile(req, res, next) {
  const { pid, file } = req.params
  if (!s3Enabled() || !isOwner(pid) || !isMediaFile(file)) return res.status(404).end()
  try {
    const { c, sdk } = await s3()
    const { Bucket } = location(pid)
    const Key = await objectKey(pid, file)
    const range = req.headers.range // videos: let the browser seek
    const o = await c.send(new sdk.GetObjectCommand({ Bucket, Key, IfNoneMatch: req.headers['if-none-match'], ...(range && { Range: range }) }))
    res.status(range && o.ContentRange ? 206 : 200).set({
      'Content-Type': o.ContentType ?? 'application/octet-stream', 'Cache-Control': CACHE, ETag: o.ETag, 'Accept-Ranges': 'bytes',
      ...(o.ContentLength != null && { 'Content-Length': String(o.ContentLength) }), ...(o.ContentRange && { 'Content-Range': o.ContentRange }),
      'X-Content-Type-Options': 'nosniff',
    })
    o.Body.on('error', () => res.destroy())
    o.Body.pipe(res)
  } catch (e) {
    const s = e?.$metadata?.httpStatusCode
    if (s === 304) return res.status(304).set('Cache-Control', CACHE).end()
    if (s === 404 || s === 403 || notFound(e) || e?.name === 'NoSuchKey') return res.status(404).set('Cache-Control', 'no-store').end()
    if (s === 416) return res.status(416).end()
    if (e instanceof CircuitOpenError) return next(new ApiError(503, 'Photos are not available right now. Please try again in a moment.'))
    next(e)
  }
}

// ---- Cleanup: delete files nobody uses any more -------------------------------------------------------------

async function listLocations() {
  const { c, sdk } = await s3()
  if (env.s3.mode === 'shared') {
    const out = []
    let token
    do {
      const r = await c.send(new sdk.ListObjectsV2Command({ Bucket: env.s3.bucket, Prefix: 'properties/', Delimiter: '/', ContinuationToken: token }))
      for (const p of r.CommonPrefixes ?? []) { const pid = p.Prefix.split('/')[1]; if (isPropertyId(pid)) out.push(pid) }
      token = r.NextContinuationToken
    } while (token)
    out.push(SITE)
    return out
  }
  const start = `${env.s3.bucketPrefix}-property-`
  const r = await c.send(new sdk.ListBucketsCommand({}))
  return (r.Buckets ?? []).map(b => b.Name).filter(n => n.startsWith(start)).map(n => n.slice(start.length)).filter(isPropertyId)
}

async function listObjects(pid) {
  const { c, sdk } = await s3()
  const { Bucket, prefix } = location(pid)
  const out = []
  let token
  do {
    const r = await c.send(new sdk.ListObjectsV2Command({ Bucket, Prefix: prefix || undefined, ContinuationToken: token }))
    out.push(...(r.Contents ?? []))
    token = r.NextContinuationToken
  } while (token)
  return out
}

/**
 * Deletes S3 files that are no longer used: not in the live site, not in Recovery, not in any backup,
 * and older than GRACE_MS (so a photo uploaded but not saved yet survives). Files somebody put into the bucket
 * by hand (any other name than the website gives) are never deleted here. A property bucket that ends
 * up empty and is not used anywhere (property deleted permanently) is removed as well.
 * `referenced` = text that contains every URL in use (JSON of the site content + backups).
 */
export async function cleanupPropertyMedia(referenced) {
  if (!s3Enabled()) return
  const { c, sdk } = await s3()
  const now = Date.now()
  await query('DELETE FROM media_holds WHERE until < now()')
  const held = new Set((await query('SELECT url FROM media_holds')).rows.map(r => r.url))
  const inUse = url => held.has(url) || referenced.includes(url)
  const forget = (pid, files) => query('DELETE FROM photo_hashes WHERE "propertyId" = $1 AND file = ANY($2)', [pid, files])
  if (env.s3.mode === 'shared') { // files in property folders (property_photos)
    const { rows } = await query(`SELECT id, "propertyId", file, "storageKey", "uploadedAt" FROM property_photos WHERE "uploadedAt" < $1`, [new Date(now - GRACE_MS)])
    const unused = rows.filter(p => !inUse(mediaUrl(p.propertyId, p.file)))
    for (let i = 0; i < unused.length; i += 1000) {
      const part = unused.slice(i, i + 1000)
      const r = await c.send(new sdk.DeleteObjectsCommand({ Bucket: env.s3.bucket, Delete: { Objects: part.map(p => ({ Key: p.storageKey })), Quiet: true } }))
      const failed = new Set((r.Errors ?? []).map(e => e.Key))
      const done = part.filter(p => !failed.has(p.storageKey))
      if (done.length) await query('DELETE FROM property_photos WHERE id = ANY($1)', [done.map(p => p.id)])
      for (const p of done) { keys.delete(`${p.propertyId}/${p.file}`); await forget(p.propertyId, [p.file]) }
      if (done.length) console.log(`🧹 Removed ${done.length} unused photo(s) from property folders in S3`)
      if (failed.size) console.error(`S3 cleanup: ${failed.size} photo(s) could not be deleted, will retry`)
    }
  }
  for (const pid of await listLocations()) {
    try {
      const { Bucket, prefix } = location(pid)
      const objects = await listObjects(pid)
      // only names the website gives: _originals/ (untouched copies kept by `npm run compress-photos`) and files put there by hand stay
      const unused = objects.filter(o => isMediaFile(o.Key.slice(prefix.length)) && !inUse(mediaUrl(pid, o.Key.slice(prefix.length))) && now - new Date(o.LastModified).getTime() > GRACE_MS)
      for (let i = 0; i < unused.length; i += 1000)
        await c.send(new sdk.DeleteObjectsCommand({ Bucket, Delete: { Objects: unused.slice(i, i + 1000).map(o => ({ Key: o.Key })), Quiet: true } }))
      if (unused.length) await forget(pid, unused.map(o => o.Key.slice(prefix.length)))
      if (unused.length) console.log(`🧹 Removed ${unused.length} unused file(s) of property ${pid} from S3`)
      if (env.s3.mode !== 'shared' && unused.length === objects.length && !referenced.includes(`/media/${pid}/`)) {
        await c.send(new sdk.DeleteBucketCommand({ Bucket }))
        ready.delete(Bucket)
        console.log(`🧹 Removed empty S3 bucket ${Bucket} (property ${pid} no longer exists)`)
      }
    } catch (e) { console.error(`S3 cleanup of property ${pid} failed:`, e?.message ?? e) }
  }
}
