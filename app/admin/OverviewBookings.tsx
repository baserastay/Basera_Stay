'use client'
// Overview: the booking calendar and the monthly report, both always in the same month.
import { useState } from 'react'
import type { SiteContent } from '@/lib/types'
import BookingCalendar, { thisMonth, type CalendarView } from './BookingCalendar'
import MonthlyReport from './MonthlyReport'

/** what to show when the Bookings tab opens from another tab */
/** what a new offline booking starts with */
export type BookingStart = { propertyId: string; checkIn: string; checkOut?: string; room?: string; replacesBlock?: boolean /* these dates were blocked by hand for this booking */; site?: string /* from another site, '' = still to be chosen */ }
/** the page of one property: with this platform booking open, or at its dates blocked by hand */
export type PropertyJump = { property: string; day: string /* the calendar shows its month */; platform?: string /* booking id */ }
export type BookingJump = { id: string } | { start: BookingStart } | PropertyJump

/** Only for looking: nothing here can be changed or opens another section */
export default function OverviewBookings({ content, ids, label }: { content: SiteContent; ids: string[] | null; label: string }) {
  const [view, setView] = useState<CalendarView>(thisMonth)
  return <>
    <BookingCalendar key={ids?.join() ?? ''} fold viewOnly content={content} ids={ids} view={view} setView={setView} />
    <MonthlyReport ids={ids} label={label} at={view} setAt={(y, m) => setView(v => ({ ...v, y, m }))} />
  </>
}

/** Property list: the same calendar, also only for looking */
export function PropertiesCalendar({ content }: { content: SiteContent }) {
  const [view, setView] = useState<CalendarView>(thisMonth)
  return <BookingCalendar fold viewOnly content={content} view={view} setView={setView} />
}
