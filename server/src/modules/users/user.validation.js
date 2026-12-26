import { z } from '../../utils/zod.js'
import { isId } from '../../config/db.js'
import { ROLES, STATUSES } from './user.model.js'
import { searchText } from '../../utils/url.js'

export const objectId = z.string().refine(v => isId(v), 'Invalid id')
export const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(80)
export const phone = z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid phone number')
export const password = z.string().min(8, 'Password must be at least 8 characters').max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter').regex(/[0-9]/, 'Password must contain a number')
  .refine(p => Buffer.byteLength(p, 'utf8') <= 72, 'Password is too long (max 72 bytes)') // bcrypt ignores anything after 72 bytes

export const idParam = z.object({ id: objectId })

export const listUsersQuery = z.object({
  search: searchText,
  role: z.enum([...ROLES, 'team']).optional(), // team: everyone who can open the admin panel
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['newest', 'oldest', 'name', 'lastLogin']).default('newest'),
})

export const updateMeBody = z.object({ name: name.optional(), phone: phone.or(z.literal('')).optional() }).strict()
export const changePasswordBody = z.object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: password }).strict()
export const adminUpdateUserBody = z.object({ name: name.optional(), phone: phone.or(z.literal('')).optional(), role: z.enum(ROLES).optional() }).strict()
export const adminCreateUserBody = z.object({
  name,
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254).optional().or(z.literal('').transform(() => undefined)),
  password,
  phone: phone.or(z.literal('')).optional(),
  role: z.enum(ROLES).default('user'),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Login ID: 3-40 letters, numbers, . _ -').optional().or(z.literal('').transform(() => undefined)),
}).strict().superRefine((v, ctx) => {
  // a viewer can do with just a login ID and password
  if (v.role !== 'viewer' && !v.email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Enter a valid email address' })
  if (v.role === 'viewer' && !v.email && !v.username) ctx.addIssue({ code: 'custom', path: ['username'], message: 'Enter a login ID' })
})

export const resetPasswordBody = z.object({ password }).strict()

export const blockBody = z.object({ reason: z.string().trim().max(300).optional() }).strict()
