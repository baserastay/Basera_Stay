// The one place zod comes from. Everything imports { z } from here, so the messages below always apply.
import { z } from 'zod'

const TYPES = { array: 'Array', string: 'String', number: 'Number' }
const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isNaN(v) ? 'nan' : typeof v)
const size = (i, word) => {
  const type = i.origin === 'int' ? 'number' : i.origin
  if (!TYPES[type]) return undefined
  const how = i.exact ? 'exactly' : i.inclusive === false ? word[1] : word[0], n = i.minimum ?? i.maximum
  if (type === 'number') return `Number must be ${i.inclusive === false ? word[1] : word[2]} ${n}`
  return type === 'array' ? `Array must contain ${how} ${n} element(s)` : `String must contain ${how} ${n} character(s)`
}
// Short messages for checks that have no text of their own (middlewares/validate.js puts the field name in front)
z.config({
  customError: i => {
    if (i.code === 'invalid_type') return i.input === undefined ? 'Required' : i.expected === 'int' ? 'Expected integer, received float' : `Expected ${i.expected}, received ${typeOf(i.input)}`.replace('Expected record', 'Expected object')
    if (i.code === 'too_small') return size(i, ['at least', 'greater than', 'greater than or equal to'])
    if (i.code === 'too_big') return size(i, ['at most', 'less than', 'less than or equal to'])
    if (i.code === 'unrecognized_keys') return `Unrecognized key(s) in object: ${i.keys.map(k => `'${k}'`).join(', ')}`
    if (i.code === 'invalid_key') return i.issues[0]?.message // the text of the key's own rule
    if (i.code === 'invalid_union') return 'Invalid input'
    if (i.code === 'invalid_value') {
      if (i.values.length === 1) return `Invalid literal value, expected ${JSON.stringify(i.values[0])}`
      const list = i.values.map(v => `'${v}'`).join(' | ')
      return i.input === undefined ? 'Required' : typeof i.input === 'string' ? `Invalid enum value. Expected ${list}, received '${i.input}'` : `Expected ${list}, received ${typeOf(i.input)}`
    }
    return undefined
  },
})

/** z.string({ error: says('Enter the name') }): one text for a missing value, another one (or the same) for a wrong type */
export const says = (missing, wrong = missing) => i => (i.code !== 'invalid_type' ? undefined : i.input === undefined ? missing : wrong)

/** What was typed into a number box: '' and null = empty (never 0), true / [] / {} = not a number */
export const typedNumber = (v, empty) => (v === null || v === undefined || (typeof v === 'string' && !v.trim()) ? empty : typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN)

const ifSent = field => z.any().transform((v, ctx) => {
  if (v === undefined) return undefined
  const r = field.safeParse(v)
  if (r.success) return r.data
  for (const i of r.error.issues) ctx.addIssue({ code: 'custom', message: i.message, path: i.path })
  return z.NEVER
}).optional()
/**
 * For PATCH: every field may be left out, and a field that is left out stays left out.
 * Not .partial(): since zod 4 that fills in the defaults, which would overwrite saved data with empty values.
 */
export const patchOf = object => z.object(Object.fromEntries(Object.entries(object.shape).map(([k, f]) => [k, ifSent(f)])))

export { z }
