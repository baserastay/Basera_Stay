'use client'
// What the admin pages share about bookings from other sites (Airbnb, MakeMyTrip…), and the look of small windows with a form (.pfd).
import { api } from './BackendPanels'
import { tell } from './askDialog'

export const PLATFORMS = ['Airbnb', 'MakeMyTrip', 'Goibibo', 'Booking.com', 'Agoda', 'MyTravaly', 'OYO', 'Website']
export const PAYMENT = ['Paid to the platform', 'Pay at the property', 'Partly paid'] // same as server booking.validation.js
export type PlatformBooking = { platform: string; reference: string; phone: string; email?: string; guests: number; amount: number | string; commission: number; notes: string; room: string; rooms?: number; paymentStatus?: string; bookedAt?: string | null; updatedAt?: string; synced?: string /* came in by itself through the Channel Manager */ }
/** Came in from a calendar link, which gives only the dates, and nobody has filled in the guest yet (names given in server channel.sync.js) */
export const detailsMissing = (b: { synced?: string; platform: string; guestName: string }) => !!b.synced && (b.guestName === `${b.platform} guest` || b.guestName.startsWith(`${b.platform} (dates `))
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** The full booking (PDF, messages, payments) of a booking from another site: its id for the Bookings tab, '' = did not work */
export async function fullBooking(id: string): Promise<string> {
  const r = await api<{ id: string }>(`/api/v1/admin/platform-bookings/${id}/open`, { method: 'POST' })
  if (!r.ok) tell('That did not work', r.error)
  return r.ok ? r.data.id : ''
}

export const PFD_CSS = `
.pfd{border:none;padding:0;margin:auto;width:min(600px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);border-radius:18px;box-shadow:0 25px 60px rgba(0,0,0,.3);background:#fff;color:#2b2b2b;overflow:hidden}
.pfd::backdrop{background:rgba(20,20,20,.55)}
.pfd *{box-sizing:border-box}
.pfd form{display:flex;flex-direction:column;max-height:calc(100dvh - 24px)}
.pfd-head{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;border-bottom:1px solid #ece4d6}
.pfd h2{margin:0;padding:0;border:none;font-size:19px;color:#1f3d2b}.pfd h2::before,.pfd h2::after{content:none}
.pfd-body{padding:20px 24px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.pfd-body>*{min-width:0}.pfd .wide{grid-column:1/-1}
.pfd label{display:block;font-size:13px;font-weight:600;color:#3f3526;margin-bottom:6px}
.pfd input,.pfd select{width:100%;height:44px;padding:0 12px;border:1px solid #cfc4b0;border-radius:10px;font:inherit;font-size:16px;background:#fffdf9;color:inherit}
.pfd :is(input,select,button):focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
.pfd-unit{display:flex;gap:8px}.pfd-unit input{flex:1;min-width:0}.pfd-unit>div{display:flex;flex:none;border:1px solid #cfc4b0;border-radius:10px;overflow:hidden}
.pfd-unit button{width:44px;height:42px;padding:0;border:none;border-radius:0;background:#fffdf9;color:#3f3526;font:inherit;font-size:16px;font-weight:700;cursor:pointer}.pfd-unit button[aria-pressed=true]{background:#1f3d2b;color:#fff}.pfd-unit button:focus-visible{outline-offset:-3px}
.pfd-keep{margin:0;padding:10px 14px;border-radius:10px;background:#eef3ec;font-size:14px}.pfd-keep b{font-size:17px;margin-left:6px;color:#1f5f35}
.pfd-gone{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:10px;background:#fbe7c6;color:#6b4510;font-size:14px}.pfd-gone button{min-height:42px;padding:0 14px;border:1px solid #d9b777;border-radius:10px;background:#fff;color:#3b3328;font:inherit;font-weight:600;cursor:pointer}
.pfd-bad{margin:0;color:#b42318;font-size:14px;font-weight:600}
.pfd-note{margin:0;font-size:13px;color:#6b5e4b}
.pfd-foot{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;padding:16px 24px;border-top:1px solid #ece4d6}
.pfd-foot p{flex-basis:100%;margin:0;color:#b42318;font-size:14px;font-weight:600}
.pfd-foot button{min-height:44px;padding:0 18px;border-radius:10px;border:1px solid #d9cdb8;background:#fff;color:#3b3328;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.pfd-foot .del{margin-right:auto;color:#b42318;border-color:#f3d1cc}
.pfd-foot:has(.del) button{padding:0 12px;font-size:14.5px;white-space:nowrap}
@media (max-width:640px){.pfd-foot:has(.del) button{flex:1 1 40%;margin:0;padding:0 8px}}
.pfd-foot .go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.pfd-x{width:44px;height:44px;margin:-10px -10px -10px 0;border:none;background:none;font-size:17px;color:#6b5e4b;cursor:pointer;border-radius:10px}
@media (max-width:480px){.pfd-body{grid-template-columns:1fr;padding:16px}.pfd-head,.pfd-foot{padding:14px 16px}.pfd-foot button{flex:1}}
`
