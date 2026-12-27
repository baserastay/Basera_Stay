import { Router } from 'express'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { upload, storeUploads } from '../../middlewares/upload.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { ApiError } from '../../utils/ApiError.js'
import { ok } from '../../utils/response.js'

// POST /api/v1/admin/uploads  (multipart, field "files", optional field "property" = property id) → { urls: [...], files: [...] }
export const uploadRouter = Router()
uploadRouter.post('/', authenticate, authorize('admin'), upload.array('files', 30), h(async (req, res) => {
  if (!req.files?.length) throw ApiError.badRequest('No files received')
  ok(res, await storeUploads(req), 201)
}))
