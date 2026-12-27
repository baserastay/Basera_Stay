// The photo / video types the website accepts, and how to recognise them by their first bytes.
import fs from 'node:fs'

export const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }

const at = (b, offset, text) => b.subarray(offset, offset + text.length).toString('latin1') === text
const isoBox = b => ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'].some(t => at(b, 4, t)) // MP4 / MOV / AVIF container
export const MAGIC = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => at(b, 0, '\x89PNG\r\n\x1a\n'),
  'image/gif': b => at(b, 0, 'GIF87a') || at(b, 0, 'GIF89a'),
  'image/webp': b => at(b, 0, 'RIFF') && at(b, 8, 'WEBP'),
  'image/avif': b => at(b, 4, 'ftyp') && ['avif', 'avis', 'mif1', 'msf1'].some(t => at(b, 8, t)),
  'video/mp4': isoBox,
  'video/quicktime': isoBox,
  'video/webm': b => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
}
export async function firstBytes(file) {
  const fh = await fs.promises.open(file.path, 'r')
  try { const { buffer, bytesRead } = await fh.read(Buffer.alloc(16), 0, 16, 0); return buffer.subarray(0, bytesRead) } finally { await fh.close() }
}

// ---- files somebody put into the bucket by hand: only their name is known before they are opened
const ext = name => (/\.([a-z0-9]{2,5})$/i.exec(name)?.[1] ?? '').toLowerCase()
const PHOTO = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'avif'])
const VIDEO = new Set(['mp4', 'm4v', 'webm', 'mov'])
const NOT_FOR_WEB = new Set(['heic', 'heif', 'tif', 'tiff', 'bmp']) // photos, but no browser-safe type
/** 'image', 'video', 'unsupported' (a photo type the website cannot use) or null (not a photo at all) */
export const kindOf = name => { const e = ext(name); return PHOTO.has(e) ? 'image' : VIDEO.has(e) ? 'video' : NOT_FOR_WEB.has(e) ? 'unsupported' : null }

/** The real type of a file with this name: from its contents, so a PNG called .jpg is fine and a HEIC called .jpg is not. Null = not usable */
export function realType(name, bytes) {
  if (kindOf(name) === 'video') return MAGIC['video/webm'](bytes) ? 'video/webm' : isoBox(bytes) ? (ext(name) === 'mov' ? 'video/quicktime' : 'video/mp4') : null
  if (kindOf(name) !== 'image') return null
  const t = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'].find(x => MAGIC[x](bytes)) ?? null
  return t === 'image/avif' && ext(name) !== 'avif' && !at(bytes, 8, 'avi') ? null : t // "mif1" can also be HEIC
}
