// Business rules for users (self-service + admin management).
import { checkPassword, hashPassword } from '../../utils/password.js'
import { userRepository } from './user.repository.js'
import { ApiError } from '../../utils/ApiError.js'

const SORTS = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, name: { name: 1 }, lastLogin: { lastLoginAt: -1 } }

async function getOrThrow(id) {
  const u = await userRepository.findById(id)
  if (!u) throw ApiError.notFound('User not found')
  return u
}

// Admins can't lock themselves out, and the last active admin can never be removed.
async function guardAdminChange(actor, target, { removesAdmin }) {
  if (String(actor._id) === String(target._id)) throw ApiError.badRequest('You cannot do this to your own account')
  if (removesAdmin && target.role === 'admin' && target.status === 'active' && (await userRepository.countActiveAdmins()) <= 1)
    throw ApiError.badRequest('This is the last active admin and cannot be removed')
}

// The check above can be passed by two admins acting on each other at the same moment (both still see 2 admins).
// So look again AFTER the write: if no active admin is left, put the target back and refuse.
async function keepOneAdmin(target, undo) {
  if (target.role !== 'admin' || target.status !== 'active' || (await userRepository.countActiveAdmins()) > 0) return
  await userRepository.updateById(target._id, { ...undo, tokenVersion: target.tokenVersion })
  throw ApiError.badRequest('This is the last active admin and cannot be removed')
}

// phone: "" means "remove my phone number"
const clearEmptyPhone = ({ phone, ...rest }) => (phone === '' ? { ...rest, $unset: { phone: 1 } } : phone === undefined ? rest : { ...rest, phone })

export const userService = {
  updateMe: (user, data) => userRepository.updateById(user._id, clearEmptyPhone(data)),

  async changePassword(user, { currentPassword, newPassword }) {
    const u = await userRepository.findByIdWithPassword(user._id)
    if (!(await checkPassword(currentPassword, u.password)).ok) throw ApiError.badRequest('Current password is incorrect')
    if (currentPassword === newPassword) throw ApiError.badRequest('New password must be different')
    u.password = await hashPassword(newPassword)
    u.tokenVersion += 1 // log out other devices
    await u.save()
    return u
  },

  async list(q) {
    const { items, total } = await userRepository.list({ ...q, sort: SORTS[q.sort] })
    return { items, meta: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) } }
  },

  get: getOrThrow,

  async adminCreate({ name, email, password, phone, role, username }) {
    if (email && (await userRepository.existsByEmail(email))) throw ApiError.conflict('An account with this email already exists')
    if (username && (await userRepository.existsByUsername(username))) throw ApiError.conflict('This login ID is already taken')
    return userRepository.create({ name, email: email || undefined, username, phone: phone || undefined, role, password: await hashPassword(password) })
  },

  async adminUpdate(actor, id, data) {
    const target = await getOrThrow(id)
    if (data.role && data.role !== target.role) await guardAdminChange(actor, target, { removesAdmin: data.role !== 'admin' })
    const patch = clearEmptyPhone(data)
    const demotes = patch.role && patch.role !== target.role && target.role === 'admin'
    if (patch.role && patch.role !== target.role) patch.tokenVersion = target.tokenVersion + 1 // new role → log in again
    const updated = await userRepository.updateById(id, patch)
    if (demotes) await keepOneAdmin(target, { role: 'admin' })
    return updated
  },

  // Admin sets a new password for someone who forgot theirs. Logs that user out everywhere.
  async resetPassword(actor, id, password) {
    if (String(actor._id) === String(id)) throw ApiError.badRequest('To change your own password use "Change password" (it asks for your current password)')
    const target = await getOrThrow(id)
    // also lifts a "too many wrong attempts" pause, so an admin can let a locked-out colleague back in
    return userRepository.updateById(id, { password: await hashPassword(password), tokenVersion: target.tokenVersion + 1, failedLogins: 0, $unset: { lockUntil: 1 } })
  },

  async block(actor, id, reason) {
    const target = await getOrThrow(id)
    if (target.status === 'blocked') throw ApiError.badRequest('User is already blocked')
    await guardAdminChange(actor, target, { removesAdmin: true })
    const blocked = await userRepository.updateById(id, { status: 'blocked', blockedReason: reason, blockedAt: new Date(), tokenVersion: target.tokenVersion + 1 })
    await keepOneAdmin(target, { status: 'active', $unset: { blockedReason: 1, blockedAt: 1 } })
    return blocked
  },

  async unblock(_actor, id) {
    const target = await getOrThrow(id)
    if (target.status === 'active') throw ApiError.badRequest('User is not blocked')
    return userRepository.updateById(id, { status: 'active', $unset: { blockedReason: 1, blockedAt: 1 } })
  },

  async remove(actor, id) {
    const target = await getOrThrow(id)
    await guardAdminChange(actor, target, { removesAdmin: true })
    // an active admin is switched off first, so the "one admin left" re-check can still undo it; then deleted
    if (target.role === 'admin' && target.status === 'active') {
      await userRepository.updateById(id, { status: 'blocked', tokenVersion: target.tokenVersion + 1 })
      await keepOneAdmin(target, { status: 'active' })
    }
    await userRepository.deleteById(id)
  },
}
