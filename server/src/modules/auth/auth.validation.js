import { z } from '../../utils/zod.js'
import { name, phone, password } from '../users/user.validation.js'

export const registerBody = z.object({
  name,
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  password,
  phone: phone.optional(),
}).strict()

export const loginBody = z.object({
  // email for users; admins may also use their username
  login: z.string().trim().min(1, 'Enter your email').max(254),
  password: z.string().min(1, 'Enter your password').max(128),
}).strict()
