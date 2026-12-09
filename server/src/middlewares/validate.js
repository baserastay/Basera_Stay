// Validates req.body / req.query / req.params against a zod schema and replaces them with the clean data.
import { ApiError } from '../utils/ApiError.js'

export const validate = schemas => (req, _res, next) => {
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue
    const r = schemas[key].safeParse(req[key] ?? {})
    if (!r.success) {
      // Built-in zod messages don't say which field failed, so prefix the field name for those
      const generic = /^(String|Number|Array|Expected|Required|Invalid (input|enum|type)|Unrecognized|URL must)/
      const details = r.error.issues.map(i => {
        const field = i.path.join('.')
        return { field, message: field && generic.test(i.message) ? `${field}: ${i.message}` : i.message }
      })
      return next(ApiError.badRequest(details[0]?.message || 'Invalid input', details))
    }
    req[key] = r.data
  }
  next()
}
