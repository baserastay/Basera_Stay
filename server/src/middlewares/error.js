import fs from 'node:fs'
import { isDuplicate, duplicateField } from '../config/db.js'
import multer from 'multer'
import { ApiError } from '../utils/ApiError.js'
import { env } from '../config/env.js'

export const notFound = (req, _res, next) => next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`))

// Central error handler: converts known errors to clean JSON, never leaks stack traces in production.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  // A failed upload must not leave half the files on disk
  for (const f of Array.isArray(req.files) ? req.files : []) if (f?.path) fs.unlink(f.path, () => {}) // (an interrupted file has no path yet)
  let e = err
  if (isDuplicate(err)) e = ApiError.conflict(`${duplicateField(err)} already exists`)
  else if (err?.code === '23514' || err?.code === '23502' || err?.code === '22P02' || err?.code === '22003') e = ApiError.badRequest('Invalid data') // check / not-null / bad value
  else if (err?.code === '22021' || err?.code === '22P05') e = ApiError.badRequest('The text contains a character that cannot be saved. Delete it and type it again.') // NUL etc.
  else if (err instanceof multer.MulterError) e = ApiError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${env.MAX_UPLOAD_MB} MB)` : err.message)
  else if (err?.type === 'entity.parse.failed') e = ApiError.badRequest('Invalid JSON body')
  else if (err instanceof URIError) e = ApiError.badRequest('Malformed URL') // e.g. /properties/%E0%A4%A
  else if (err?.type === 'entity.too.large') e = new ApiError(413, 'Request body too large')
  else if (!(err instanceof ApiError) && err?.expose === true && err.status >= 400 && err.status < 500) e = new ApiError(err.status, 'Invalid request') // other body-parser complaints (charset, encoding…)
  else if (!(err instanceof ApiError)) {
    console.error(`[${req.method} ${req.originalUrl}]`, err)
    e = new ApiError(500, 'Something went wrong. Please try again.')
  }
  res.status(e.status).json({
    success: false,
    error: e.message,
    ...(e.details && { details: e.details }),
    ...(!env.isProd && e.status === 500 && { debug: String(err?.message || err) }),
  })
}
