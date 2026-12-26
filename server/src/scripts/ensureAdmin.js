import { checkPassword, hashPassword } from '../utils/password.js'
import { userRepository } from '../modules/users/user.repository.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/ // same rule as the admin panel; no "@" so it can't be mistaken for an email

// Reads every admin from .env: ADMIN_* (main) and ADMIN2_*, ADMIN3_* … (extra). Skips duplicates.
export function adminsFromEnv(env = process.env) {
  const out = []
  for (let i = 1; i <= 20; i++) {
    const p = i === 1 ? 'ADMIN_' : `ADMIN${i}_`
    const a = { key: p.slice(0, -1), email: env[p + 'EMAIL'], username: env[p + 'USERNAME'], password: env[p + 'PASSWORD'], name: env[p + 'NAME'] || (i === 1 ? 'Admin' : `Admin ${i}`) }
    if (!a.email && !a.username && !a.password) continue
    out.push(a)
  }
  return out
}

function check({ key = 'ADMIN', email, username, password }) {
  email = email?.trim().toLowerCase(); username = username?.trim().toLowerCase() || undefined
  if (!email || !password) throw new Error(`${key}: EMAIL and PASSWORD are both required`)
  if (!EMAIL_RE.test(email)) throw new Error(`${key}_EMAIL is not a valid email: ${email}`)
  if (username && !USERNAME_RE.test(username)) throw new Error(`${key}_USERNAME must be 3–40 letters, numbers, dot, dash or underscore (no spaces or @)`)
  if (password.length < 8) throw new Error(`${key}_PASSWORD must be at least 8 characters`)
  if (password.length > 128) throw new Error(`${key}_PASSWORD must be at most 128 characters`)
  if (password !== password.trim()) throw new Error(`${key}_PASSWORD has leading/trailing spaces — remove them`)
  return { email, username }
}

// Creates the admin, or updates it if it already exists. Safe to run repeatedly.
export async function ensureAdmin(a) {
  if (!a.email && !a.password) { console.log(`ℹ️  ${a.key || 'ADMIN'}_EMAIL / PASSWORD not set — skipping`); return null }
  const { email, username } = check(a)
  const byEmail = await userRepository.findByLogin(email)
  const byName = username ? await userRepository.findByLogin(username) : null
  if (byName && byEmail && byName.id !== byEmail.id) throw new Error(`Login ID "${username}" already belongs to another account (${byName.email}). Pick a different ${a.key || 'ADMIN'}_USERNAME.`)
  if (byName && !byEmail) throw new Error(`Login ID "${username}" already belongs to ${byName.email}. Pick a different ${a.key || 'ADMIN'}_USERNAME.`)

  if (byEmail) {
    const { ok: samePw, stale } = await checkPassword(a.password, byEmail.password || '')
    const patch = { role: 'admin', status: 'active', username: username || byEmail.username, failedLogins: 0, lockUntil: undefined }
    if (a.name && a.name !== byEmail.name) patch.name = a.name
    // only change password / log out other sessions when the password actually changed
    if (stale) patch.password = await hashPassword(a.password)
    if (!samePw) Object.assign(patch, { password: await hashPassword(a.password), tokenVersion: (byEmail.tokenVersion || 0) + 1 })
    byEmail.set(patch); await byEmail.save()
    console.log(`✅ Admin ${samePw ? 'checked' : 'updated (new password)'}: ${email}${patch.username ? ` (login ID: ${patch.username})` : ''}`)
    return byEmail
  }
  const u = await userRepository.create({ name: a.name, email, username, password: await hashPassword(a.password), role: 'admin' })
  console.log(`✅ Admin created: ${email}${username ? ` (login ID: ${username})` : ''}`)
  return u
}

// Sets up all admins from .env. One bad entry doesn't stop the others; returns false if any failed.
export async function ensureAdmins(list = adminsFromEnv()) {
  if (!list.length) { console.log('ℹ️  No ADMIN_EMAIL / ADMIN_PASSWORD in .env — skipping admin accounts'); return true }
  const seen = new Set(); let ok = true
  for (const a of list) {
    const ids = [a.email, a.username].filter(Boolean).map(x => x.trim().toLowerCase())
    const dup = ids.find(x => seen.has(x))
    if (dup) { console.error(`❌ ${a.key}: "${dup}" is already used by another admin in .env — skipped`); ok = false; continue }
    ids.forEach(x => seen.add(x))
    try { await ensureAdmin(a) } catch (e) { console.error('❌', e.message); ok = false }
  }
  return ok
}
