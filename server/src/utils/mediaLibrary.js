// "Choose from S3" and the duplicate check.
//
// The bucket itself is the truth: it is listed every time, so a photo somebody put there by hand (AWS console) is
// found at once. Three kinds of files can be in it:
//   - photos of the website: random name, linked as /media/<propertyId>/<file>
//   - photos put there by hand: any name, any folder. The website never links or deletes them; choosing one stores a
//     web-sized copy (location data removed) for that property
//   - anything else (documents, backups…): never shown
//
// Is a photo already there? Compared by content, never by name. Surely the same:
//   - with the file in S3 (S3 lists size + MD5): the photo as chosen, and the photo as the website would store it
//   - with the fingerprint of the original, kept for every photo uploaded or chosen since this exists (photo_hashes)
// Probably the same (photo_looks): it looks the same, but is another file. A WhatsApp copy, another size, PNG instead of
// JPG, or a photo stored by an older version of the website. The admin is always asked about these (`alike`)
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import sharp from 'sharp'
import { env } from '../config/env.js'
import { alone, query } from '../config/db.js'
import { ApiError } from './ApiError.js'
import { compressUploads } from './compressImage.js'
import { EXT, firstBytes, kindOf, realType } from './mediaTypes.js'
import { SITE, bucketsInUse, holdMedia, isMediaFile, isPropertyId, mediaUrl, s3, s3Enabled, siteToS3, storePropertyFiles } from './propertyStorage.js'

const ORIGINALS = '_originals/' // untouched copies made by `npm run compress-photos`
const MAX_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024
const PREVIEW_MAX_BYTES = 60 * 1024 * 1024
const LIST_MAX = 5000
const gone = e => e?.$metadata?.httpStatusCode === 404 || ['NoSuchKey', 'NotFound', 'NoSuchBucket'].includes(e?.name)
const label = f => f.originalname || f.filename

// ---- one at a time ------------------------------------------------------------------------------------------

/** At most n running at once, the rest wait */
function limit(n) {
  let running = 0
  const waiting = []
  return async fn => {
    if (running >= n) await new Promise(r => waiting.push(r)); else running++
    try { return await fn() } finally { const next = waiting.shift(); if (next) next(); else running-- }
  }
}
const chains = new Map() // owner → the last job in line
const locks = limit(4) // each holds a database connection (the pool has 10)
/** Checking and storing for one property never overlap (also between servers), so the same photo sent twice at once is stored once */
function inLine(owner, fn) {
  const number = crypto.createHash('sha256').update(`media:${owner}`).digest().readBigInt64BE(0).toString()
  const job = (chains.get(owner) ?? Promise.resolve()).then(() => locks(() => alone(number, fn)))
  const end = job.catch(() => {}).then(() => { if (chains.get(owner) === end) chains.delete(owner) })
  chains.set(owner, end)
  return job
}

// ---- what is in S3 ------------------------------------------------------------------------------------------

async function listBucket(Bucket) {
  const { c, sdk } = await s3()
  const out = []
  let token
  do {
    const r = await c.send(new sdk.ListObjectsV2Command({ Bucket, ContinuationToken: token }))
    for (const o of r.Contents ?? []) if (o.Size > 0 && !o.Key.endsWith('/')) out.push({ bucket: Bucket, key: o.Key, size: o.Size, etag: (o.ETag ?? '').replace(/"/g, ''), date: o.LastModified })
    token = r.NextContinuationToken
  } while (token)
  return out
}

/** Every photo/video in S3, with the website's address (url) and owner when it is one of the website's own files */
async function listMedia(owner) {
  const buckets = await bucketsInUse(owner)
  const lists = await Promise.all(buckets.map(b => listBucket(b).catch(e => { if (gone(e)) return []; throw e })))
  const objects = lists.flat().filter(o => kindOf(o.key))
  const [photos, folders, props] = await Promise.all([
    query('SELECT "propertyId", "originalName", file, "storageKey" FROM property_photos'),
    query('SELECT "propertyId", folder FROM property_folders'),
    query('SELECT "publicId", title FROM properties'),
  ])
  const byKey = new Map(photos.rows.map(p => [p.storageKey, p]))
  const byFolder = new Map(folders.rows.map(f => [f.folder, f.propertyId]))
  const titles = new Map(props.rows.map(p => [String(p.publicId), p.title]))
  for (const o of objects) {
    const base = path.posix.basename(o.key)
    Object.assign(o, { name: base, folder: o.key.slice(0, -base.length).replace(/\/$/, ''), backup: o.key.startsWith(ORIGINALS) })
    if (o.backup) { if (isMediaFile(base)) o.file = base; continue }
    if (env.s3.mode === 'shared') {
      const row = byKey.get(o.key), old = /^properties\/(\d{1,9})\/([^/]+)$/.exec(o.key), site = /^site\/([^/]+)$/.exec(o.key)
      if (row) Object.assign(o, { owner: row.propertyId, file: row.file, name: row.originalName || base, own: true })
      else if (old && isMediaFile(old[2])) Object.assign(o, { owner: old[1], file: old[2], own: true })
      else if (site && isMediaFile(site[1])) Object.assign(o, { owner: SITE, file: site[1], own: true })
      else o.owner = old?.[1] ?? (site ? SITE : byFolder.get(o.key.split('/')[0])) // by hand, inside a property's folder
    } else {
      o.owner = o.bucket.slice(`${env.s3.bucketPrefix}-property-`.length)
      if (isMediaFile(o.key)) Object.assign(o, { file: o.key, own: true })
    }
    if (o.own) o.url = mediaUrl(o.owner, o.file)
    o.place = o.owner === SITE ? 'Website photos' : titles.get(o.owner) || o.folder || 'S3 bucket'
  }
  return objects
}

const previewOf = o => o.url ?? `/api/media/preview?${new URLSearchParams({ bucket: o.bucket, key: o.key, v: o.etag })}`
const publicItem = (o, owner) => ({
  bucket: o.bucket, key: o.key, name: o.name, folder: o.folder, place: o.place, size: o.size, date: o.date, kind: kindOf(o.key),
  mine: !!owner && o.owner === owner, byHand: !o.own, ...(o.url && { url: o.url }), preview: previewOf(o),
  ...(kindOf(o.key) === 'unsupported' ? { problem: 'This photo type does not work on websites. Save it as JPG first.' }
    : o.size > MAX_BYTES ? { problem: `Larger than ${env.MAX_UPLOAD_MB} MB` } : {}),
})

/** For the "Choose from S3" window: this property's photos first, then the newest */
export async function listLibrary(owner) {
  if (!s3Enabled()) return { enabled: false, items: [] }
  const all = (await listMedia(owner)).filter(o => !o.backup)
  all.sort((a, b) => (b.owner === owner) - (a.owner === owner) || new Date(b.date) - new Date(a.date))
  return { enabled: true, items: all.slice(0, LIST_MAX).map(o => publicItem(o, owner)), total: all.length }
}

// ---- is this photo already there? ---------------------------------------------------------------------------

async function digest(file) {
  const sha = crypto.createHash('sha256'), md5 = crypto.createHash('md5')
  for await (const part of fs.createReadStream(file)) { sha.update(part); md5.update(part) }
  return { sha256: sha.digest('hex'), md5: md5.digest('hex'), size: (await fs.promises.stat(file)).size }
}
/** Remembers what the file was before it is made web-sized */
export async function fingerprint(files = []) { for (const f of files) f.prints = [await digest(f.path)] }
/** …and what it became */
async function fingerprintStored(f) { const d = await digest(f.path); if (d.sha256 !== f.prints[0].sha256) f.prints.push(d) }

async function sameContent(o, prints) {
  const near = prints.filter(p => p.size === o.size)
  if (!near.length) return false
  if (near.some(p => p.md5 === o.etag)) return true
  // Large files (sent in parts) and KMS-encrypted ones have no MD5 in S3: same size → read it once and compare
  o.sha256 ??= (async () => {
    const { c, sdk } = await s3(), sha = crypto.createHash('sha256')
    for await (const part of (await c.send(new sdk.GetObjectCommand({ Bucket: o.bucket, Key: o.key }))).Body) sha.update(part)
    return sha.digest('hex')
  })().catch(e => { if (gone(e)) return ''; throw e })
  const sha = await o.sha256
  return near.some(p => p.sha256 === sha)
}

/** The same photo in S3, or undefined. Best answer first: already this property's, then put there by hand, then another property's */
async function findSame(prints, objects, owner) {
  const { rows } = await query('SELECT "propertyId", file FROM photo_hashes WHERE sha256 = ANY($1)', [prints.map(p => p.sha256)])
  const known = new Set(rows.map(r => mediaUrl(r.propertyId, r.file)))
  const found = new Set()
  for (const o of objects) {
    if (o.url && known.has(o.url)) { found.add(o); continue }
    if (!await sameContent(o, prints)) continue
    if (!o.backup) found.add(o)
    else { const live = o.file && objects.find(x => x.own && x.file === o.file); if (live) found.add(live) } // an untouched copy → the photo made from it
  }
  const rank = o => (o.own && o.owner === owner ? 0 : !o.own ? (o.owner === owner ? 1 : 2) : 3)
  return [...found].sort((a, b) => rank(a) - rank(b))[0]
}

// ---- does it look like one that is there? --------------------------------------------------------------------
// Measured on 100 original photos of this website: the same photo differs by at most 3 (of 255), another photo by 23 or more.
const SIDE = 16, ALIKE = 5, PLAIN = 3
const LOOK_WAIT_MS = 20_000 // an upload waits this long for photos that were never looked at (once, after an update)

/** { ratio, look } of a photo (path or Buffer); null = not a photo that can be read */
async function lookOf(input) {
  try {
    const open = () => sharp(input, { limitInputPixels: 120_000_000 }), m = await open().metadata()
    if ((m.pages ?? 1) > 1) return null // animated: the first frame says too little
    const turned = (m.orientation ?? 1) >= 5
    const look = await open().rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').resize(SIDE, SIDE, { fit: 'fill', fastShrinkOnLoad: false /* the quick way changes the colours of some WebP photos */ }).removeAlpha().raw().toBuffer()
    return look.length === SIDE * SIDE * 3 ? { ratio: turned ? m.height / m.width : m.width / m.height, look } : null
  } catch { return null }
}
/** Average difference of two looks; Infinity when there is too little to see (one plain colour, a logo in the middle of white…) to be sure */
function lookDiff(a, b) {
  let d = 0, spread = 0
  const mean = [0, 0, 0]
  for (let i = 0; i < a.length; i++) mean[i % 3] += a[i] / (a.length / 3)
  for (let i = 0; i < a.length; i++) { d += Math.abs(a[i] - b[i]); spread += Math.abs(a[i] - mean[i % 3]) }
  d /= a.length; spread /= a.length
  return spread < PLAIN || d > spread * 0.2 ? Infinity : d
}
const saveLook = (etag, size, l) => query('INSERT INTO photo_looks (etag, size, ratio, look) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [etag, size, l?.ratio ?? null, l?.look ?? null])

let learning = null
/** Looks at every photo in S3 that was not looked at yet. One run at a time; a photo that cannot be fetched now is tried again next time */
function learnLooks(objects) {
  return learning ??= (async () => {
    const { rows } = await query('SELECT etag, size::float8 AS size FROM photo_looks')
    const known = new Set(rows.map(r => `${r.etag}/${r.size}`)), todo = []
    for (const o of objects) {
      const id = `${o.etag}/${o.size}`
      if (kindOf(o.key) !== 'image' || o.backup || known.has(id)) continue
      known.add(id); todo.push(o)
    }
    const { c, sdk } = await s3()
    await Promise.all([1, 2].map(async () => {
      for (let o; (o = todo.shift());) {
        try {
          if (o.size > PREVIEW_MAX_BYTES) { await saveLook(o.etag, o.size, null); continue }
          const body = (await c.send(new sdk.GetObjectCommand({ Bucket: o.bucket, Key: o.key }))).Body
          await saveLook(o.etag, o.size, await lookOf(Buffer.from(await body.transformToByteArray())))
        } catch (e) { if (!gone(e)) throw e }
      }
    }))
  })().finally(() => { learning = null })
}
/** In the background after a change of the website: ready before the next upload, and nothing kept of photos that are gone */
export async function refreshLooks() {
  if (!s3Enabled()) return
  const start = new Date(), objects = await listMedia('')
  await learnLooks(objects)
  // a photo stored while this ran is not in the list, but its look is simply taken again
  if (objects.every(o => new Date(o.date) < start)) await query('DELETE FROM photo_looks WHERE NOT (etag = ANY($1))', [objects.map(o => o.etag)])
}

/** The photo in S3 that looks the same, or undefined: this property's first, then the closest */
async function findAlike(l, objects, owner) {
  if (!l) return
  const { rows } = await query('SELECT etag, size::float8 AS size, look FROM photo_looks WHERE ratio BETWEEN $1 AND $2 AND look IS NOT NULL', [l.ratio * 0.97, l.ratio * 1.03])
  const near = new Map()
  for (const r of rows) { const d = lookDiff(l.look, r.look); if (d <= ALIKE) near.set(`${r.etag}/${r.size}`, d) }
  const d = o => near.get(`${o.etag}/${o.size}`)
  return objects.filter(o => !o.backup && d(o) !== undefined).sort((a, b) => (b.owner === owner) - (a.owner === owner) || d(a) - d(b))[0]
}

async function remember(owner, file, prints) {
  for (const sha of new Set(prints.map(p => p.sha256)))
    await query('INSERT INTO photo_hashes (sha256, "propertyId", file) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [sha, owner, file])
}
const drop = files => Promise.all(files.map(f => fs.promises.unlink(f.path).catch(() => {})))

/**
 * Stores the files of one upload that are not in S3 yet.
 * Answers per file, in the order they were chosen: { name, url } or { name, duplicate: <the photo in S3> };
 * `repeated` = the same photo was chosen twice in this upload (stored once).
 * `alike` with a duplicate: it only looks the same, so ask; `anyway` = the admin wants it stored although it looks the same.
 */
export async function storeNewFiles(owner, files, sent, anyway = false) {
  try {
    if (!anyway) { // never a reason for an upload to fail
      const learn = listMedia(owner).then(learnLooks).catch(e => console.warn('Looking at the photos in S3:', e?.message ?? e))
      await Promise.race([learn, new Promise(r => setTimeout(r, LOOK_WAIT_MS).unref())])
    }
    for (const f of files) f.look = f.mimetype.startsWith('image/') ? await lookOf(f.path) : null
    return await inLine(owner, async () => {
      const objects = await listMedia(owner)
      const out = [], fresh = []
      for (const f of files) {
        await fingerprintStored(f)
        const twin = fresh.find(x => x.f.prints[0].sha256 === f.prints[0].sha256)
        if (twin) { out.push({ name: label(f), twin, repeated: true }); continue }
        const same = await findSame(f.prints, objects, owner)
        if (same) { out.push({ name: label(f), duplicate: publicItem(same, owner) }); continue }
        const alike = !anyway && await findAlike(f.look, objects, owner)
        if (alike) { out.push({ name: label(f), duplicate: publicItem(alike, owner), alike: true }); continue }
        const entry = { f }
        fresh.push(entry)
        out.push({ name: label(f), twin: entry })
      }
      if (fresh.length) {
        const urls = await storePropertyFiles(owner, fresh.map(x => x.f), sent)
        for (const [i, x] of fresh.entries()) { x.url = urls[i]; await remember(owner, x.f.filename, x.f.prints); const p = x.f.prints.at(-1); if (x.f.look) await saveLook(p.md5, p.size, x.f.look) }
      }
      return out.map(({ twin, ...r }) => (twin ? { ...r, url: twin.url } : r))
    })
  } finally { await drop(files) }
}

// ---- using a photo that is in S3 ----------------------------------------------------------------------------

const allowed = async (owner, bucket, key) => kindOf(key) && !key.startsWith(ORIGINALS) && (await bucketsInUse(owner, bucket)).includes(bucket)
const notThere = () => ApiError.notFound('This photo is no longer in S3. Open the list again to see what is there now.')

/**
 * Makes a photo in S3 usable for a property ('' = a photo of the website itself). Returns its address.
 * One of this property's own photos: the same file is used again. Anything else: the property gets its own copy, so
 * deleting the other property, or the file somebody put there by hand, never takes the photo off this one.
 */
export async function useFromS3(owner, { bucket, key }, sent) {
  if (!s3Enabled()) throw ApiError.badRequest('S3 is not set up on this server.')
  if (!await allowed(owner, bucket, key)) throw ApiError.badRequest('This file cannot be used as a photo.')
  if (kindOf(key) === 'unsupported') throw ApiError.badRequest('This photo type (HEIC, TIFF, BMP) does not work on websites. Save it as JPG and upload that.')
  const target = owner || (siteToS3() ? SITE : '')
  return inLine(target || 'disk', async () => {
    const { c, sdk } = await s3()
    const objects = await listMedia(owner)
    const source = objects.find(o => o.bucket === bucket && o.key === key)
    if (!source) throw notThere()
    if (source.size > MAX_BYTES) throw ApiError.badRequest(`This file is too large (max ${env.MAX_UPLOAD_MB} MB).`)
    /** uses a file the property already has: kept for a day even if it is on no page yet, then checked to be still there */
    const reuse = async o => {
      await holdMedia(o.url)
      try { await c.send(new sdk.HeadObjectCommand({ Bucket: o.bucket, Key: o.key })) } catch (e) { throw gone(e) ? notThere() : e }
      return o.url
    }
    if (source.own && target && source.owner === target) return reuse(source)

    const f = { path: path.join(env.uploadDir, `from-s3-${crypto.randomBytes(12).toString('hex')}`), originalname: source.name }
    try {
      let o
      try { o = await c.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key })) } catch (e) { throw gone(e) ? notThere() : e }
      await pipeline(o.Body, fs.createWriteStream(f.path))
      const mimetype = realType(key, await firstBytes(f))
      if (!mimetype) throw ApiError.badRequest(`“${source.name}” is not a real photo or video, or its type does not work on websites (for example an iPhone HEIC photo renamed to .jpg).`)
      const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[mimetype]}`, dest = path.join(env.uploadDir, filename)
      await fs.promises.rename(f.path, dest)
      Object.assign(f, { path: dest, filename, mimetype, size: source.size })
      await fingerprint([f])
      if (!source.own) await compressUploads([f]) // the website's own files are web-sized already
      await fingerprintStored(f)
      if (!target) return `/uploads/${f.filename}` // one bucket per property: photos of no property live on the server's disk
      const have = await findSame(f.prints, objects.filter(x => x.backup || (x.own && x.owner === target)), target)
      if (have) { const url = await reuse(have); await drop([f]); await remember(target, have.file, f.prints); return url }
      const [url] = await storePropertyFiles(target, [f], sent)
      await remember(target, f.filename, f.prints)
      // the copy is also recognised by the original the first photo was made from
      if (source.own) await query('INSERT INTO photo_hashes (sha256, "propertyId", file) SELECT sha256, $1, $2 FROM photo_hashes WHERE "propertyId" = $3 AND file = $4 ON CONFLICT DO NOTHING', [target, f.filename, source.owner, source.file])
      return url
    } catch (e) { await drop([f]); throw e }
  })
}

const small = limit(2) // making small copies must not slow the website down
/** A small copy of a photo put in S3 by hand (the original can be 15 MB, and only the admin panel may see it) */
export async function previewFromS3({ bucket, key }, stillWanted) {
  if (!s3Enabled() || kindOf(key) !== 'image' || !await allowed('', bucket, key)) throw ApiError.notFound('No preview')
  return small(async () => {
    if (!stillWanted()) return null
    const { c, sdk } = await s3()
    let input
    try {
      const o = await c.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key }))
      if (o.ContentLength > PREVIEW_MAX_BYTES) { o.Body.destroy(); throw ApiError.notFound('No preview') }
      input = Buffer.from(await o.Body.transformToByteArray())
    } catch (e) { throw gone(e) ? ApiError.notFound('No preview') : e }
    try { return await sharp(input, { limitInputPixels: 120_000_000 }).rotate().resize(400, 400, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer() }
    catch { throw ApiError.notFound('No preview') } // broken file
  })
}

export const ownerOf = v => { const p = typeof v === 'string' ? v.trim() : ''; if (p && !isPropertyId(p)) throw ApiError.badRequest('Invalid property id'); return p }
