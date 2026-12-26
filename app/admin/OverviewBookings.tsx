'use client'
// Overview: the booking calendar and the monthly report, both always in the same month.
import { useState } from 'react'
import type { SiteContent } from '@/lib/types'
import BookingCalendar, { thisMonth, type CalendarView } from './BookingCalendar'
import MonthlyReport from './MonthlyReport'

/** what to show when the Bookings tab opens from another tab */
export type BookingJump = { id: string } | { start: { propertyId: string; checkIn: string } }

export default function OverviewBookings({ content, ids, label, onChanged, onJump }: { content: SiteContent; ids: string[] | null; label: string; onChanged: () => void; onJump: (j: BookingJump) => void }) {
  const [view, setView] = useState<CalendarView>(thisMonth)
  const [version, setVersion] = useState(0)
  const changed = () => { setVersion(v => v + 1); onChanged() }
  return <>
    <BookingCalendar key={ids?.join() ?? ''} fold canAdd={false} content={content} ids={ids} view={view} setView={setView} version={version} onChanged={changed} onOpen={id => onJump({ id })} onNew={start => onJump({ start })} />
    <MonthlyReport ids={ids} label={label} properties={content.properties} at={view} setAt={(y, m) => setView(v => ({ ...v, y, m }))} version={version} onChanged={changed} />
  </>
}

/** Property list: the same calendar */
export function PropertiesCalendar({ content, onChanged, onJump }: { content: SiteContent; onChanged: () => void; onJump: (j: BookingJump) => void }) {
  const [view, setView] = useState<CalendarView>(thisMonth)
  return <BookingCalendar fold content={content} view={view} setView={setView} onChanged={onChanged} onOpen={id => onJump({ id })} onNew={start => onJump({ start })} />
}
