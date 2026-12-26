// Extra amenities (paid) of a booking: { name, price: "₹500 per night", time?, qty? }. qty = how many the guest takes;
// without it the amenity is only offered in the price list and costs nothing. Same rules as lib/extras.ts (admin form).

/** Rupees in a typed charge: "₹1,500 per night" → 1500. null when it is not one clear amount ("On request", "500-700", "1.5k") */
export function amountOf(price) {
  const m = /^\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?:\.0+)?(?![\d.,]*\d|\s*(?:k\b|%|lakh|lac)|\s*(?:-|–|—|\/|to\b)\s*(?:₹|rs\.?|inr)?\s*\d)/i.exec(price ?? '')
  return m ? Number(m[1].replace(/,/g, '')) : null
}
export const taken = extras => (extras ?? []).filter(x => x.qty > 0)
export const offered = extras => (extras ?? []).filter(x => !(x.qty > 0))
export const extraCost = x => (amountOf(x.price) ?? 0) * x.qty
/** what the extras add to the final amount */
export const extrasTotal = extras => taken(extras).reduce((n, x) => n + extraCost(x), 0)
