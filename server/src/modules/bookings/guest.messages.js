// Texts to guests on WhatsApp (Bookings → Details → Messages). The fields in them are filled in by lib/guestMessage.ts
import { z } from '../../utils/zod.js'
import { isId, lockDates, newId, query, tx } from '../../config/db.js'
import { ApiError } from '../../utils/ApiError.js'

const NAMES = { checkin: 'Check-in details', payment: 'Payment reminder' }, ORIGINALS = Object.keys(NAMES), MOST = 20
export const messageBody = z.object({ name: z.string().trim().min(1, 'Give the message a name').max(40), text: z.string().trim().min(1, 'Write the message first').max(3000, 'The message is too long') }).strict()
export const messageId = z.object({ id: z.string().refine(v => ORIGINALS.includes(v) || isId(v), 'Invalid id') })

const COLS = 'id, name, text'
export const listMessages = async () => (await query(`SELECT ${COLS} FROM guest_messages ORDER BY "createdAt", id`)).rows
// one after the other: two saves at once must not both take the last place or the same name
const alone = fn => tx(async () => { await lockDates('guest-messages'); return fn(await listMessages()) })
const free = (all, name, id) => { if ([...all, ...Object.entries(NAMES).map(([k, n]) => ({ id: k, name: n }))].some(m => m.id !== id && m.name.toLowerCase() === name.toLowerCase())) throw ApiError.badRequest(`There is already a message with the name “${name}”`) }
export const addMessage = ({ name, text }) => alone(async all => {
  free(all, name)
  if (all.filter(m => !ORIGINALS.includes(m.id)).length >= MOST) throw ApiError.badRequest(`At most ${MOST} own messages. Delete one first.`)
  return (await query(`INSERT INTO guest_messages (id, name, text) VALUES ($1, $2, $3) RETURNING ${COLS}`, [newId(), name, text])).rows[0]
})
export const saveMessage = (id, { name, text }) => alone(async all => {
  free(all, name, id)
  if (!ORIGINALS.includes(id) && !all.some(m => m.id === id)) throw ApiError.notFound('This message was deleted. Copy your text and add it as a new message.')
  return (await query(`INSERT INTO guest_messages (id, name, text) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET name = $2, text = $3, "updatedAt" = now() RETURNING ${COLS}`, [id, name, text])).rows[0]
})
/** Own message: gone. An original one: its first text is used again */
export const removeMessage = id => query('DELETE FROM guest_messages WHERE id = $1', [id])
