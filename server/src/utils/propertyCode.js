// Property code shown to guests ("BAS001"). A property can have its own code (Admin → property → Property code);
// empty = automatic: the prefix (Admin → Contact → Property code letters, default BAS) + the id padded to 3 digits.
// Codes must be unique across live properties and Recovery (so a restore never creates a duplicate).
export const DEFAULT_CODE_PREFIX = 'BAS'
export const autoCode = (id, prefix) => `${(prefix ?? '').trim().toUpperCase() || DEFAULT_CODE_PREFIX}${String(id).padStart(3, '0')}`
export const codeOf = (p, prefix) => ((p.code ?? '').trim() ? p.code.trim().toUpperCase() : autoCode(p.publicId ?? p.id, prefix))

/** first clash as a readable message, or '' */
export function duplicateCodeMessage(list, prefix) {
  const seen = new Map()
  for (const p of list) {
    const c = codeOf(p, prefix), name = (p.title || p.cardTitle || `property #${p.publicId ?? p.id}`).trim()
    if (seen.has(c)) return `Property code ${c} is used by both “${seen.get(c)}” and “${name}”. Each property needs its own code.`
    seen.set(c, name)
  }
  return ''
}
