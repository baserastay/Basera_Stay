'use client'
// "Duplicate property": copy an existing property as the starting point for a new one.
// The copy gets a new id, its own name, and starts hidden; things that belong to one place only
// (photos, booked dates, code, exact map link, booking-site links) are left empty to fill in.
import { useEffect, useRef, useState } from 'react'
import type { PropertyItem } from '@/lib/types'

const TAGLINE = /\s+[–—-]\s+a unit of\b.*$/i
/** "Aravali Farm – A Unit of Basera Stay's" → "aravali farm" (for comparing names) */
export const baseName = (t?: string) => (t ?? '').replace(TAGLINE, '').replace(/\s+/g, ' ').trim().toLowerCase()
const tagline = (t?: string) => (t ?? '').match(TAGLINE)?.[0] ?? ''

/** The new property: same details, new id/name, nothing that belongs only to the original. */
export function duplicateOf(src: PropertyItem, id: string, title: string): PropertyItem {
  const copy: PropertyItem = JSON.parse(JSON.stringify(src)) // deep copy: editing the copy never touches the original
  const { deletedAt: _d, ...rest } = copy
  return {
    ...rest,
    id, title, cardTitle: title,
    code: '',                      // automatic code (BAS + id) until you set one
    images: [], coverImage: '', imageAlts: {}, // photos are of the original place
    bookedDates: [],                // the original's bookings are not the copy's
    wifiName: '', wifiPassword: '', caretakerName: '', caretakerPhone: '', upiId: '', upiName: '', upiQr: '', stayInfo: {}, // per place
    mapUrl: '',                     // exact location link is per place (the address text is kept)
    airbnbUrl: '', mmtUrl: '', bookingUrl: '',
    listings: (Array.isArray(src.listings) ? src.listings : []).map(l => ({ ...l, url: '' })), // keep the platforms, empty links
    hidden: true,                   // not on the website until you unhide it
  }
}

type Props = { source: PropertyItem; all: PropertyItem[] /* live + Recovery */; onCancel: () => void; onCreate: (title: string) => void }

export default function DuplicateDialog({ source, all, onCancel, onCreate }: Props) {
  const suffix = tagline(source.title)
  const [name, setName] = useState('')
  const busy = useRef(false) // one click = one copy, even on a double click
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onCancel])

  const typed = name.replace(/\s+/g, ' ').trim()
  // add the same "– A Unit of …" ending as the original, unless the admin typed an ending themselves
  const full = typed && suffix && !TAGLINE.test(typed) ? `${typed}${suffix}` : typed
  const b = baseName(full)
  const same = b ? all.find(p => baseName(p.title) === b || baseName(p.cardTitle) === b) : undefined
  const similar = b && !same ? all.filter(p => { const o = baseName(p.title); return o && (o.includes(b) || b.includes(o)) }) : []
  const problem = !typed ? 'Enter a name for the new property.'
    : typed.length < 3 ? 'The name is too short.'
    : same ? `A property called “${same.title}” already exists. Choose a different name.`
    : ''

  const create = () => {
    if (problem || busy.current) return
    busy.current = true
    onCreate(full)
  }

  const kept = ['Description', 'Amenities', 'FAQs', 'House rules', 'Price', 'Bedrooms & bathrooms', 'Guests', 'Location / address', 'Type / section', 'Pool']
  const fresh = ['Photos & cover image', 'Booked dates', 'Property code (gets a new automatic one)', 'Exact Google Maps link', 'Airbnb / MMT / Booking links']

  return (
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(20,20,20,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="dup-title" onClick={e => e.stopPropagation()}
        style={{ background: 'white', borderRadius: 20, width: '100%', maxWidth: 520, maxHeight: '92vh', overflow: 'auto', boxShadow: '0 25px 60px rgba(0,0,0,0.3)' }}>
        <div style={{ padding: '24px 26px 6px' }}>
          <h2 id="dup-title" style={{ margin: 0, fontSize: 20, color: '#1f1f1f' }}>⧉ Duplicate property</h2>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6b5e4b' }}>Make a new property from <b>{source.title}</b>. The original is not changed.</p>
        </div>
        <form data-tabfill onSubmit={e => { e.preventDefault(); create() }} style={{ padding: '14px 26px 0' }}>
          <label htmlFor="dup-name" style={{ display: 'block', fontWeight: 600, fontSize: 14, marginBottom: 6 }}>Name of the new property *</label>
          <input id="dup-name" ref={input} value={name} onChange={e => setName(e.target.value)} maxLength={150} placeholder="e.g. Green Valley Farm"
            aria-invalid={!!(typed && problem)} aria-describedby="dup-msg"
            style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', fontSize: 15, borderRadius: 10, border: `1.5px solid ${typed && problem ? '#b91c1c' : '#d9cdb8'}` }} />
          <div id="dup-msg" style={{ minHeight: 20, marginTop: 6, fontSize: 13 }}>
            {typed && problem && <span style={{ color: '#b91c1c' }}>{problem}</span>}
            {!problem && full !== typed && <span style={{ color: '#6b5e4b' }}>Full name: <b>{full}</b></span>}
          </div>
          {!problem && similar.length > 0 && (
            <div role="status" style={{ background: '#fff7e6', border: '1px solid #f0c36d', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: '#7a4f00', marginTop: 4 }}>
              ⚠️ Similar name already used: {similar.slice(0, 3).map(p => `“${p.title}”`).join(', ')}. Make sure this is really a different property.
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14, fontSize: 13 }}>
            <div style={{ background: '#eef7f0', borderRadius: 10, padding: '10px 12px' }}>
              <b style={{ color: '#1f5f35' }}>✓ Copied</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#2f4a37', lineHeight: 1.5 }}>{kept.map(k => <li key={k}>{k}</li>)}</ul>
            </div>
            <div style={{ background: '#f7f3ec', borderRadius: 10, padding: '10px 12px' }}>
              <b style={{ color: '#6b5e4b' }}>○ Left empty, to fill in</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#6b5e4b', lineHeight: 1.5 }}>{fresh.map(k => <li key={k}>{k}</li>)}</ul>
            </div>
          </div>
          <p style={{ fontSize: 13, color: '#6b5e4b', margin: '12px 0 0' }}>The copy starts <b>hidden</b>. Edit what is different, add its photos, then turn its <b>Hidden</b> switch to <b>Live</b> and <b>Save</b>.</p>
          <div style={{ display: 'flex', gap: 10, padding: '20px 0 22px' }}>
            <button type="button" className="ab" style={{ flex: 1 }} onClick={onCancel}>Cancel</button>
            <button type="submit" className="ab ab-primary" style={{ flex: 2 }} disabled={!!problem}>Create copy &amp; edit</button>
          </div>
        </form>
      </div>
    </div>
  )
}
