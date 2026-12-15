'use client'
// Admin tabs that use the Express + MongoDB backend (/api/v1/admin/*):
// Overview (dashboard), Enquiries, Users.
import { stayTypesOf } from '@/lib/propertyTypes'
import type { StayTypes } from '@/lib/types'
import { useCallback, useEffect, useId, useState } from 'react'

const G = '#1f3d2b'

type Meta = { page: number; limit: number; total: number; pages: number }
type ApiResult<T> = { ok: true; data: T; meta?: Meta } | { ok: false; status: number; error: string }

async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const r = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
    if (r.status === 204) return { ok: true, data: undefined as T }
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return { ok: false, status: r.status, error: d.error || `Request failed (${r.status})` }
    return { ok: true, data: d.data, meta: d.meta }
  } catch {
    return { ok: false, status: 0, error: 'Cannot reach the server.' }
  }
}

const card: React.CSSProperties = { background: 'white', border: '1px solid #ece4d6', borderRadius: 16, padding: 20, boxShadow: '0 1px 3px rgba(60,45,20,0.06)', minWidth: 0, boxSizing: 'border-box' }
const input: React.CSSProperties = { padding: '9px 12px', border: '1px solid #e4dccf', borderRadius: 10, fontSize: 14, background: '#fffdf9', fontFamily: 'inherit', minWidth: 0 }
const fmt = (d?: string) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const fmtDay = (d?: string) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

function Notice({ status, error, onRetry }: { status: number; error: string; onRetry: () => void }) {
  const notConnected = status === 404 || status === 0
  return (
    <div style={{ ...card, textAlign: 'center', padding: 36 }}>
      <div style={{ fontSize: 30, marginBottom: 8 }}>{notConnected ? '🔌' : '⚠️'}</div>
      <h3 style={{ margin: '0 0 6px', color: G }}>{notConnected ? 'Backend not connected' : 'Could not load'}</h3>
      <p style={{ margin: '0 auto 14px', color: '#6b5e4b', fontSize: 14, maxWidth: 460 }}>
        {notConnected
          ? 'This section needs the Express + MongoDB backend. Start it (cd server && npm run dev) and set BACKEND_URL in .env.local, then restart the website.'
          : error}
      </p>
      <button className="ab" onClick={onRetry}>Try again</button>
    </div>
  )
}

function Pager({ meta, onPage }: { meta?: Meta; onPage: (p: number) => void }) {
  if (!meta || meta.pages <= 1) return null
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 16 }}>
      <button className="ab" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>← Prev</button>
      <span style={{ fontSize: 13, color: '#6b5e4b' }}>Page {meta.page} of {meta.pages} · {meta.total} total</span>
      <button className="ab" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)}>Next →</button>
    </div>
  )
}

function Badge({ text, tone }: { text: string; tone: 'green' | 'red' | 'amber' | 'gray' | 'blue' }) {
  const c = { green: ['#d9f2e0', '#1f5f35'], red: ['#fde2df', '#a3352a'], amber: ['#fbe7c6', '#8a5a12'], gray: ['#efebe4', '#5c5245'], blue: ['#dde9f8', '#1e4e8c'] }[tone]
  return <span style={{ background: c[0], color: c[1], fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999, whiteSpace: 'nowrap' }}>{text}</span>
}

// Debounced search box value
function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

const STATUS_TONE = { new: 'blue', contacted: 'amber', closed: 'gray' } as const

/* ------------------------------ Overview ------------------------------ */
type EnqRecent = { id: string; name: string; status: 'new' | 'contacted' | 'closed'; createdAt: string; checkIn?: string; checkOut?: string; guests?: string; propertyTitle?: string; source: string }
type EnqStats = { total: number; new: number; contacted: number; closed: number; last7Days: number; prev7Days: number; daily: { date: string; count: number }[]; recent: EnqRecent[] }
type PropStat = {
  kind: string; propertyType: string // kind: 'farm' | 'hotel' | 'tag:…'
  id: string; title: string; location: string; price: string; coverImage: string; hidden: boolean; photos: number
  occupancy: { next7: number; next30: number; thisMonth: number; bookedNext7: number; bookedNext30: number; bookedToday: boolean }
  nextFreeDate: string | null; upcomingStays: { from: string; to: string; nights: number }[]
  staysNext30?: { from: string; to: string; nights: number }[]
  next30Days: { date: string; booked: boolean }[]; enquiries: EnqStats; issues: string[]
}
type Summary = {
  generatedAt: string
  users: { total: number; active: number; blocked: number; admins: number; newLast7Days: number }
  properties: { live: number; visible: number; hidden: number; inRecovery: number; bookedNightsNext30Days: number; bookedNightsNext7Days: number; occupancyNext30Days: number; occupancyNext7Days: number; occupiedToday: number; needAttention: number }
  enquiries: EnqStats & { unassigned: number }
  propertyStats: PropStat[]
  kinds?: Record<string, { properties: Summary['properties']; enquiries: Summary['enquiries'] }>
}

const ACCENT = '#2e8540'         // validated chart green (data marks)
const TRACK = '#e3eee5'          // lighter step of the same hue (meter track / empty cells)
const INK2 = '#6b5e4b', INK3 = '#6b5e4b' // INK3 was #9b8d77: too faint to read on white (contrast)
// adds the year only when it isn't the current year (e.g. "26 Nov 2027")
const dShort = (k?: string | null) => { if (!k) return '—'; const d = new Date(k + 'T00:00:00'); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }) }
const dDay = (k: string) => String(new Date(k + 'T00:00:00').getDate())
const dWeek = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' })
const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }

function Tile({ label, value, sub, children, onClick }: { label: string; value: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode; onClick?: () => void }) {
  return (
    <div style={{ ...card, padding: 18, cursor: onClick ? 'pointer' : 'default' }} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={e => { if (onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick() } }}>
      <div style={{ fontSize: 13, color: INK2 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 600, color: '#1f1f1f', margin: '6px 0 4px', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{value}</div>
      {children}
      {sub && <div style={{ fontSize: 12, color: INK3, marginTop: 6 }}>{sub}</div>}
    </div>
  )
}

function Meter({ pct, label }: { pct: number; label: string }) {
  return (
    <div role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label} style={{ height: 8, borderRadius: 999, background: TRACK, overflow: 'hidden' }}>
      <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: ACCENT, borderRadius: 999, minWidth: pct > 0 ? 6 : 0 }} />
    </div>
  )
}

function Delta({ now, prev }: { now: number; prev: number }) {
  if (now === prev) return <span>Same as the week before</span>
  const up = now > prev
  return <span style={{ color: up ? '#1f6b34' : '#a3352a', fontWeight: 600 }}>{up ? '▲' : '▼'} {Math.abs(now - prev)} vs the week before</span>
}

// Single-series bar chart: enquiries per day (last 14 days). Hover/focus shows the exact value.
function DailyBars({ data, title }: { data: { date: string; count: number }[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map(d => d.count))
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max]
  const H = 120, W = 100 / data.length
  const total = data.reduce((n, d) => n + d.count, 0)
  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
        <b style={{ fontSize: 15 }}>{title}</b><span style={{ fontSize: 12, color: INK3 }}>{total} in 14 days</span>
      </figcaption>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ position: 'relative', width: 18, height: H, fontSize: 11, color: INK3, textAlign: 'right' }} aria-hidden="true">
          {ticks.map(t => <span key={t} style={{ position: 'absolute', right: 0, bottom: (t / max) * H - 6 }}>{t}</span>)}
        </div>
        <div style={{ flex: 1, position: 'relative', height: H }} onMouseLeave={() => setHover(null)}>
          {ticks.map(t => <div key={t} style={{ position: 'absolute', left: 0, right: 0, bottom: (t / max) * H, borderTop: `1px ${t === 0 ? 'solid #d6cbb8' : 'dashed #efe8dc'}` }} />)}
          {data.map((d, i) => {
            const h = (d.count / max) * H
            return (
              <div key={d.date} role="img" tabIndex={0} aria-label={`${dShort(d.date)}: ${d.count} enquir${d.count === 1 ? 'y' : 'ies'}`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                style={{ position: 'absolute', left: `${i * W}%`, width: `${W}%`, bottom: 0, top: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', outline: 'none', cursor: 'default' }}>
                <div style={{ width: '56%', maxWidth: 22, height: d.count ? Math.max(h, 3) : 0, background: ACCENT, borderRadius: '4px 4px 0 0', opacity: hover === null || hover === i ? 1 : 0.45, transition: 'opacity .15s' }} />
              </div>
            )
          })}
          {hover !== null && (
            <div role="tooltip" style={{ position: 'absolute', bottom: H + 6, left: `${Math.min(Math.max((hover + 0.5) * W, 12), 88)}%`, transform: 'translateX(-50%)', background: '#1f1f1f', color: 'white', fontSize: 12, padding: '5px 9px', borderRadius: 8, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
              {dWeek(data[hover].date)} {dShort(data[hover].date)} · <b>{data[hover].count}</b> enquir{data[hover].count === 1 ? 'y' : 'ies'}
            </div>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', marginLeft: 26, fontSize: 11, color: INK3, marginTop: 6 }} aria-hidden="true">
        {data.map((d, i) => <span key={d.date} style={{ width: `${W}%`, textAlign: 'center' }}>{i % 2 === 0 || i === data.length - 1 ? dDay(d.date) : ''}</span>)}
      </div>
    </figure>
  )
}

// 30 small cells: one per night, filled = booked
function AvailabilityStrip({ days }: { days: { date: string; booked: boolean }[] }) {
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(15, 1fr)', gap: 4 }}>
        {days.map((d, i) => (
          <div key={d.date} role="img" title={`${dWeek(d.date)} ${dShort(d.date)}: ${d.booked ? 'Booked' : 'Available'}`} aria-label={`${dShort(d.date)} ${d.booked ? 'booked' : 'available'}`}
            style={{ aspectRatio: '1', borderRadius: 4, background: d.booked ? ACCENT : TRACK, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: d.booked ? 'white' : INK2, fontWeight: i === 0 ? 700 : 400, outline: i === 0 ? '2px solid #1f3d2b' : 'none', outlineOffset: 1 }}>
            {new Date(d.date + 'T00:00:00').getDate()}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 14, fontSize: 12, color: INK2, marginTop: 8 }}>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: ACCENT, marginRight: 5 }} />Booked</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: TRACK, marginRight: 5 }} />Available</span>
        <span style={{ marginLeft: 'auto' }}>Outlined = today</span>
      </div>
    </div>
  )
}

function RecentEnquiries({ list, onAll }: { list: EnqRecent[]; onAll: () => void }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: 8 }}>
        <b style={{ fontSize: 15 }}>Latest enquiries</b>
        <button className="ab ab-ghost" style={{ marginLeft: 'auto', height: 28 }} onClick={onAll}>View all →</button>
      </div>
      {list.length === 0 ? <p style={{ color: INK3, fontSize: 14, margin: '8px 0' }}>No enquiries yet.</p> : (
        <div style={{ display: 'grid', gap: 2, gridTemplateColumns: 'minmax(0, 1fr)' }}>
          {list.map(e => (
            <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 0', borderTop: '1px solid #f1ebe1', flexWrap: 'wrap', minWidth: 0 }}>
              <b style={{ fontSize: 14, minWidth: 0, overflowWrap: 'anywhere' }}>{e.name}</b>
              <Badge text={e.status} tone={STATUS_TONE[e.status]} />
              <span style={{ fontSize: 13, color: INK2, flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {[e.propertyTitle, e.checkIn && `${dShort(e.checkIn)}${e.checkOut ? ` → ${dShort(e.checkOut)}` : ''}`, e.guests && `${e.guests} guests`].filter(Boolean).join(' · ')}
              </span>
              <span style={{ fontSize: 12, color: INK3 }}>{ago(e.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function DashboardPanel({ onGo, onOpenProperty, unsaved = false, stayTypes, onDiscard }: { onGo: (tab: 'enquiries' | 'users' | 'properties') => void; onOpenProperty: (id: string) => void; unsaved?: boolean; stayTypes?: StayTypes; onDiscard?: () => void }) {
  const SK = stayTypesOf(stayTypes)
  const chip = (k: string, small = false) => <span style={{ background: SK.get(k).color, color: 'white', fontSize: small ? 11 : 12, fontWeight: 700, padding: small ? '1px 8px' : '3px 10px', borderRadius: 999, whiteSpace: 'nowrap' }}>{SK.get(k).icon} {SK.get(k).one}</span>
  const [res, setRes] = useState<ApiResult<Summary> | null>(null)
  const [scope, setScope] = useState<string>('all')
  const [loading, setLoading] = useState(false)
  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true)
    api<Summary>('/api/v1/admin/dashboard').then(r => {
      // a failed background refresh keeps the last good numbers on screen
      setRes(prev => (silent && !r.ok && prev?.ok ? prev : r))
      setLoading(false)
    })
  }, [])
  useEffect(() => { load() }, [load])
  // Keep the numbers fresh: every minute, and whenever you come back to this browser tab
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(true) }, 60_000)
    const onVis = () => { if (document.visibilityState === 'visible') load(true) }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis) }
  }, [load])
  // re-render every 30s so "Updated x min ago" stays true
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30_000); return () => clearInterval(t) }, [])

  if (!res) return <div style={{ ...card, color: INK2 }}>Loading overview…</div>
  if (!res.ok) return <Notice {...res} onRetry={() => load()} />
  const s0 = res.data
  // scope: 'all' | 'kind:farm' | 'kind:hotel' | a property id
  const kindScope: string | null = scope.startsWith('kind:') && s0.kinds?.[scope.slice(5)] ? scope.slice(5) : null
  const s: Summary = kindScope && s0.kinds
    ? { ...s0, properties: { ...s0.kinds[kindScope].properties, inRecovery: s0.properties.inRecovery }, enquiries: { ...s0.kinds[kindScope].enquiries, unassigned: s0.enquiries.unassigned }, propertyStats: s0.propertyStats.filter(p => p.kind === kindScope) }
    : s0
  const prop = scope === 'all' || kindScope ? null : s0.propertyStats.find(p => p.id === scope) ?? null
  const kn: Record<string, number> = Object.fromEntries(SK.list.map(k => [k.key, s0.propertyStats.filter(p => p.kind === k.key).length]))
  const usedKinds = SK.list.filter(k => kn[k.key] > 0 && s0.kinds?.[k.key]).map(k => k.key)
  const grid = (min: number): React.CSSProperties => ({ display: 'grid', gap: 16, gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))` })

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ margin: 0, fontSize: 26, color: G }}>Overview</h1>
          <p style={{ margin: '4px 0 0', color: INK2, fontSize: 14 }}>Bookings, enquiries and what needs your attention. Updated {ago(s.generatedAt)}.</p>
        </div>
        {/* Refresh = reload the numbers AND undo all unsaved changes (back to what is saved) */}
        <button className="ab" onClick={() => { onDiscard?.(); load() }} disabled={loading}>{loading ? 'Refreshing…' : '↻ Refresh'}</button>
      </div>
      {unsaved && (
        <div role="status" style={{ background: '#fbe7c6', color: '#8a5a12', borderRadius: 12, padding: '10px 14px', fontSize: 13, marginBottom: 14 }}>
          You have unsaved changes. The Overview shows what is saved, so click <b>Save changes</b> to see them here. Click <b>↻ Refresh</b> (or reload the page) to undo all unsaved changes.
        </div>
      )}

      {/* scope switcher — row 1: All / Farmhouses / Hotels · row 2: the properties of the chosen kind */}
      {(() => {
        const activeKind: string | null = kindScope ?? (prop ? prop.kind : null)
        const pill = (key: string, on: boolean, onClick: () => void, icon: React.ReactNode, label: string, badge: number) => (
          <button key={key} role="tab" aria-selected={on} onClick={onClick}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px 6px 6px', borderRadius: 999, border: `1px solid ${on ? '#1f3d2b' : '#e4dccf'}`, background: on ? '#1f3d2b' : 'white', color: on ? 'white' : '#3b3328', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit', fontSize: 13, maxWidth: 260 }}>
            {icon}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: on ? 600 : 500 }}>{label}</span>
            {badge > 0 && <span style={{ background: on ? '#e8c77a' : '#dde9f8', color: on ? '#1f3d2b' : '#1e4e8c', borderRadius: 999, fontSize: 11, fontWeight: 700, padding: '1px 7px' }} title={`${badge} new enquiries`}>{badge}</span>}
          </button>
        )
        const dot = (on: boolean, bg: string, content: React.ReactNode) => <span style={{ width: 28, height: 28, borderRadius: '50%', background: on ? 'rgba(255,255,255,.18)' : bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{content}</span>
        const list = activeKind ? s0.propertyStats.filter(p => p.kind === activeKind) : []
        return (
          <>
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6, marginBottom: activeKind ? 10 : 18, scrollbarWidth: 'thin' }} role="tablist" aria-label="Choose property type">
              {pill('all', scope === 'all', () => setScope('all'), dot(scope === 'all', '#f3efe7', '▦'), 'All properties', s0.enquiries.new)}
              {s0.kinds && usedKinds.map(k =>
                pill(k, activeKind === k, () => setScope(`kind:${k}`), dot(activeKind === k, SK.get(k).soft, SK.get(k).icon || '•'), `${SK.get(k).label} (${kn[k]})`, s0.kinds![k].enquiries.new))}
            </div>
            {activeKind && (
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '10px', marginBottom: 18, scrollbarWidth: 'thin', background: SK.get(activeKind).soft, borderRadius: 14, borderLeft: `4px solid ${SK.get(activeKind).color}` }} role="tablist" aria-label="Choose property">
                {pill(`kind:${activeKind}`, scope === `kind:${activeKind}`, () => setScope(`kind:${activeKind}`), dot(scope === `kind:${activeKind}`, 'white', '▦'), `All ${SK.get(activeKind).label.toLowerCase()}`, 0)}
                {list.map(p => pill(p.id, scope === p.id, () => setScope(p.id),
                  <span style={{ width: 28, height: 28, borderRadius: '50%', background: `#eee6d8 center/cover url("${p.coverImage}")`, flexShrink: 0, opacity: p.hidden ? 0.5 : 1 }} />, p.title, p.enquiries.new))}
              </div>
            )}
          </>
        )
      })()}

      {!prop ? (
        /* ------------------------- ALL ------------------------- */
        <div style={{ display: 'grid', gap: 16 }}>
          {kindScope && (
            <div style={{ ...card, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: SK.get(kindScope).soft, borderLeft: `5px solid ${SK.get(kindScope).color}` }}>
              {chip(kindScope)} <span style={{ fontSize: 14, color: INK2 }}>Showing only {SK.get(kindScope).label.toLowerCase()}: numbers, enquiries and bookings below are for these {s.propertyStats.length} properties.</span>
              <button className="ab" style={{ marginLeft: 'auto' }} onClick={() => setScope('all')}>Show all</button>
            </div>
          )}
          {!kindScope && s0.kinds && usedKinds.length > 1 && (
            <div style={grid(280)}>
              {usedKinds.map(k => {
                const t = s0.kinds![k]
                return (
                  <div key={k} role="button" tabIndex={0} onClick={() => setScope(`kind:${k}`)} onKeyDown={e => { if (e.key === 'Enter') setScope(`kind:${k}`) }}
                    style={{ ...card, cursor: 'pointer', borderTop: `4px solid ${SK.get(k).color}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                      {chip(k)}<b style={{ fontSize: 15 }}>{SK.get(k).label}</b>
                      <span style={{ marginLeft: 'auto', fontSize: 12, color: INK3 }}>Details →</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, fontSize: 12, color: INK2 }}>
                      {([[t.properties.live, 'properties'], [`${t.properties.occupancyNext30Days}%`, 'booked · 30d'], [t.properties.occupiedToday, 'booked tonight'], [t.enquiries.new, 'new enquiries']] as const).map(([v, l]) => (
                        <div key={l}><div style={{ fontSize: 22, fontWeight: 600, color: '#1f1f1f', fontVariantNumeric: 'tabular-nums' }}>{v}</div>{l}</div>
                      ))}
                    </div>
                    <div style={{ marginTop: 10 }}><Meter pct={t.properties.occupancyNext30Days} label={`${SK.get(k).label} occupancy next 30 days`} /></div>
                  </div>
                )
              })}
            </div>
          )}
          <div style={grid(210)}>
            <Tile label="New enquiries" value={s.enquiries.new} onClick={() => onGo('enquiries')} sub={<><Delta now={s.enquiries.last7Days} prev={s.enquiries.prev7Days} /> · {s.enquiries.last7Days} this week</>} />
            <Tile label="Occupancy · next 30 days" value={`${s.properties.occupancyNext30Days}%`} sub={`${s.properties.bookedNightsNext30Days} of ${s.properties.live * 30} nights booked`}>
              <Meter pct={s.properties.occupancyNext30Days} label="Occupancy next 30 days" />
            </Tile>
            <Tile label="Booked tonight" value={<>{s.properties.occupiedToday}<span style={{ fontSize: 16, color: INK3 }}> / {s.properties.live}</span></>} sub={`Next 7 days: ${s.properties.occupancyNext7Days}% occupied (${s.properties.bookedNightsNext7Days} nights)`} />
            <Tile label="Properties on website" value={s.properties.visible} onClick={() => onGo('properties')}
              sub={[s.properties.hidden && `${s.properties.hidden} hidden`, s.properties.inRecovery && `${s.properties.inRecovery} in Recovery`, s.properties.needAttention && `${s.properties.needAttention} need attention`].filter(Boolean).join(' · ') || 'All live and complete'} />
          </div>

          <div style={grid(340)}>
            <div style={card}><DailyBars data={s.enquiries.daily} title="Enquiries per day" />
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: INK2, marginTop: 14, paddingTop: 12, borderTop: '1px solid #f1ebe1' }}>
                <span><b style={{ color: '#1f1f1f' }}>{s.enquiries.new}</b> new</span>
                <span><b style={{ color: '#1f1f1f' }}>{s.enquiries.contacted}</b> contacted</span>
                <span><b style={{ color: '#1f1f1f' }}>{s.enquiries.closed}</b> closed</span>
                <span style={{ marginLeft: 'auto' }}>{s.enquiries.total} total</span>
              </div>
            </div>
            <div style={card}><RecentEnquiries list={s.enquiries.recent} onAll={() => onGo('enquiries')} /></div>
          </div>

          {/* every property at a glance */}
          <div style={card}>
            <b style={{ fontSize: 15 }}>Property performance</b>
            <p style={{ margin: '4px 0 12px', fontSize: 13, color: INK3 }}>Click a property for its full details.</p>
            <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Property performance table (scroll sideways to see all columns)">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 720 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: INK2, fontSize: 12 }}>
                    <th style={{ padding: '8px 6px', fontWeight: 600 }}>Property</th>
                    <th style={{ padding: '8px 6px', fontWeight: 600, width: 170 }}>Occupancy · 30 days</th>
                    <th style={{ padding: '8px 6px', fontWeight: 600, textAlign: 'right' }}>New enq.</th>
                    <th style={{ padding: '8px 6px', fontWeight: 600 }}>Upcoming bookings · next 30 days</th>
                    <th style={{ padding: '8px 6px', fontWeight: 600 }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {s.propertyStats.map(p => (
                    <tr key={p.id} onClick={() => setScope(p.id)} style={{ borderTop: '1px solid #f1ebe1', cursor: 'pointer' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#faf7f2')} onMouseLeave={e => (e.currentTarget.style.background = '')}>
                      <td style={{ padding: '10px 6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 40, height: 30, borderRadius: 6, background: `#eee6d8 center/cover url("${p.coverImage}")`, flexShrink: 0 }} />
                          <span style={{ fontWeight: 500, lineHeight: 1.3 }}>{p.title}{p.kind && <span style={{ marginLeft: 6, verticalAlign: 'middle' }}>{chip(p.kind, true)}</span>}</span>
                        </div>
                      </td>
                      <td style={{ padding: '10px 6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1 }}><Meter pct={p.occupancy.next30} label={`${p.title} occupancy`} /></div><span style={{ fontVariantNumeric: 'tabular-nums', width: 36, textAlign: 'right' }}>{p.occupancy.next30}%</span></div>
                      </td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: p.enquiries.new ? 700 : 400 }}>{p.enquiries.new}</td>
                      <td style={{ padding: '10px 6px' }}>
                        {(p.staysNext30 ?? []).length === 0 ? <span style={{ color: INK3, fontSize: 13 }}>No bookings</span> : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {(p.staysNext30 ?? []).map(st => (
                              <span key={st.from} title={`${st.nights} night${st.nights > 1 ? 's' : ''} booked`}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '3px 8px', borderRadius: 999, background: '#eef3ec', color: '#1f3d2b', whiteSpace: 'nowrap' }}>
                                <span style={{ width: 6, height: 6, borderRadius: 2, background: ACCENT }} />
                                {dShort(st.from)}{st.nights > 1 ? ` → ${dShort(st.to)}` : ''}
                                <span style={{ color: INK2 }}>· {st.nights}N</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 6px' }}>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {p.hidden ? <Badge text="Hidden" tone="amber" /> : <Badge text="Live" tone="green" />}
                          {p.issues.length > 0 && <Badge text={`${p.issues.length} to fix`} tone="red" />}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={grid(300)}>
            <div style={card}>
              <b style={{ fontSize: 15 }}>Needs attention</b>
              {s.propertyStats.every(p => !p.issues.length) ? <p style={{ color: INK3, fontSize: 14 }}>✓ Every property has photos, description, amenities, price and map.</p> : (
                <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
                  {s.propertyStats.filter(p => p.issues.length).map(p => (
                    <li key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap', fontSize: 13 }}>
                      <span aria-hidden="true">⚠️</span>
                      <span style={{ flex: '1 1 180px' }}><b>{p.title}</b><br /><span style={{ color: INK2 }}>{p.issues.join(' · ')}</span></span>
                      <button className="ab" style={{ height: 30 }} onClick={() => onOpenProperty(p.id)}>Fix</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div style={card}>
              <b style={{ fontSize: 15 }}>Admin team</b>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10, fontSize: 13, color: INK2 }}>
                                <div><div style={{ fontSize: 22, fontWeight: 600, color: '#1f1f1f' }}>{s.users.admins}</div>admins</div>
                <div><div style={{ fontSize: 22, fontWeight: 600, color: '#1f1f1f' }}>{s.users.active}</div>active</div>
                <div><div style={{ fontSize: 22, fontWeight: 600, color: '#1f1f1f' }}>{s.users.newLast7Days}</div>new this week</div>
                <div><div style={{ fontSize: 22, fontWeight: 600, color: '#1f1f1f' }}>{s.users.blocked}</div>blocked</div>
              </div>
              <button className="ab" style={{ marginTop: 12 }} onClick={() => onGo('users')}>Manage admin team →</button>
              {s.enquiries.unassigned > 0 && <p style={{ fontSize: 12, color: INK3, margin: '12px 0 0' }}>{s.enquiries.unassigned} enquir{s.enquiries.unassigned === 1 ? 'y' : 'ies'} came from the general contact form (no property chosen).</p>}
            </div>
          </div>
        </div>
      ) : (
        /* ---------------------- ONE PROPERTY ---------------------- */
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ ...card, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', padding: 14 }}>
            <div style={{ width: 120, height: 84, borderRadius: 12, background: `#eee6d8 center/cover url("${prop.coverImage}")`, flexShrink: 0 }} />
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 19, color: '#1f1f1f' }}>{prop.title}</h2>
                {prop.kind && chip(prop.kind)}
                {prop.hidden ? <Badge text="Hidden from website" tone="amber" /> : <Badge text="Live" tone="green" />}
              </div>
              <div style={{ fontSize: 13, color: INK2, marginTop: 4 }}>📍 {prop.location || '—'} · {prop.price || 'No price'} · 📷 {prop.photos}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a className="ab" href={`/property/${prop.id}`} target="_blank" rel="noreferrer">View on site</a>
              <button className="ab ab-primary" onClick={() => onOpenProperty(prop.id)}>Edit property</button>
            </div>
          </div>

          <div style={grid(200)}>
            <Tile label="New enquiries" value={prop.enquiries.new} sub={<><Delta now={prop.enquiries.last7Days} prev={prop.enquiries.prev7Days} /> · {prop.enquiries.total} total</>} onClick={() => onGo('enquiries')} />
            <Tile label="Occupancy · next 30 days" value={`${prop.occupancy.next30}%`} sub={`${prop.occupancy.bookedNext30} of 30 nights booked`}><Meter pct={prop.occupancy.next30} label="Occupancy next 30 days" /></Tile>
            <Tile label="This month" value={`${prop.occupancy.thisMonth}%`} sub={`Next 7 days: ${prop.occupancy.next7}% (${prop.occupancy.bookedNext7} nights)`}><Meter pct={prop.occupancy.thisMonth} label="Occupancy this month" /></Tile>
            <Tile label="Next available night" value={<span style={{ fontSize: 24 }}>{prop.nextFreeDate ? dShort(prop.nextFreeDate) : 'Fully booked'}</span>} sub={prop.occupancy.bookedToday ? 'Booked tonight' : 'Free tonight'} />
          </div>

          <div style={grid(340)}>
            <div style={card}>
              <b style={{ fontSize: 15 }}>Next 30 nights</b>
              <div style={{ marginTop: 12 }}><AvailabilityStrip days={prop.next30Days} /></div>
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #f1ebe1' }}>
                <b style={{ fontSize: 14 }}>Upcoming booked stays</b>
                {prop.upcomingStays.length === 0 ? <p style={{ fontSize: 13, color: INK3, margin: '6px 0 0' }}>No booked dates ahead.</p> : (
                  <ul style={{ margin: '8px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6, fontSize: 13 }}>
                    {prop.upcomingStays.map(st => (
                      <li key={st.from} style={{ display: 'flex', gap: 8 }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: ACCENT, marginTop: 5, flexShrink: 0 }} />
                        <span>{dShort(st.from)}{st.nights > 1 ? ` → ${dShort(st.to)}` : ''} <span style={{ color: INK3 }}>· {st.nights} night{st.nights > 1 ? 's' : ''}</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div style={card}>
              <DailyBars data={prop.enquiries.daily} title="Enquiries per day" />
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #f1ebe1' }}><RecentEnquiries list={prop.enquiries.recent} onAll={() => onGo('enquiries')} /></div>
            </div>
          </div>

          <div style={card}>
            <b style={{ fontSize: 15 }}>Listing health</b>
            {prop.issues.length === 0 ? <p style={{ fontSize: 14, color: '#1f6b34', margin: '8px 0 0' }}>✓ Looks complete: photos, description, amenities, price and map are all set.</p> : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                {prop.issues.map(i => <Badge key={i} text={i} tone="red" />)}
                <button className="ab" style={{ marginLeft: 'auto' }} onClick={() => onOpenProperty(prop.id)}>Fix in editor →</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------ Enquiries ------------------------------ */
type Enquiry = {
  id: string; name: string; phone?: string; email?: string; propertyId?: string; propertyTitle?: string
  checkIn?: string; checkOut?: string; guests?: string; message?: string; source: string
  status: 'new' | 'contacted' | 'closed'; adminNote?: string; createdAt: string
}

// Private note for the team on one enquiry (PATCH … { adminNote }). Shows the saved note; "Add / Edit note" opens a small box.
function EnquiryNote({ e, disabled, onSave }: { e: Enquiry; disabled: boolean; onSave: (note: string) => Promise<boolean> }) {
  const saved = e.adminNote ?? ''
  const [open, setOpen] = useState(false)
  const [t, setT] = useState(saved)
  const [busy, setBusy] = useState(false)
  const id = useId()
  useEffect(() => { if (!open) setT(saved) }, [saved, open])
  const submit = async () => { setBusy(true); const ok = await onSave(t.trim()); setBusy(false); if (ok) setOpen(false) }
  if (!open) return (
    <div style={{ marginTop: 10 }}>
      {saved && (
        <div style={{ background: '#fdf6e3', border: '1px solid #f0e2bd', borderRadius: 10, padding: '8px 12px', fontSize: 14, color: '#4a4136', lineHeight: 1.5 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#8a5a12', marginBottom: 2 }}>📝 Note (only admins see this)</div>
          <div data-note style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{saved}</div>
        </div>
      )}
      <button className="ab ab-ghost" style={{ marginTop: saved ? 6 : 0, paddingLeft: saved ? 10 : 0 }} disabled={disabled} onClick={() => setOpen(true)}>{saved ? 'Edit note' : '+ Add note'}</button>
    </div>
  )
  return (
    <div style={{ marginTop: 10 }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#6b5e4b', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Note <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(only admins see this)</span></label>
      <textarea id={id} autoFocus rows={3} maxLength={2000} value={t} onChange={ev => setT(ev.target.value)} placeholder="e.g. Called on Monday, wants a quote for 20 guests"
        style={{ ...input, display: 'block', width: '100%', boxSizing: 'border-box', resize: 'vertical', lineHeight: 1.5 }} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button className="ab ab-primary" disabled={busy || disabled || t.trim() === saved} onClick={submit}>{busy ? 'Saving…' : 'Save note'}</button>
        <button className="ab" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6b5e4b' }}>{t.length} / 2000</span>
      </div>
    </div>
  )
}

export function EnquiriesPanel() {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  const [page, setPage] = useState(1)
  const [res, setRes] = useState<ApiResult<Enquiry[]> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: '20' })
    if (status) p.set('status', status)
    if (search.trim()) p.set('search', search.trim())
    api<Enquiry[]>(`/api/v1/admin/enquiries?${p}`).then(r => {
      // the last row of a later page was removed / moved to another status → step back instead of showing an empty page
      if (r.ok && r.data.length === 0 && page > 1) setPage(pg => Math.max(1, pg - 1))
      else setRes(r)
    })
  }, [page, status, search])
  useEffect(() => { load() }, [load])
  useEffect(() => { setPage(1) }, [status, search])

  const patch = async (id: string, body: Partial<Enquiry>) => {
    setBusy(id)
    const r = await api<Enquiry>(`/api/v1/admin/enquiries/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
    setBusy(null)
    if (!r.ok) { alert(r.error); return false }
    // with a status filter on, a row whose status changed no longer belongs in this list → reload it
    if (status && body.status && body.status !== status) load()
    else setRes(prev => (prev && prev.ok ? { ...prev, data: prev.data.map(e => (e.id === id ? { ...e, ...body, ...(r.data ?? {}) } : e)) } : prev))
    return true
  }
  const remove = async (e: Enquiry) => {
    if (!confirm(`Delete the enquiry from ${e.name}? This cannot be undone.`)) return
    setBusy(e.id)
    const r = await api(`/api/v1/admin/enquiries/${e.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return alert(r.error)
    load()
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 4px', fontSize: 26, color: G }}>Enquiries</h1>
      <p style={{ margin: '0 0 16px', color: '#6b5e4b', fontSize: 14 }}>Messages sent from the website forms. Mark them as contacted or closed as you follow up.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input style={{ ...input, flex: '1 1 220px' }} type="search" aria-label="Search enquiries" placeholder="Search name, phone, email, property…" value={q} onChange={e => setQ(e.target.value)} />
        <select style={input} aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option><option value="new">New</option><option value="contacted">Contacted</option><option value="closed">Closed</option>
        </select>
      </div>
      {!res ? <div style={{ ...card, color: '#6b5e4b' }}>Loading…</div>
        : !res.ok ? <Notice {...res} onRetry={load} />
        : res.data.length === 0 ? <div style={{ ...card, textAlign: 'center', color: '#6b5e4b', padding: 36 }}>{search || status ? 'No enquiries match your filters.' : 'No enquiries yet. They appear here when guests send a message from the website.'}</div>
        : (
          <div style={{ display: 'grid', gap: 12 }}>
            {res.data.map(e => (
              <div key={e.id} style={{ ...card, opacity: busy === e.id ? 0.6 : 1 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 16, minWidth: 0, overflowWrap: 'anywhere' }}>{e.name}</b>
                  <Badge text={e.status} tone={STATUS_TONE[e.status]} />
                  <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6b5e4b' }}>{fmt(e.createdAt)} · via {e.source}</span>
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14, marginTop: 8, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {e.phone && <a href={`tel:${e.phone.replace(/\s/g, '')}`} style={{ color: G }}>📞 {e.phone}</a>}
                  {e.phone && <a href={`https://wa.me/${e.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`} target="_blank" rel="noreferrer" style={{ color: '#15803d' }}>WhatsApp</a>}
                  {e.email && <a href={`mailto:${e.email}`} style={{ color: G }}>✉️ {e.email}</a>}
                </div>
                <div style={{ fontSize: 14, color: '#4a4136', marginTop: 8, lineHeight: 1.6, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {e.propertyTitle && <div>🏡 {e.propertyTitle}</div>}
                  {(e.checkIn || e.checkOut) && <div>📅 {fmtDay(e.checkIn)}{e.checkOut ? ` → ${fmtDay(e.checkOut)}` : ''}</div>}
                  {e.guests && <div>👥 {e.guests} guests</div>}
                  {e.message && <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: '#faf7f2', borderRadius: 10, padding: '8px 12px', marginTop: 6 }}>{e.message}</div>}
                </div>
                <EnquiryNote e={e} disabled={busy === e.id} onSave={note => patch(e.id, { adminNote: note })} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                  {e.status !== 'contacted' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'contacted' })}>Mark contacted</button>}
                  {e.status !== 'closed' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'closed' })}>Close</button>}
                  {e.status !== 'new' && <button className="ab" disabled={busy === e.id} onClick={() => patch(e.id, { status: 'new' })}>Reopen</button>}
                  <button className="ab ab-del" style={{ marginLeft: 'auto' }} disabled={busy === e.id} onClick={() => remove(e)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      {res?.ok && <Pager meta={res.meta} onPage={setPage} />}
    </div>
  )
}

/* ------------------------------ Users ------------------------------ */
type User = { id: string; name: string; email: string; username?: string; phone?: string; role: 'user' | 'admin'; status: 'active' | 'blocked'; blockedReason?: string; lastLoginAt?: string; createdAt: string }

function AddUserForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: '', email: '', username: '', phone: '', password: '', role: 'admin' as const })
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const genPw = () => {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const a = new Uint32Array(12); crypto.getRandomValues(a)
    set({ password: Array.from(a, n => chars[n % chars.length]).join('') + Math.floor(Math.random() * 10) })
    setShow(true)
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (f.name.trim().length < 2) return setErr('Enter the full name (at least 2 characters).')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr('Enter a valid email address.')
    if (f.username && !/^[a-zA-Z0-9._-]{3,40}$/.test(f.username.trim())) return setErr('Login ID: 3–40 letters, numbers, dot, dash or underscore.')
    if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) return setErr('Password: at least 8 characters with a letter and a number.')
    if (!confirm(`Give ${f.name} access to this admin panel? They will be able to change everything on the website.`)) return
    setBusy(true)
    const r = await api('/api/v1/admin/users', { method: 'POST', body: JSON.stringify({ ...f, name: f.name.trim(), email: f.email.trim(), username: f.username.trim(), phone: f.phone.trim() }) })
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    alert(`Account created for ${f.name}.\n\nLogin: ${f.username.trim() || f.email.trim()}\nPassword: ${f.password}\nAdmin panel: /admin\n\nShare these details privately.`)
    onDone()
  }
  const lbl: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: '#6b5e4b', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '12px 0 6px' }
  const inp: React.CSSProperties = { ...input, width: '100%', boxSizing: 'border-box' }
  const uid = useId()
  return (
    <form onSubmit={submit} noValidate style={{ ...card, marginBottom: 16, borderColor: '#9db89f' }}>
      <h3 style={{ margin: 0, color: G }}>Add an admin</h3>
      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b5e4b' }}>This person will be able to log in at /admin and manage the website.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0 16px' }}>
        <div><label style={lbl} htmlFor={uid + 'name'}>Full name *</label><input id={uid + 'name'} style={inp} value={f.name} onChange={e => set({ name: e.target.value })} autoFocus maxLength={80} /></div>
        <div><label style={lbl} htmlFor={uid + 'email'}>Email *</label><input id={uid + 'email'} style={inp} type="email" value={f.email} onChange={e => set({ email: e.target.value })} maxLength={254} autoComplete="off" /></div>
        <div><label style={lbl} htmlFor={uid + 'login'}>Login ID <span style={{ fontWeight: 400, textTransform: 'none' }}>(optional)</span></label><input id={uid + 'login'} style={inp} value={f.username} placeholder="e.g. rahul" onChange={e => set({ username: e.target.value.replace(/\s/g, '') })} maxLength={40} autoComplete="off" /></div>
        <div><label style={lbl} htmlFor={uid + 'phone'}>Phone <span style={{ fontWeight: 400, textTransform: 'none' }}>(optional)</span></label><input id={uid + 'phone'} style={inp} value={f.phone} inputMode="tel" onChange={e => set({ phone: e.target.value.replace(/[^\d+\s-]/g, '') })} maxLength={20} /></div>
        <div>
          <label style={lbl} htmlFor={uid + 'pw'}>Password *</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input id={uid + 'pw'} style={{ ...inp, flex: 1 }} type={show ? 'text' : 'password'} value={f.password} onChange={e => set({ password: e.target.value })} maxLength={72} autoComplete="new-password" />
            <button type="button" className="ab" onClick={() => setShow(v => !v)}>{show ? 'Hide' : 'Show'}</button>
            <button type="button" className="ab" onClick={genPw} title="Generate a strong password">Generate</button>
          </div>
        </div>

      </div>
      {err && <div role="alert" style={{ marginTop: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 10px', borderRadius: 8, fontSize: 13 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
        <button type="button" className="ab" onClick={onCancel}>Cancel</button>
        <button type="submit" className="ab ab-primary" disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
      </div>
    </form>
  )
}

export function UsersPanel() {
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const search = useDebounced(q)
  // by default only people who can actually log in here; "Show all accounts" also lists accounts without admin access
  const [showAll, setShowAll] = useState(false)
  const role = showAll ? '' : 'admin'
  const [edit, setEdit] = useState<{ id: string; name: string; phone: string; err: string } | null>(null)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [res, setRes] = useState<ApiResult<User[]> | null>(null)
  const [me, setMe] = useState<User | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => { api<User>('/api/v1/users/me').then(r => r.ok && setMe(r.data)) }, [])
  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: '20' })
    if (search.trim()) p.set('search', search.trim())
    if (role) p.set('role', role)
    if (status) p.set('status', status)
    api<User[]>(`/api/v1/admin/users?${p}`).then(setRes)
  }, [page, search, role, status])
  useEffect(() => { load() }, [load])
  useEffect(() => { setPage(1) }, [search, role, status])

  const act = async (u: User, path: string, init: RequestInit, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return
    setBusy(u.id)
    const r = await api<User>(`/api/v1/admin/users/${u.id}${path}`, init)
    setBusy(null)
    if (!r.ok) return alert(r.error)
    load()
  }
  const resetPassword = async (u: User) => {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const a = new Uint32Array(10); crypto.getRandomValues(a)
    const suggested = Array.from(a, n => chars[n % chars.length]).join('') + (a[0] % 10)
    const pw = prompt(`New password for ${u.name}\n(at least 8 characters, with a letter and a number)\n\nA strong password is filled in. You can type your own:`, suggested)
    if (pw === null) return
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return alert('Password must be at least 8 characters and contain a letter and a number. Nothing was changed.')
    setBusy(u.id)
    const r = await api(`/api/v1/admin/users/${u.id}/password`, { method: 'PATCH', body: JSON.stringify({ password: pw }) })
    setBusy(null)
    if (!r.ok) return alert(r.error)
    alert(`Password updated for ${u.name}.\n\nLogin: ${u.username || u.email}\nPassword: ${pw}\nAdmin panel: /admin\n\nShare these details privately. Any old sessions were logged out.`)
  }
  const saveEdit = async (u: User) => {
    if (!edit) return
    const name = edit.name.trim(), phone = edit.phone.trim()
    if (name.length < 2) return setEdit({ ...edit, err: 'Enter the full name (at least 2 characters).' })
    if (phone && !/^\+?[0-9\s-]{7,20}$/.test(phone)) return setEdit({ ...edit, err: 'Enter a valid phone number (7–20 digits), or leave it empty.' })
    setBusy(u.id)
    const r = await api<User>(`/api/v1/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ name, phone }) })
    setBusy(null)
    if (!r.ok) return setEdit({ ...edit, err: r.error })
    setEdit(null)
    if (me?.id === u.id && r.data) setMe(r.data)
    load()
  }
  const block = (u: User) => {
    const reason = prompt(`Block ${u.name}? They will be logged out and cannot log in.\n\nReason (optional):`)
    if (reason === null) return
    act(u, '/block', { method: 'PATCH', body: JSON.stringify({ reason: reason.trim() || undefined }) })
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 4px', fontSize: 26, color: G }}>Admin team</h1>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <p style={{ margin: 0, color: '#6b5e4b', fontSize: 14, flex: 1, minWidth: 220 }}>People who can log in to this admin panel. Block someone or remove their admin access to stop them at once.</p>
        {!adding && <button className="ab ab-primary" onClick={() => setAdding(true)}>+ Add admin</button>}
      </div>
      {adding && <AddUserForm onCancel={() => setAdding(false)} onDone={() => { setAdding(false); load() }} />}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input style={{ ...input, flex: '1 1 220px' }} type="search" aria-label="Search people" placeholder="Search name, email, phone…" value={q} onChange={e => setQ(e.target.value)} />
        <select style={input} aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="blocked">Blocked</option></select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#4a4136', minHeight: 40, cursor: 'pointer' }}>
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} style={{ width: 18, height: 18, accentColor: G }} /> Show all accounts
        </label>
      </div>
      {showAll && <p style={{ margin: '-6px 0 14px', fontSize: 13, color: '#8a5a12' }}>Also showing accounts without admin access (for example created through the website's sign-up). Only give admin access to people you know.</p>}
      {!res ? <div style={{ ...card, color: '#6b5e4b' }}>Loading…</div>
        : !res.ok ? <Notice {...res} onRetry={load} />
        : res.data.length === 0 ? <div style={{ ...card, textAlign: 'center', color: '#6b5e4b', padding: 36 }}>{showAll ? 'No one found.' : 'No admins match. Tick “Show all accounts” to see accounts without admin access.'}</div>
        : (
          <div style={{ display: 'grid', gap: 10 }}>
            {res.data.map(u => {
              const self = me?.id === u.id
              return (
                <div key={u.id} style={{ ...card, padding: 16, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', opacity: busy === u.id ? 0.6 : 1 }}>
                  <div style={{ width: 42, height: 42, borderRadius: '50%', background: u.status === 'blocked' ? '#fde2df' : '#eef3ec', color: G, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, flexShrink: 0 }}>{u.name.charAt(0).toUpperCase()}</div>
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{u.name}</b>{self && <span style={{ fontSize: 12, color: '#6b5e4b' }}>(you)</span>}
                      {u.role !== 'admin' && <Badge text="no admin access" tone="gray" />}
                      {u.status === 'blocked' && <Badge text="blocked" tone="red" />}
                    </div>
                    <div style={{ fontSize: 13, color: '#6b5e4b', marginTop: 3, overflowWrap: 'anywhere' }}>{u.email}{u.username ? ` · Login ID: ${u.username}` : ''}{u.phone ? ` · ${u.phone}` : ''}</div>
                    <div style={{ fontSize: 12, color: '#6b5e4b', marginTop: 2 }}>Joined {fmt(u.createdAt)} · Last login {fmt(u.lastLoginAt)}{u.blockedReason ? ` · Reason: ${u.blockedReason}` : ''}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className="ab" disabled={busy === u.id} aria-expanded={edit?.id === u.id} onClick={() => setEdit(edit?.id === u.id ? null : { id: u.id, name: u.name, phone: u.phone ?? '', err: '' })}>Edit details</button>
                    {!self && (
                      <>
                        <button className="ab" disabled={busy === u.id} onClick={() => resetPassword(u)}>Reset password</button>
                        {u.status === 'active'
                          ? <button className="ab ab-del" disabled={busy === u.id} onClick={() => block(u)}>Block</button>
                          : <button className="ab" disabled={busy === u.id} onClick={() => act(u, '/unblock', { method: 'PATCH' })}>Unblock</button>}
                        {u.role !== 'admin' ? (
                          <button className="ab" disabled={busy === u.id} onClick={() => act(u, '', { method: 'PATCH', body: JSON.stringify({ role: 'admin' }) },
                            `Give ${u.name} admin access? They will be able to change everything on the website.`)}>Give admin access</button>
                        ) : (
                          <button className="ab" disabled={busy === u.id} onClick={() => act(u, '', { method: 'PATCH', body: JSON.stringify({ role: 'user' }) },
                            `Remove admin access for ${u.name}? They will no longer be able to log in to this admin panel. Their account is kept.`)}>Remove admin access</button>
                        )}
                        <button className="ab ab-del" disabled={busy === u.id} onClick={() => act(u, '', { method: 'DELETE' }, `Permanently delete ${u.name}'s account? This cannot be undone.`)}>Delete</button>
                      </>
                    )}
                  </div>
                  {edit?.id === u.id && (
                    <form onSubmit={ev => { ev.preventDefault(); saveEdit(u) }} noValidate style={{ flexBasis: '100%', borderTop: '1px solid #f1ebe1', paddingTop: 12 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 12 }}>
                        <label style={{ fontSize: 12, fontWeight: 600, color: '#6b5e4b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Full name
                          <input style={{ ...input, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6 }} value={edit.name} maxLength={80} autoFocus onChange={ev => setEdit({ ...edit, name: ev.target.value, err: '' })} />
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600, color: '#6b5e4b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Phone <span style={{ fontWeight: 400, textTransform: 'none' }}>(optional)</span>
                          <input style={{ ...input, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6 }} value={edit.phone} inputMode="tel" maxLength={20} onChange={ev => setEdit({ ...edit, phone: ev.target.value.replace(/[^\d+\s-]/g, ''), err: '' })} />
                        </label>
                      </div>
                      {edit.err && <div role="alert" style={{ marginTop: 10, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 10px', borderRadius: 8, fontSize: 13 }}>{edit.err}</div>}
                      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                        <button type="submit" className="ab ab-primary" disabled={busy === u.id}>{busy === u.id ? 'Saving…' : 'Save details'}</button>
                        <button type="button" className="ab" onClick={() => setEdit(null)}>Cancel</button>
                      </div>
                    </form>
                  )}
                </div>
              )
            })}
          </div>
        )}
      {res?.ok && <Pager meta={res.meta} onPage={setPage} />}
    </div>
  )
}
