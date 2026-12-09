import { Router } from 'express'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { upload, publicUrl } from '../../middlewares/upload.js'
import { ApiError } from '../../utils/ApiError.js'
import { ok } from '../../utils/response.js'

// POST /api/v1/admin/uploads  (multipart, field "files") → { urls: [...] }
export const uploadRouter = Router()
uploadRouter.post('/', authenticate, authorize('admin'), upload.array('files', 30), (req, res, next) => {
  if (!req.files?.length) return next(ApiError.badRequest('No files received'))
  ok(res, { urls: req.files.map(publicUrl) }, 201)
})
