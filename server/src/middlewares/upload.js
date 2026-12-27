// Image/video uploads saved to UPLOAD_DIR with random names (original names are never trusted).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import multer from 'multer'
import { env } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'
import { compressUploads } from '../utils/compressImage.js'
import { EXT, MAGIC, firstBytes } from '../utils/mediaTypes.js'
import { fingerprint, ownerOf, storeNewFiles } from '../utils/mediaLibrary.js'
import { s3Enabled, siteToS3, SITE } from '../utils/propertyStorage.js'

fs.mkdirSync(env.uploadDir, { recursive: true })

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
    // (the original's fingerprint is taken first: it is how the same photo is recognised later)
    (req, _res, next) => (s3Enabled() ? fingerprint(req.files) : Promise.resolve()).then(() => compressUploads(req.files)).then(() => next(), next),
  ],
}

export const publicUrl = file => `/uploads/${path.basename(file.path)}`

// After upload.array(): photos of a property (form field "property" = its id) go to that property's S3 bucket
// when S3 is set up; everything else (hero slides, logos, reviews…) goes to the site/ folder of the shared
// bucket (S3_BUCKET_MODE=shared), or stays on disk under /uploads in per-property mode / without S3.
// A photo that is already in S3 is not stored again. Answers { urls, files }: urls = the photos stored now,
// files = one entry per file sent (see storeNewFiles).
export async function storeUploads(req) {
  const pid = ownerOf(req.body?.property)
  const anyway = req.body?.anyway === '1' // “Upload as a new photo”: it only looks like one that is there
  let files
  if (pid && s3Enabled()) {
    // name/code the admin panel sent: only used for a property that is not saved yet (the database wins otherwise)
    const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : '')
    files = await storeNewFiles(pid, req.files, { name: text(req.body?.propertyName, 200), code: text(req.body?.propertyCode, 20).toUpperCase() }, anyway)
  } else if (!pid && siteToS3()) files = await storeNewFiles(SITE, req.files, undefined, anyway)
  else files = req.files.map(f => ({ name: f.originalname, url: publicUrl(f) }))
  return { urls: files.filter(f => f.url && !f.repeated).map(f => f.url), files }
}
