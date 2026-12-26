import { Router } from 'express'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { settingsRepository } from './settings.repository.js'
import { updateSettingsBody } from './settings.validation.js'
import { propertyRepository } from '../properties/property.repository.js'
import { duplicateCodeMessage } from '../../utils/propertyCode.js'
import { cached } from '../../utils/redis.js'
import { ApiError } from '../../utils/ApiError.js'

// Small module: no extra rules, so the controller talks to the repository directly.
// GET /api/v1/settings (public) · PATCH /api/v1/settings (admin)
export const settingsRouter = Router()
settingsRouter.get('/', h(async (_req, res) => {
  ok(res, await cached('settings', 60, async () => {
    const s = (await settingsRepository.get()).toJSON()
    if (s.stayTypes?.trash) { const { trash: _deletedTags, ...st } = s.stayTypes; s.stayTypes = st } // deleted tags: admin only
    return s
  }))
}))
settingsRouter.patch('/', authenticate, authorize('admin'), validate({ body: updateSettingsBody }), h(async (req, res) => {
  // new code letters must not make two property codes the same
  if (typeof req.body.contact?.codePrefix === 'string') {
    const [live, trash] = await Promise.all([propertyRepository.listLive(), propertyRepository.listTrash()])
    const dup = duplicateCodeMessage([...live, ...trash], req.body.contact.codePrefix)
    if (dup) throw ApiError.badRequest(dup)
  }
  ok(res, await settingsRepository.update(req.body))
}))
