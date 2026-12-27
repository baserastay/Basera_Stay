// More rooms or guests than the property has. Same rules as limitProblem in server/src/modules/bookings/booking.dates.js.
import type { PropertyItem } from './types'
import { maxGuestsOf } from './guestOptions'
import { codeLetters } from './propertyCodes'

/** '' or the message. A number the property does not say is not checked */
export function limitProblem(p: PropertyItem | undefined, { room = '', rooms = 1, people = 0 }: { room?: string; rooms?: number; people?: number }): string {
  if (!p) return ''
  const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`
  if (codeLetters(p) !== 'HL') {
    const most = maxGuestsOf(p.guests)
    return most && people > most ? `${p.code || p.title} takes at most ${n(most, 'guest')}. Correct the number, or change “Guests” in the property.` : ''
  }
  const types = (p.roomTypes ?? []).filter(r => !room || r.name === room), known = (k: 'count' | 'guests') => types.length > 0 && types.every(r => r[k] > 0)
  const count = known('count') ? types.reduce((t, r) => t + r.count, 0) : 0, each = known('guests') ? Math.max(...types.map(r => r.guests)) : 0
  if (count && rooms > count) return `${room || p.code || p.title} has only ${n(count, 'room')}.`
  return each && people > each * rooms ? `${n(rooms, 'room')}${room ? ` of ${room}` : ''} ${rooms === 1 ? 'takes' : 'take'} at most ${n(each * rooms, 'guest')} (${each} in each room). Add rooms or correct the number of guests.` : ''
}
