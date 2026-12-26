// Passwords are stored as Argon2id hashes. Accounts from before (bcrypt) keep working: their hash is replaced
// with Argon2id at the next successful login, nobody has to choose a new password.
import { hash, verify } from '@node-rs/argon2'
import bcrypt from 'bcryptjs'

// OWASP's recommended minimum (19 MB, 2 passes): strong, and still light for a small server
const OPTIONS = { algorithm: 2 /* Argon2id */, memoryCost: 19_456, timeCost: 2, parallelism: 1 }
export const hashPassword = password => hash(password, OPTIONS)
const isBcrypt = h => /^\$2[aby]\$/.test(h ?? '')

/** → { ok, stale }; stale = correct, but stored in an older way: save hashPassword(password) */
export async function checkPassword(password, stored) {
  if (isBcrypt(stored)) { const ok = await bcrypt.compare(password, stored); return { ok, stale: ok } }
  const ok = await verify(stored ?? '', password).catch(() => false)
  return { ok, stale: ok && !stored.startsWith(`$argon2id$v=19$m=${OPTIONS.memoryCost},t=${OPTIONS.timeCost},`) }
}

// An account that does not exist must take as long as a wrong password. Which hash is slower to check depends on what is
// stored, so the pretend check uses bcrypt as long as any account still has it.
const dummies = {}
export async function checkNobody(password, bcryptInUse) {
  if (bcryptInUse) return void await bcrypt.compare(password, dummies.bcrypt ??= bcrypt.hashSync('not-a-real-password', 12))
  await verify(await (dummies.argon ??= hashPassword('not-a-real-password')), password).catch(() => {})
}
