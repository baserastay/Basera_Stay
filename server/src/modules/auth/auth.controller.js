import { authService } from './auth.service.js'
import { cookieOptions, deviceCookieOptions } from '../../utils/jwt.js'
import { ok } from '../../utils/response.js'

const setCookie = (req, res, token) => res.cookie(req.app.locals.cookieName, token, cookieOptions())

export const authController = {
  register: async (req, res) => {
    const { user, token } = await authService.register(req.body)
    setCookie(req, res, token)
    ok(res, { user, token }, 201)
  },
  login: async (req, res) => {
    const dev = `${req.app.locals.cookieName}_dev`
    const { user, token, deviceToken } = await authService.login(req.body, { deviceToken: req.cookies?.[dev] })
    setCookie(req, res, token)
    res.cookie(dev, deviceToken, deviceCookieOptions())
    ok(res, { user, token })
  },
  logout: async (req, res) => {
    await authService.logout(req.user)
    res.clearCookie(req.app.locals.cookieName, { path: '/' })
    ok(res, { message: 'Logged out' })
  },
  me: (req, res) => ok(res, req.user ?? null),
}
