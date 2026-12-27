// "Choose from S3" in the admin panel.
//   GET  /api/media?property=<id>              every photo/video in S3
//   GET  /api/media/preview?bucket=&key=       small copy of a photo put in S3 by hand
//   POST /api/media/use {property,bucket,key}  → { url }: the photo is now this property's
import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { previewLimiter } from '../../middlewares/rateLimit.js'
import { validate } from '../../middlewares/validate.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { listLibrary, ownerOf, previewFromS3, useFromS3 } from '../../utils/mediaLibrary.js'
import { SITE, siteToS3 } from '../../utils/propertyStorage.js'

const place = { bucket: z.string().min(3).max(63), key: z.string().min(1).max(1024) }
const useBody = z.object({ ...place, property: z.string().max(20).optional(), propertyName: z.string().max(200).optional(), propertyCode: z.string().max(20).optional() })
const clean = v => (v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()

export const mediaRouter = Router()
mediaRouter.get('/', authenticate, authorize('admin'), h(async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await listLibrary(ownerOf(req.query.property) || (siteToS3() ? SITE : '')))
}))
mediaRouter.get('/preview', previewLimiter, authenticate, authorize('admin'), validate({ query: z.object({ ...place, v: z.string().max(100).optional() }) }), h(async (req, res) => {
  const photo = await previewFromS3(req.query, () => !res.destroyed && !req.socket.destroyed)
  if (photo) res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(photo)
}))
mediaRouter.post('/use', authenticate, authorize('admin'), validate({ body: useBody }), h(async (req, res) => {
  const b = req.body
  res.json({ url: await useFromS3(ownerOf(b.property), b, { name: clean(b.propertyName), code: clean(b.propertyCode).toUpperCase() }) })
}))
