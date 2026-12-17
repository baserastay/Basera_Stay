// Image/video uploads saved to UPLOAD_DIR with random names (original names are never trusted).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import multer from 'multer'
import { env } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'
import { compressUploads } from '../utils/compressImage.js'
import { s3Enabled, siteToS3, SITE, isPropertyId, storePropertyFiles } from '../utils/propertyStorage.js'

fs.mkdirSync(env.uploadDir, { recursive: true })

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }

// Same as multer.diskStorage, plus: when an upload is cut off mid-file, the half-written file is closed and removed
// (diskStorage leaves it on disk with its file handle open).
const storage = {
  _handleFile(_req, file, cb) {
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[file.mimetype]}`
    const dest = path.join(env.uploadDir, filename)
    const out = fs.createWriteStream(dest)
    file.stream.on('error', () => { out.once('close', () => fs.unlink(dest, () => {})); out.destroy() })
    out.on('error', cb)
    out.on('finish', () => cb(null, { destination: env.uploadDir, filename, path: dest, size: out.bytesWritten }))
    file.stream.pipe(out)
  },
  _removeFile(_req, file, cb) { fs.unlink(file.path, cb) },
}

const multerUpload = multer({
  storage,
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 30 },
  fileFilter: (_req, file, cb) => {
    if (/[\u0000-\u001f\u007f]/.test(file.originalname ?? '')) return cb(ApiError.badRequest('Invalid file name'))
    EXT[file.mimetype] ? cb(null, true) : cb(ApiError.badRequest(`Only JPG, PNG, WebP, GIF, AVIF images and MP4, WebM, MOV videos are allowed (${file.originalname})`))
  },
})

// The browser only *claims* a type. Check the first bytes really are that kind of image/video.
const at = (b, offset, text) => b.subarray(offset, offset + text.length).toString('latin1') === text
const isoBox = b => ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'].some(t => at(b, 4, t)) // MP4 / MOV / AVIF container
const MAGIC = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => at(b, 0, '\x89PNG\r\n\x1a\n'),
  'image/gif': b => at(b, 0, 'GIF87a') || at(b, 0, 'GIF89a'),
  'image/webp': b => at(b, 0, 'RIFF') && at(b, 8, 'WEBP'),
  'image/avif': b => at(b, 4, 'ftyp') && ['avif', 'avis', 'mif1', 'msf1'].some(t => at(b, 8, t)),
  'video/mp4': isoBox,
  'video/quicktime': isoBox,
  'video/webm': b => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
}
async function firstBytes(file) {
  const fh = await fs.promises.open(file.path, 'r')
  try { const { buffer, bytesRead } = await fh.read(Buffer.alloc(16), 0, 16, 0); return buffer.subarray(0, bytesRead) } finally { await fh.close() }
}
async function checkContents(req, _res, next) {
  try {
    for (const f of req.files ?? []) {
      if (!f.size) throw ApiError.badRequest(`The file is empty (${f.originalname})`)
      if (!MAGIC[f.mimetype](await firstBytes(f))) throw ApiError.badRequest(`This file is not a real ${f.mimetype.split('/')[0]} of the type it claims to be (${f.originalname})`)
    }
    next()
  } catch (e) { next(e) } // the error handler removes every file of the batch
}

// multer 1.x bug: on a cut-off upload it reports the error, removes its listeners from the multipart parser,
// and then the parser emits a second 'error' that nobody listens to → Node treats that as fatal and the whole API stops.
// Keep one listener on the parser so that late error is ignored. (multer 2.x fixes this; remove after upgrading.)
function surviveLateParserError(req) {
  const pipe = req.pipe
  req.pipe = function (parser, ...rest) {
    const removeAll = parser.removeAllListeners
    parser.removeAllListeners = function (...a) { removeAll.apply(this, a); this.on('error', () => {}); return this }
    return pipe.call(this, parser, ...rest)
  }
}

// upload.array(field, max): multer + content check. A broken upload request (bad multipart, no boundary…) is the client's fault → 400.
export const upload = {
  array: (field, max) => [
    (req, res, next) => {
      surviveLateParserError(req)
      multerUpload.array(field, max)(req, res, err =>
        next(err && !(err instanceof multer.MulterError) && !(err instanceof ApiError) && !err.syscall ? ApiError.badRequest('Invalid upload. Send the files as multipart/form-data.') : err))
    },
    checkContents,
    // photos are made web-sized here, before storeUploads() puts them on S3 / disk
    (req, _res, next) => compressUploads(req.files).then(() => next(), next),
  ],
}

export const publicUrl = file => `/uploads/${path.basename(file.path)}`

// After upload.array(): photos of a property (form field "property" = its id) go to that property's S3 bucket
// when S3 is set up; everything else (hero slides, logos, reviews…) goes to the site/ folder of the shared
// bucket (S3_BUCKET_MODE=shared), or stays on disk under /uploads in per-property mode / without S3.
export async function storeUploads(req) {
  const pid = typeof req.body?.property === 'string' ? req.body.property.trim() : ''
  if (pid && !isPropertyId(pid)) throw ApiError.badRequest('Invalid property id')
  if (pid && s3Enabled()) {
    // name/code the admin panel sent: only used for a property that is not saved yet (the database wins otherwise)
    const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : '')
    return storePropertyFiles(pid, req.files, { name: text(req.body?.propertyName, 200), code: text(req.body?.propertyCode, 20).toUpperCase() })
  }
  if (!pid && siteToS3()) return storePropertyFiles(SITE, req.files)
  return req.files.map(publicUrl)
}
