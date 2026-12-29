// One list of "Number of guests" choices used by every form on the website.
// Change it here and the Gallery search, property page and contact page all update.
export const GUEST_OPTIONS = ['1', '2', '3', '4', '5-10', '11-15', '16-20', '21-25', '26-40', '41-70', '70+'] as const

export const guestLabel = (v: string, one = '{n} Guest', many = '{n} Guests') => (v === '1' ? one : many).split('{n}').join(v)

/** Smallest number of people a choice means: "2-4" → 2, "70+" → 70, "5" → 5 */
export const guestsLow = (v?: string): number | null => {
  const n = Number((v ?? '').match(/\d+/)?.[0])
  return n > 0 ? n : null
}

/** Max guests a property takes, read from its "12-25 Guests" text (largest number). null = not set */
export function maxGuestsOf(guests?: string): number | null {
  const nums = (guests ?? '').match(/\d+/g)?.map(Number).filter(n => n > 0) ?? []
  return nums.length ? Math.max(...nums) : null
}

/** The same text with another limit: "Up to 25 Guests" → "Up to 30 Guests", "10-15 Guests" → "10-20 Guests" */
export function withMaxGuests(guests: string | undefined, n: number): string {
  const nums = (guests ?? '').match(/\d+/g)?.map(Number) ?? [], max = maxGuestsOf(guests), low = Math.min(...nums)
  if (!max || (nums.length > 1 && n <= low)) return `Up to ${n} Guest${n === 1 ? '' : 's'}`
  return guests!.replace(/\d+(?!.*\d)/, String(n)).replace(/\bGuests?\b/, nums.length === 1 && n === 1 ? 'Guest' : 'Guests')
}

/** Guest choices for one property: anything above its limit is dropped, a range crossing it is cut ("11-15" → "11-12") */
export function guestOptionsFor(cap: number | null, list: readonly string[] = GUEST_OPTIONS): string[] {
  if (!cap) return [...list]
  const out: string[] = []
  for (const g of list) {
    const low = guestsLow(g)!
    if (low > cap) continue
    const high = g.endsWith('+') ? Infinity : Number(g.split('-')[1] ?? low)
    const v = high <= cap ? g : low === cap ? String(cap) : `${low}-${cap}`
    if (!out.includes(v)) out.push(v)
  }
  return out
}

/** Error text when the chosen guests are more than the property allows, else '' */
export const guestLimitError = (choice: string | undefined, cap: number | null, msg = 'This property allows maximum {max} guests') =>
  cap && (guestsLow(choice) ?? 0) > cap ? msg.split('{max}').join(String(cap)) : ''
