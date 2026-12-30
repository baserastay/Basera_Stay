'use client'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useT } from '@/lib/texts'

const pad = (n: number) => String(n).padStart(2, '0')
export const toKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
// Same clean font as the rest of the property page (the site's decorative font is not used here)
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

export function MonthGrid({ year, month, booked, onToggle, compact = false }: { year: number; month: number; booked: Set<string>; onToggle?: (k: string) => void; compact?: boolean }) {
  const t = useT()
  const MONTHS = t('property.calMonths').split(',').map(x => x.trim())
  const WEEKDAYS = t('property.calWeekdays').split(',').map(x => x.trim())
  const first = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  return (
    <div style={{ minWidth: compact ? 'min(100%, 180px)' : 'min(100%, 240px)', flex: compact ? '1 1 180px' : '1 1 240px', fontFamily: FONT }}>
      <div style={{ fontWeight: 600, textAlign: 'center', marginBottom: 8 }}>{MONTHS[month]} {year}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, fontSize: 13 }}>
        {WEEKDAYS.map((d, i) => <div key={i} style={{ textAlign: 'center', color: '#888' }}>{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />
          const k = toKey(year, month, d)
          const past = new Date(year, month, d) < today
          const isBooked = booked.has(k)
          return (
            <button key={i} className="cal-day" type="button" disabled={!onToggle || past} onClick={() => onToggle?.(k)}
              title={past ? t('property.calPast') : isBooked ? t('property.calBooked') : t('property.calAvailable')}
              style={{ padding: '6px 0', borderRadius: 6, border: 'none', cursor: onToggle && !past ? 'pointer' : 'default',
                background: past ? '#f3f4f6' : isBooked ? '#fee2e2' : '#dcfce7',
                color: past ? '#bbb' : isBooked ? '#b91c1c' : '#166534',
                textDecoration: isBooked && !past ? 'line-through' : 'none', fontWeight: 500, fontFamily: 'inherit', fontSize: 13 }}>{d}</button>
          )
        })}
      </div>
    </div>
  )
}

export default function AvailabilityCalendar({ bookedDates, onToggle, months = 2, fill = false, header }: { bookedDates: string[]; onToggle?: (k: string) => void; months?: number; fill?: boolean; header?: ReactNode }) {
  const t = useT()
  const now = new Date()
  const [offset, setOffset] = useState(0)
  const booked = new Set(bookedDates)
  const list = Array.from({ length: months }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() + offset + i, 1); return [d.getFullYear(), d.getMonth()] })
  const btn = { border: '1px solid #ddd', background: 'white', borderRadius: 8, padding: '4px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 16 }
  return (
    <div style={{ background: 'white', borderRadius: 12, padding: '2rem', boxShadow: '0 2px 10px rgba(0,0,0,0.05)', border: '1px solid #f0f0f0', marginBottom: fill ? 0 : '2rem', fontFamily: FONT, textTransform: 'none', ...(fill && { height: '100%', boxSizing: 'border-box' }) }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 8, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 600, color: '#333', fontFamily: FONT }}>{t('property.calTitle')}</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="cal-nav" style={btn} disabled={offset <= 0} aria-label={t('property.calPrevAria')} onClick={() => setOffset(o => Math.max(0, o - 1))}><span aria-hidden="true">‹</span></button>
          <button type="button" className="cal-nav" style={btn} aria-label={t('property.calNextAria')} onClick={() => setOffset(o => o + 1)}><span aria-hidden="true">›</span></button>
        </div>
      </div>
      {header}
      <div style={{ display: 'flex', gap: fill ? 16 : 24, flexWrap: 'wrap' }}>
        {list.map(([y, m]) => <MonthGrid key={`${y}-${m}`} year={y} month={m} booked={booked} onToggle={onToggle} compact={fill} />)}
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 12, fontSize: 13, color: '#555' }}>
        <span><span style={{ display: 'inline-block', width: 12, height: 12, background: '#dcfce7', borderRadius: 3, marginRight: 4 }} />{t('property.calAvailable')}</span>
        <span><span style={{ display: 'inline-block', width: 12, height: 12, background: '#fee2e2', borderRadius: 3, marginRight: 4 }} />{t('property.calBooked')}</span>
      </div>
    </div>
  )
}
