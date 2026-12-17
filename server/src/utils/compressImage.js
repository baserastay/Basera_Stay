// Makes uploaded photos web-sized before they are stored (S3 or disk), so a 13 MB phone photo becomes ~300–600 KB.
//  - at most ~5 MP (2560×1920; a panorama up to 4096 px wide) — sharp on any screen; the site then serves smaller WebP copies
//  - turned upright (phone rotation), location/camera data (EXIF, GPS) removed for privacy
//  - photos → progressive JPEG (quality 82, mozjpeg); PNGs with real transparency (logos) stay PNG;
//    WebP stays WebP; large transparent images become WebP. GIFs, animated images, videos and broken files are left as they are.
// If the result is not smaller and nothing had to be resized, the original is kept.
import fs from 'node:fs/promises'
import sharp from 'sharp'

export const MAX_SIDE = 4096 // a panorama may be wide…
export const MAX_PIXELS = 2560 * 1920 // …but no photo needs more than ~5 MP on a website
const JPEG = { quality: 82, mozjpeg: true, progressive: true }
const COMPRESSIBLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
// 'truncated': a cut-off/broken file is kept exactly as uploaded instead of being "repaired" with grey blocks
const OPEN = { failOn: 'truncated', limitInputPixels: 120_000_000 }

sharp.cache(false) // uploads are one-off: don't keep decoded images in memory
sharp.concurrency(1) // small server: one core per image, uploads stay responsive

/** The size to scale to (keeps the shape): within MAX_SIDE on both sides and MAX_PIXELS in area */
export function targetSize(w, h) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), resize: scale < 1 }
}

/**
 * Compresses an image held in a Buffer. Returns { buffer, mimetype, ext, changed } — changed=false means keep the original.
 */
export async function compressBuffer(input, mimetype) {
  const keep = { buffer: input, mimetype, ext: null, changed: false }
  if (!COMPRESSIBLE.has(mimetype)) return keep
  const meta = await sharp(input, OPEN).metadata()
  if ((meta.pages ?? 1) > 1) return keep // animated WebP/AVIF: re-encoding would keep only the first frame
  // width/height as shown (a phone photo turned sideways by its EXIF orientation swaps them)
  const turned = (meta.orientation ?? 1) >= 5
  const w = (turned ? meta.height : meta.width) ?? 0, h = (turned ? meta.width : meta.height) ?? 0
  if (!w || !h) return keep
  const t = targetSize(w, h)
  // sRGB output (iPhone Display-P3 and CMYK photos are converted, so colours look the same everywhere)
  let img = sharp(input, OPEN).rotate().toColourspace('srgb')
  if (t.resize) img = img.resize(t.width, t.height, { fit: 'fill' })
  // transparent PNG/WebP (a logo) must stay transparent; a PNG photo with an unused alpha channel becomes a JPEG
  const transparent = meta.hasAlpha && !(await sharp(input, OPEN).stats()).isOpaque
  let out, type, ext
  if (mimetype === 'image/webp' || (transparent && t.width * t.height > 1_000_000)) { out = await img.webp({ quality: transparent ? 90 : 82, alphaQuality: 100, effort: 4 }).toBuffer(); type = 'image/webp'; ext = '.webp' }
  else if (transparent) { out = await img.png({ compressionLevel: 9, palette: true, quality: 90, effort: 7 }).toBuffer(); type = 'image/png'; ext = '.png' }
  else { out = await img.flatten({ background: '#ffffff' }).jpeg(JPEG).toBuffer(); type = 'image/jpeg'; ext = '.jpg' }
  if (!t.resize && out.length >= input.length) return keep
  return { buffer: out, mimetype: type, ext, changed: true, before: input.length, after: out.length, width: t.width, height: t.height }
}

/** Compresses multer's temp files in place (path, filename, mimetype and size are updated). Never fails the upload. */
export async function compressUploads(files = []) {
  for (const f of files) {
    if (!COMPRESSIBLE.has(f.mimetype)) continue
    try {
      const r = await compressBuffer(await fs.readFile(f.path), f.mimetype)
      if (!r.changed) continue
      const filename = f.filename.replace(/\.[a-z0-9]+$/i, r.ext)
      const dest = f.path.slice(0, f.path.length - f.filename.length) + filename
      await fs.writeFile(dest, r.buffer)
      if (dest !== f.path) await fs.unlink(f.path).catch(() => {})
      Object.assign(f, { path: dest, filename, mimetype: r.mimetype, size: r.buffer.length })
    } catch (e) {
      console.warn(`⚠ could not compress ${f.originalname}: ${e.message} — stored as uploaded`)
    }
  }
}
