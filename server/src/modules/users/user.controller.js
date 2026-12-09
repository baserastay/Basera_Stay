import { userService } from './user.service.js'
import { ok } from '../../utils/response.js'

export const userController = {
  me: (req, res) => ok(res, req.user),
  updateMe: async (req, res) => ok(res, await userService.updateMe(req.user, req.body)),
  changePassword: async (req, res) => {
    await userService.changePassword(req.user, req.body)
    res.clearCookie(req.app.locals.cookieName, { path: '/' })
    ok(res, { message: 'Password changed. Please log in again.' })
  },
  // admin
  list: async (req, res) => { const { items, meta } = await userService.list(req.query); ok(res, items, 200, meta) },
  get: async (req, res) => ok(res, await userService.get(req.params.id)),
  create: async (req, res) => ok(res, await userService.adminCreate(req.body), 201),
  update: async (req, res) => ok(res, await userService.adminUpdate(req.user, req.params.id, req.body)),
  resetPassword: async (req, res) => { await userService.resetPassword(req.user, req.params.id, req.body.password); ok(res, { message: 'Password updated' }) },
  block: async (req, res) => ok(res, await userService.block(req.user, req.params.id, req.body.reason)),
  unblock: async (req, res) => ok(res, await userService.unblock(req.user, req.params.id)),
  remove: async (req, res) => { await userService.remove(req.user, req.params.id); res.status(204).end() },
}
