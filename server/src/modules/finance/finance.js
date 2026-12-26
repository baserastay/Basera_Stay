// Admin → Notes & Finance: expenses and income typed by hand, and notes with reminders. Only for admins, never on the website.
// Money of bookings is not copied in here: the admin page reads it from the bookings themselves, so it can never be out of date or counted twice.
import { Router } from 'express'
import { z, says } from '../../utils/zod.js'
import { query, newId, isId, q } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'
import { asyncHandler as h } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { idempotent } from '../../middlewares/idempotent.js'
import { validate } from '../../middlewares/validate.js'
import { ok } from '../../utils/response.js'
import { isStayDate } from '../../utils/dates.js'
import { propertyRepository } from '../properties/property.repository.js'

const text = (max, label) => z.string().trim().max(max, `The ${label} is too long (at most ${max} characters)`).default('')
const need = (label, max) => z.string({ error: says(`Enter the ${label}`) }).trim().min(1, `Enter the ${label}`).max(max, `The ${label} is too long (at most ${max} characters)`)
const property = z.string().trim().max(20).default('') // '' = general, not for one property
const number = (label, min, max) => z.preprocess(v => (v === null || v === undefined || String(v).trim() === '' ? undefined : Number(v)),
  z.number({ error: says(`Enter the ${label} of every item`, `The ${label} of an item must be a number`) }).min(min, `The ${label} of an item is too small`).max(max, `The ${label} of an item is too large`))
const item = z.object({ name: need('name of every item', 80), qty: number('quantity', 0.001, 100_000), price: number('price', 0, 10_000_000) }).strict()
/** Total of an item list in whole rupees, added up in paise (same as itemsTotal in app/admin/FinancePanel.tsx) */
export const itemsTotal = items => Math.round(items.reduce((t, i) => t + Math.round(i.qty * i.price * 100), 0) / 100)
const entry = z.object({
  kind: z.enum(['expense', 'income'], { error: 'Choose expense or income' }),
  propertyId: property,
  // an empty box must not count as 0
  amount: z.preprocess(v => (v === null || v === undefined || String(v).trim() === '' ? undefined : Number(v)),
    z.number({ error: says('Enter the amount', 'The amount must be a number') }).int('Enter the amount in whole rupees').min(1, 'The amount must be more than 0').max(100_000_000, 'The amount is too large')),
  date: need('date', 40).refine(isStayDate, 'The date is not valid'),
  category: need('category or source', 60),
  mode: z.enum(['', 'Cash', 'Online'], { error: 'Choose cash or online' }).default(''),
  details: text(500, 'details'),
  paidTo: text(100, 'name'),
  items: z.array(item).max(100, 'At most 100 items in one list').default([]),
  allowTwice: z.boolean().default(false), // the admin saw the warning that this looks like a double entry
}).strict()
// with an item list the amount always follows the list
export const entryBody = z.preprocess(b => {
  const list = b && Array.isArray(b.items) && b.items.length ? z.array(item).safeParse(b.items) : null
  return list?.success ? { ...b, amount: itemsTotal(list.data) } : b
}, entry)
export const noteBody = z.object({
  propertyId: property,
  title: text(120, 'title'), // may be empty while it is being written
  body: text(50_000, 'note'),
  remindOn: z.string().trim().default('').refine(v => v === '' || isStayDate(v), 'The reminder date is not valid'),
  pinned: z.boolean().default(false),
}).strict()

const GONE = 'This record was deleted. Refresh the page.'
const find = async (table, id) => (await query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0]
/** code and name are kept with the record, so it stays readable after the property is deleted */
async function named(data, old) {
  if (!data.propertyId) return { ...data, propertyCode: '', propertyTitle: '' }
  const p = await propertyRepository.findByPublicId(data.propertyId)
  if (!p && old?.propertyId !== data.propertyId) throw ApiError.badRequest('This property is not saved on the website yet, or does not exist any more. Save changes, then try again.')
  return { ...data, propertyCode: p?.code ?? old.propertyCode, propertyTitle: p?.title ?? old.propertyTitle }
}
const db = v => (Array.isArray(v) ? JSON.stringify(v) : v) // jsonb
async function create(table, data, by) {
  const v = { id: newId(), ...(await named(data)), createdBy: by }, cols = Object.keys(v)
  return (await query(`INSERT INTO ${table} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, Object.values(v).map(db))).rows[0]
}
const rupees = n => `₹${n.toLocaleString('en-IN')}`
/** The same record typed twice, or a second salary for one person in one month: refused with 409 until the admin confirms (allowTwice) */
async function checkTwice(e, id = '') {
  const same = (await query(`SELECT * FROM finance_entries WHERE id <> $1 AND kind = $2 AND "propertyId" = $3 AND lower(category) = lower($4) AND lower("paidTo") = lower($5) AND amount = $6 AND date = $7 AND lower(details) = lower($8) LIMIT 1`,
    [id, e.kind, e.propertyId, e.category, e.paidTo, e.amount, e.date, e.details])).rows[0]
  if (same) throw ApiError.conflict(`${same.category} of ${rupees(same.amount)} is already written down for this date.`)
  if (e.kind !== 'expense' || !e.paidTo || !/salary$/i.test(e.category)) return
  const paid = (await query(`SELECT * FROM finance_entries WHERE id <> $1 AND kind = 'expense' AND category ~* 'salary$' AND lower("paidTo") = lower($2) AND left(date, 7) = left($3, 7) ORDER BY date LIMIT 1`, [id, e.paidTo, e.date])).rows[0]
  if (paid) throw ApiError.conflict(`${paid.paidTo} already got ${rupees(paid.amount)} salary this month, on ${paid.date.split('-').reverse().join('/')}.`)
}
async function update(table, id, data) {
  const old = await find(table, id)
  if (!old) throw ApiError.notFound(GONE)
  const v = await named(data, old), cols = Object.keys(v)
  const r = await query(`UPDATE ${table} SET ${cols.map((k, i) => `${q(k)} = $${i + 2}`).join(', ')}, "updatedAt" = now() WHERE id = $1 RETURNING *`, [id, ...Object.values(v).map(db)])
  if (!r.rowCount) throw ApiError.notFound(GONE)
  return r.rows[0]
}
async function remove(table, id) { if (!(await query(`DELETE FROM ${table} WHERE id = $1`, [id])).rowCount) throw ApiError.notFound('This record is already deleted') }

const NO_STORE = (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() }
const params = z.object({ id: z.string().refine(isId, 'Invalid id') })
// /api/v1/admin/finance — admin only
export const financeRouter = Router()
financeRouter.use(authenticate, authorize('admin'), NO_STORE, idempotent)
financeRouter.get('/entries', validate({ query: z.object({ year: z.string().regex(/^20\d\d$/, 'Invalid year') }) }), h(async (req, res) =>
  ok(res, (await query('SELECT * FROM finance_entries WHERE date LIKE $1 ORDER BY date DESC, "createdAt" DESC', [`${req.query.year}-%`])).rows)))
/** names typed before, offered again in the form */
financeRouter.get('/categories', h(async (_req, res) => ok(res, (await query('SELECT DISTINCT kind, category FROM finance_entries ORDER BY category')).rows)))
financeRouter.get('/notes', h(async (_req, res) => ok(res, (await query('SELECT * FROM notes ORDER BY "createdAt" DESC')).rows)))
financeRouter.patch('/notes/:id/done', validate({ params, body: z.object({ done: z.boolean() }).strict() }), h(async (req, res) => {
  const r = await query('UPDATE notes SET "doneAt" = CASE WHEN $2 THEN coalesce("doneAt", now()) END, "updatedAt" = now() WHERE id = $1 RETURNING *', [req.params.id, req.body.done])
  if (!r.rowCount) throw ApiError.notFound(GONE)
  ok(res, r.rows[0])
}))
const twice = h(async (req, _res, next) => {
  const { allowTwice, ...e } = req.body
  if (!allowTwice) await checkTwice(e, req.params.id)
  req.body = e; next()
})
for (const [path, table, body] of [['/entries', 'finance_entries', entryBody], ['/notes', 'notes', noteBody]]) {
  financeRouter.post(path, validate({ body }), ...(table === 'notes' ? [] : [twice]), h(async (req, res) => ok(res, await create(table, req.body, req.user.name), 201)))
  financeRouter.put(`${path}/:id`, validate({ params, body }), ...(table === 'notes' ? [] : [twice]), h(async (req, res) => ok(res, await update(table, req.params.id, req.body))))
  financeRouter.delete(`${path}/:id`, validate({ params }), h(async (req, res) => { await remove(table, req.params.id); res.status(204).end() }))
}
