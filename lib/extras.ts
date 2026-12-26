import type { PaidExtra } from './types'

// Extra amenities (paid) in a booking. Same rules as server/src/utils/extras.js, which has the last word.

/** qty = how many the guest takes; without it the amenity is only offered in the price list and costs nothing */
export type BookingExtra = PaidExtra & { qty?: number }
export const MAX_QTY = 99

/** Rupees in a typed charge: "₹1,500 per night" → 1500. null when it is not one clear amount ("On request", "500-700", "1.5k") */
export function amountOf(price: string): number | null {
  const m = /^\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?:\.0+)?(?![\d.,]*\d|\s*(?:k\b|%|lakh|lac)|\s*(?:-|–|—|\/|to\b)\s*(?:₹|rs\.?|inr)?\s*\d)/i.exec(price ?? '')
  return m ? Number(m[1].replace(/,/g, '')) : null
}
export const extraCost = (x: BookingExtra) => (amountOf(x.price) ?? 0) * (x.qty ?? 0)
/** what the extras add to the final amount */
export const extrasTotal = (l: BookingExtra[]) => l.reduce((n, x) => n + extraCost(x), 0)
