'use client'
import { useEffect, useState } from 'react'
import type { PropertyItem, Faq, Listing } from '@/lib/types'
import type { ReactNode } from 'react'
import { isMapLink } from '@/lib/mapLink'
import { ALT_MAX, ALT_HINT, ALT_EXAMPLES } from '@/lib/altText'
import { propertyCode, codeTakenBy } from '@/lib/contactInfo'
import { isLink, PLATFORM_PRESETS } from '@/lib/platforms'
import { DEFAULT_PROPERTY_TYPE, kindOptions } from '@/lib/propertyTypes'
import type { StayTypes } from '@/lib/types'
import SortableRows from './SortableRows'

/* ---------- presets (taken from the existing properties) ---------- */
const AMENITY_PRESETS = [
  '❄️ Split Air Conditioning in all rooms',
  '🏊 Private Swimming Pool',
  '🔥 Bonfire and 🍖 Barbecue Setup',
  '📶 High-Speed Wi-Fi',
  '♨️ Geysers for hot water',
  '🧴 Fresh towels provided in every bedroom and washroom',
  '🍳 Fully equipped indoor kitchen',
  '🔊 Party speakers near the swimming pool',
  '🌳 Expansive garden area',
  '🎠 Kids’ play area',
  '👨‍💼 24/7 caretaker service',
  '🚗 Private parking inside the property',
  '🏞️ Gazebo seating',
  '🛋️ Extra sofa-cum-beds available',
  '🛏️ Extra mattresses & pillows available',
  '🍷 Wine Glasses available',
]
const DEFAULT_RULES = [
  'Check-in After 1 PM, Check-out before 11 AM',
  'Any vomiting or damage to property will result in additional charges.',
]
const defaultFaqs = (pool: boolean, maxGuests: string): Faq[] => [
  { question: 'What is the check-in and check-out time?', answer: 'Check-in After: 1:00 PM, Check-out before: 11:00 AM' },
  { question: 'Is parking available?', answer: 'Yes, free parking is available for guests.' },
  { question: 'Are pets allowed?', answer: 'Yes, this property is pet friendly.' },
  ...(pool ? [{ question: 'Is the swimming pool private?', answer: 'Yes, the swimming pool is private and exclusively for guests.' }] : []),
  ...(maxGuests ? [{ question: 'What is the maximum occupancy?', answer: `This property can comfortably accommodate up to ${maxGuests} guests.` }] : []),
]

const inr = (n: string) => (Number(n) ? Number(n).toLocaleString('en-IN') : '')

// property: id of the property the photos belong to → the server stores them in that property's S3 bucket
// meta: the property's name/code, so a property that is not saved yet still gets its own named folder
async function upload(files: FileList | null, property?: string, meta?: { name?: string; code?: string }): Promise<string[]> {
  if (!files?.length) return []
  const fd = new FormData()
  if (property) fd.append('property', property)
  if (property && meta?.name) fd.append('propertyName', meta.name)
  if (property && meta?.code) fd.append('propertyCode', meta.code)
  Array.from(files).forEach(f => fd.append('files', f))
  try {
    const r = await fetch('/api/upload', { method: 'POST', body: fd })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) { alert(d.error || (r.status === 401 ? 'Session expired, please log in again.' : 'Upload failed')); return [] }
    return d.urls ?? []
  } catch { alert('Upload failed — is the server running?'); return [] }
}

type Draft = {
  title: string; propertyType: string; location: string; mapQuery: string; mapUrl: string; code: string; cardTitle: string
  price: string; bedrooms: string; bathrooms: string; guestsMin: string; guestsMax: string; pool: boolean
  images: string[]; imageAlts: Record<string, string>; description: string; amenities: string[]; houseRules: string[]; faqs: Faq[]; faqsTouched: boolean
  listings: Listing[]
  publish: boolean
}
const EMPTY: Draft = {
  title: '', propertyType: DEFAULT_PROPERTY_TYPE, location: '', mapQuery: '', mapUrl: '', code: '', cardTitle: '',
  price: '', bedrooms: '2', bathrooms: '2', guestsMin: '', guestsMax: '', pool: true,
  images: [], imageAlts: {}, description: '', amenities: [], houseRules: DEFAULT_RULES, faqs: [], faqsTouched: false,
  listings: [],
  publish: true,
}

const STEPS = ['Basics', 'Photos', 'Details', 'Rules & FAQs', 'Listed on', 'Review'] as const

export default function AddPropertyWizard({ newId, onCancel, onCreate, stayTypes, renderListings, existing = [], codePrefix }: {
  newId: string
  /** all properties (live + Recovery) and the code letters, to check the property code is unique */
  existing?: PropertyItem[]
  codePrefix?: string
  /** the admin's "Also listed on" editor (same one as on the property edit screen) */
  renderListings?: (items: Listing[], onChange: (v: Listing[]) => void) => ReactNode
  stayTypes?: StayTypes
  onCancel: () => void
  onCreate: (p: PropertyItem) => void
}) {
  const [d, setD] = useState<Draft>(EMPTY)
  const autoCode = propertyCode(newId, codePrefix?.trim() || undefined)
  const codeShown = d.code.trim() || autoCode
  const codeTakenNow = codeTakenBy(codeShown, { id: newId }, existing, codePrefix)
  const [step, setStep] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState('')
  // editing a field clears that field's red error (it is checked again on Next)
  const ERR_KEY: Record<string, string> = { guestsMin: 'guests', guestsMax: 'guests' }
  const set = (p: Partial<Draft>) => {
    setD(x => ({ ...x, ...p }))
    setErrors(e => {
      const keys = Object.keys(p).map(k => ERR_KEY[k] ?? k).filter(k => e[k])
      if (!keys.length) return e
      const n = { ...e }; keys.forEach(k => { delete n[k] }); return n
    })
  }

  // Esc closes (with a check if something was typed)
  const dirty = JSON.stringify(d) !== JSON.stringify(EMPTY)
  const close = () => { if (!dirty || confirm('Discard this new property?')) onCancel() }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  // lock background scroll
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  const guestsText = d.guestsMin && d.guestsMax ? `${d.guestsMin}-${d.guestsMax} Guests` : d.guestsMax ? `Up to ${d.guestsMax} Guests` : ''
  const priceText = d.price ? `Starting From ₹${inr(d.price)}` : ''

  const validate = (s: number) => {
    const e: Record<string, string> = {}
    if (s === 0) {
      if (d.title.trim().length < 5) e.title = 'Enter a property name (at least 5 characters)'
      if (!d.location.trim()) e.location = 'Enter the location shown to guests'
      if (!Number(d.price) || Number(d.price) < 100) e.price = 'Enter the starting price per night (₹100 or more)'
      if (Number(d.price) > 10000000) e.price = 'Price looks too high'
      const b = Number(d.bedrooms), ba = Number(d.bathrooms)
      if (!Number.isInteger(b) || b < 0 || b > 50) e.bedrooms = '0–50'
      if (!Number.isInteger(ba) || ba < 0 || ba > 50) e.bathrooms = '0–50'
      const gMin = Number(d.guestsMin), gMax = Number(d.guestsMax)
      if (!d.guestsMax || !Number.isInteger(gMax) || gMax < 1) e.guests = 'Enter the maximum number of guests'
      else if (d.guestsMin && (!Number.isInteger(gMin) || gMin < 1 || gMin > gMax)) e.guests = 'Minimum must be between 1 and the maximum'
      if (d.mapUrl.trim() && !isMapLink(d.mapUrl)) e.mapUrl = 'Map link must start with https://'
      { const taken = codeTakenBy(codeShown, { id: newId }, existing, codePrefix); if (taken) e.code = `${codeShown} is already used by “${taken}”. Choose a different code.` }
    }
    if (s === 1 && d.images.length === 0) e.images = 'Add at least one photo — the first photo is the cover shown on the website'
    if (s === 2 && d.description.trim().length < 30) e.description = 'Write a short description (at least 30 characters)'
    setErrors(e)
    return Object.keys(e).length === 0
  }
  const next = () => {
    if (!validate(step)) return
    // pre-fill FAQs from the basics the first time we reach that step
    if (step === 2 && !d.faqsTouched) set({ faqs: defaultFaqs(d.pool, d.guestsMax) })
    setStep(s => Math.min(s + 1, STEPS.length - 1))
  }
  const back = () => { setErrors({}); setStep(s => Math.max(0, s - 1)) }
  const goTo = (i: number) => { if (i < step) { setErrors({}); setStep(i) } }

  const create = () => {
    for (let s = 0; s < 3; s++) if (!validate(s)) { setStep(s); return }
    setBusy(true)
    const p: PropertyItem = {
      id: newId,
      title: d.title.trim(), location: d.location.trim(), price: priceText,
      bedrooms: Number(d.bedrooms), bathrooms: Number(d.bathrooms),
      images: d.images, imageAlts: Object.fromEntries(Object.entries(d.imageAlts).map(([s, a]) => [s, a.trim()]).filter(([s, a]) => a && d.images.includes(s))), description: d.description.trim(),
      amenities: d.amenities.filter(a => a.trim()),
      faqs: d.faqs.filter(f => f.question.trim() && f.answer.trim()),
      cardTitle: d.cardTitle.trim() || d.title.trim(), cardLocation: d.location.trim(), cardPrice: `${priceText} / night`, coverImage: d.images[0],
      bookedDates: [],
      propertyType: d.propertyType.trim() || DEFAULT_PROPERTY_TYPE, guests: guestsText,
      showPool: d.pool, poolLabel: 'Swimming Pool',
      houseRules: d.houseRules.filter(r => r.trim()),
      mapQuery: d.mapQuery.trim(), mapUrl: d.mapUrl.trim(), code: d.code.trim(),
      listings: d.listings.map(l => ({ ...l, url: l.url.trim() })),
      hidden: !d.publish,
    }
    onCreate(p)
  }

  const move = (i: number, dir: number) => {
    const a = [...d.images]; const j = i + dir; if (j < 0 || j >= a.length) return
    ;[a[i], a[j]] = [a[j], a[i]]; set({ images: a })
  }
  const [drag, setDrag] = useState<number | null>(null)
  const addFiles = async (files: FileList | null) => { setBusy(true); const u = await upload(files, newId, { name: d.title, code: d.code }); setBusy(false); if (u.length) { set({ images: [...d.images, ...u] }); setErrors(e => ({ ...e, images: '' })) } }

  const Err = ({ k }: { k: string }) => errors[k] ? <div className="wz-err">{errors[k]}</div> : null

  return (
    <div className="wz-overlay" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <style>{CSS}</style>
      <div className="wz" role="dialog" aria-modal="true" aria-label="Add new property">
        {/* header */}
        <div className="wz-head">
          <div>
            <h2>Add new property</h2>
            <p>Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
          </div>
          <button className="wz-x" onClick={close} aria-label="Close">✕</button>
        </div>
        {/* stepper */}
        <ol className="wz-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''} onClick={() => goTo(i)}>
              <span className="n">{i < step ? '✓' : i + 1}</span><span className="t">{s}</span>
            </li>
          ))}
        </ol>

        <div className="wz-body">
          {step === 0 && (
            <div className="wz-grid">
              <label className="full">Property name (on the property page) *
                <input value={d.title} placeholder="e.g. Aravali Farm – A Unit of Basera Stay's" onChange={e => set({ title: e.target.value })} className={errors.title ? 'bad' : ''} maxLength={200} autoFocus />
                <Err k="title" />
              </label>
              <label className="full">Card name (on the Home page &amp; Gallery) <span className="opt">optional</span>
                <input value={d.cardTitle} placeholder={d.title.trim() || 'e.g. 3 BHK Farmhouse With Swimming Pool In Gurgaon'} onChange={e => set({ cardTitle: e.target.value })} maxLength={200} />
                <small>Leave empty to use the property name.</small>
              </label>
              <div style={{ marginBottom: 14 }}>
                <div className="wz-label" style={{ marginBottom: 6 }}>Property type *</div>
                <div className="wz-types" role="radiogroup" aria-label="Property type">
                  {kindOptions(stayTypes).map(t => (
                    <button key={t.value} type="button" role="radio" aria-checked={d.propertyType === t.value}
                      className={'wz-type' + (d.propertyType === t.value ? ' on' : '')} onClick={() => set({ propertyType: t.value })}>
                      <span aria-hidden="true">{t.icon}</span>{t.label}
                    </button>
                  ))}
                </div>
              </div>
              <label>Location shown to guests *
                <input value={d.location} placeholder="e.g. Noida · Sector 135" onChange={e => set({ location: e.target.value })} className={errors.location ? 'bad' : ''} />
                <Err k="location" />
              </label>
              <label>Starting price per night (₹) *
                <div className="wz-prefix"><span>₹</span><input inputMode="numeric" value={d.price} placeholder="10000" onChange={e => set({ price: e.target.value.replace(/\D/g, '').slice(0, 8) })} className={errors.price ? 'bad' : ''} /></div>
                {d.price && !errors.price && <small>Shown as “{priceText}/night”</small>}
                <Err k="price" />
              </label>
              <div className="wz-row">
                <label>Bedrooms
                  <div className="wz-step"><button type="button" onClick={() => set({ bedrooms: String(Math.max(0, Number(d.bedrooms) - 1)) })}>−</button><input inputMode="numeric" value={d.bedrooms} onChange={e => set({ bedrooms: e.target.value.replace(/\D/g, '').slice(0, 2) })} /><button type="button" onClick={() => set({ bedrooms: String(Math.min(50, Number(d.bedrooms) + 1)) })}>+</button></div>
                  <Err k="bedrooms" />
                </label>
                <label>Bathrooms
                  <div className="wz-step"><button type="button" onClick={() => set({ bathrooms: String(Math.max(0, Number(d.bathrooms) - 1)) })}>−</button><input inputMode="numeric" value={d.bathrooms} onChange={e => set({ bathrooms: e.target.value.replace(/\D/g, '').slice(0, 2) })} /><button type="button" onClick={() => set({ bathrooms: String(Math.min(50, Number(d.bathrooms) + 1)) })}>+</button></div>
                  <Err k="bathrooms" />
                </label>
              </div>
              <label>Guests (min – max) *
                <div className="wz-row tight">
                  <input inputMode="numeric" placeholder="Min" value={d.guestsMin} onChange={e => set({ guestsMin: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                  <input inputMode="numeric" placeholder="Max" value={d.guestsMax} onChange={e => set({ guestsMax: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={errors.guests ? 'bad' : ''} />
                </div>
                {guestsText && !errors.guests && <small>Shown as “{guestsText}” · used by the website search</small>}
                <Err k="guests" />
              </label>
              <label className="wz-check full">
                <input type="checkbox" checked={d.pool} onChange={e => set({ pool: e.target.checked })} /> Has a swimming pool (shows the “Swimming Pool” tag)
              </label>
              <label className="full">Property code <span className="opt">optional</span>
                <input value={d.code} placeholder={`${autoCode} (automatic)`} maxLength={20} className={errors.code ? 'bad' : ''}
                  onChange={e => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20) })} />
                <small>{codeTakenNow ? <span style={{ color: '#b91c1c' }}>⚠ {codeShown} is already used by “{codeTakenNow}”</span> : <>Shown on the property page as <b>{codeShown}</b>. Leave empty for the automatic code.</>}</small>
                <Err k="code" />
              </label>
              <label className="full">Address for Google Map <span className="opt">optional</span>
                <input value={d.mapQuery} placeholder="e.g. Sector 135, Noida, Uttar Pradesh" onChange={e => set({ mapQuery: e.target.value })} />
                <small>Leave empty to hide the map on the property page</small>
              </label>
              <label className="full">Google Maps link <span className="opt">optional</span>
                <input value={d.mapUrl} placeholder="https://maps.app.goo.gl/… (Google Maps → Share → Copy link)" onChange={e => set({ mapUrl: e.target.value.trim() })} className={errors.mapUrl ? 'bad' : ''} maxLength={1000} />
                <small>Guests clicking “Open in Google Maps” go to this exact spot.{isMapLink(d.mapUrl) && <> <a href={d.mapUrl} target="_blank" rel="noopener noreferrer">Test link ↗</a></>}</small>
                <Err k="mapUrl" />
              </label>
            </div>
          )}

          {step === 1 && (
            <div>
              <label className={'wz-drop' + (busy ? ' busy' : '')} role="button" tabIndex={0}
                onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.querySelector('input')?.click() } }}
                onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
                onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files) } }}>
                <input type="file" accept="image/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
                <b>{busy ? 'Uploading…' : 'Click to upload photos'}</b>
                <span>or drag & drop images here · JPG, PNG, WebP</span>
              </label>
              <Err k="images" />
              {d.images.length > 0 && <p className="wz-hint">Drag to reorder. The <b>first photo is the cover</b> on the website. Under each photo, write what it shows (helps you appear in Google search). You can also add or change these later.</p>}
              <div className="wz-photos">
                {d.images.map((src, i) => (
                  <div key={src + i} className="wz-phw">
                  <div className={'wz-ph' + (drag === i ? ' drag' : '')} draggable
                    onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); if (drag !== null && drag !== i) { const a = [...d.images]; const [x] = a.splice(drag, 1); a.splice(i, 0, x); set({ images: a }) } setDrag(null) }}>
                    <img src={src} alt="" draggable={false} />
                    {i === 0 && <span className="cover">Cover</span>}
                    <div className="ctl">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move left">‹</button>
                      <button type="button" onClick={() => set({ images: d.images.filter((_, k) => k !== i) })} aria-label="Remove">✕</button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === d.images.length - 1} aria-label="Move right">›</button>
                    </div>
                  </div>
                  <textarea rows={2} maxLength={ALT_MAX} value={d.imageAlts[src] ?? ''} title={ALT_HINT}
                    placeholder={`What's in this photo? e.g. ${ALT_EXAMPLES[i % ALT_EXAMPLES.length]}`} aria-label={`Description of photo ${i + 1} (alt text)`}
                    onChange={e => set({ imageAlts: { ...d.imageAlts, [src]: e.target.value.replace(/\s*\n\s*/g, ' ').trimStart() } })} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <label className="full">About this property *
                <textarea rows={6} value={d.description} placeholder="Describe the farmhouse: rooms, pool, garden, what it is ideal for, connectivity…" onChange={e => set({ description: e.target.value })} className={errors.description ? 'bad' : ''} />
                <small>{d.description.trim().length} characters</small>
                <Err k="description" />
              </label>
              <div className="wz-label">Amenities <span className="opt">tap to add / remove</span></div>
              <div className="wz-chips">
                {[...AMENITY_PRESETS, ...d.amenities.filter(a => !AMENITY_PRESETS.includes(a))].map(a => {
                  const on = d.amenities.includes(a)
                  return <button type="button" key={a} className={'chip' + (on ? ' on' : '')} onClick={() => setD(x => ({ ...x, amenities: x.amenities.includes(a) ? x.amenities.filter(y => y !== a) : [...x.amenities, a] }))}>{on ? '✓ ' : '+ '}{a}</button>
                })}
              </div>
              <div className="wz-row tight" style={{ marginTop: 10 }}>
                <input value={custom} placeholder="Add your own, e.g. 🎱 Pool table" onChange={e => setCustom(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && custom.trim()) { e.preventDefault(); if (!d.amenities.includes(custom.trim())) set({ amenities: [...d.amenities, custom.trim()] }); setCustom('') } }} />
                <button type="button" className="wz-btn" onClick={() => { if (custom.trim() && !d.amenities.includes(custom.trim())) set({ amenities: [...d.amenities, custom.trim()] }); setCustom('') }}>Add</button>
              </div>
              <small className="wz-hint">{d.amenities.length} selected</small>
            </div>
          )}

          {step === 3 && (
            <div>
              <div className="wz-label">House rules {d.houseRules.length > 1 && <span className="opt">drag ⠿ to reorder</span>}</div>
              <SortableRows items={d.houseRules} onChange={v => set({ houseRules: v })} name="house rule">
              {(r, i, handle) => (
                <div className="wz-row tight" style={{ marginBottom: 8, alignItems: 'center' }}>
                  {handle}
                  <input value={r} onChange={e => set({ houseRules: d.houseRules.map((x, k) => k === i ? e.target.value : x) })} />
                  <button type="button" className="wz-btn del" onClick={() => set({ houseRules: d.houseRules.filter((_, k) => k !== i) })} aria-label="Remove rule">✕</button>
                </div>
              )}
              </SortableRows>
              <button type="button" className="wz-btn" onClick={() => set({ houseRules: [...d.houseRules, ''] })}>+ Add rule</button>

              <div className="wz-label" style={{ marginTop: 22 }}>FAQs <span className="opt">pre-filled — edit as needed{d.faqs.length > 1 ? ' · drag ⠿ to reorder' : ''}</span></div>
              <SortableRows items={d.faqs} onChange={v => set({ faqsTouched: true, faqs: v })} name="FAQ">
              {(f, i, handle) => (
                <div className="wz-faq">
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{handle}</div>
                  <input value={f.question} placeholder="Question" onChange={e => set({ faqsTouched: true, faqs: d.faqs.map((x, k) => k === i ? { ...x, question: e.target.value } : x) })} />
                  <textarea rows={2} value={f.answer} placeholder="Answer" onChange={e => set({ faqsTouched: true, faqs: d.faqs.map((x, k) => k === i ? { ...x, answer: e.target.value } : x) })} />
                  <button type="button" className="wz-btn del" onClick={() => set({ faqsTouched: true, faqs: d.faqs.filter((_, k) => k !== i) })}>Remove</button>
                </div>
              )}
              </SortableRows>
              <button type="button" className="wz-btn" onClick={() => set({ faqsTouched: true, faqs: [...d.faqs, { question: '', answer: '' }] })}>+ Add FAQ</button>
            </div>
          )}

          {step === 4 && (
            <div>
              {renderListings
                ? renderListings(d.listings, v => set({ listings: v }))
                : <p className="wz-hint">You can add platform links after creating the property.</p>}
              <p className="wz-hint" style={{ marginTop: 12 }}>Optional — skip this step if the property is not listed anywhere else.</p>
            </div>
          )}

          {step === 5 && (
            <div className="wz-review">
              <p className="wz-hint">This is how the property card will look on the website:</p>
              <div className="wz-card">
                <div className="img">{d.images[0] && <img src={d.images[0]} alt="" />}<span>{priceText} / night</span></div>
                <div className="body">
                  <h3>{d.cardTitle.trim() || d.title}</h3>
                  <p>{d.location}</p>
                  <div className="tags"><span>{d.bedrooms} bedrooms</span><span>{d.bathrooms} bathrooms</span></div>
                </div>
              </div>
              <ul className="wz-sum">
                <li><b>Tags:</b> {kindOptions(stayTypes).find(o => o.value === d.propertyType)?.label ?? d.propertyType} · {d.bedrooms} Bedrooms · {d.bathrooms} Bathrooms{d.pool ? ' · Swimming Pool' : ''} · {guestsText}</li>
                <li><b>Property page name:</b> {d.title}</li>
                <li><b>Property code:</b> {codeShown}</li>
                <li><b>Photos:</b> {d.images.length}</li>
                <li><b>Amenities:</b> {d.amenities.length} · <b>House rules:</b> {d.houseRules.filter(r => r.trim()).length} · <b>FAQs:</b> {d.faqs.filter(f => f.question.trim() && f.answer.trim()).length}</li>
                <li><b>Map:</b> {d.mapQuery || d.mapUrl ? [d.mapQuery, d.mapUrl && 'Google Maps link added'].filter(Boolean).join(' · ') : 'not shown'}</li>
                <li><b>Also listed on:</b> {d.listings.filter(l => isLink(l.url) && !l.hidden).length ? d.listings.filter(l => isLink(l.url) && !l.hidden).map(l => l.name || PLATFORM_PRESETS.find(x => x.key === l.platform)?.name || l.platform).join(', ') : 'none'}</li>
                <li><b>Availability:</b> all dates open — block dates after creating</li>
              </ul>
              <div className="wz-pub">
                <label className={d.publish ? 'on' : ''}><input type="radio" checked={d.publish} onChange={() => set({ publish: true })} /><span><b>Publish now</b><small>Visible on the website right after saving</small></span></label>
                <label className={!d.publish ? 'on' : ''}><input type="radio" checked={!d.publish} onChange={() => set({ publish: false })} /><span><b>Keep hidden</b><small>Save it now, show it on the website later</small></span></label>
              </div>
            </div>
          )}
        </div>

        {/* footer */}
        <div className="wz-foot">
          <button type="button" className="wz-btn" onClick={step === 0 ? close : back}>{step === 0 ? 'Cancel' : '← Back'}</button>
          <div style={{ flex: 1 }} />
          {step < STEPS.length - 1
            ? <button type="button" className="wz-btn primary" onClick={next} disabled={busy}>Next →</button>
            : <button type="button" className="wz-btn primary" onClick={create} disabled={busy}>{d.publish ? 'Create & publish' : 'Create (hidden)'}</button>}
        </div>
      </div>
    </div>
  )
}

const CSS = `
.wz-overlay{position:fixed;inset:0;z-index:150;background:rgba(20,20,20,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.wz{background:#fff;border-radius:20px;width:100%;max-width:760px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;box-shadow:0 30px 70px rgba(0,0,0,.3);overflow:hidden;color:#2b2b2b}
.wz-head{display:flex;align-items:flex-start;gap:12px;padding:22px 24px 6px}
.wz-head h2{margin:0;font-size:21px;color:#1f3d2b}
.wz-head p{margin:4px 0 0;font-size:13px;color:#7a6d5a}
.wz-x{margin-left:auto;border:none;background:#f3efe7;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:14px;color:#5c5245}
.wz-steps{display:flex;gap:6px;list-style:none;margin:10px 24px 0;padding:0 0 14px;border-bottom:1px solid #efe8dc;overflow-x:auto;scrollbar-width:none}
.wz-steps li{display:flex;align-items:center;gap:7px;font-size:13px;color:#6b5e4b;white-space:nowrap;padding-right:8px}
.wz-steps li.done{cursor:pointer;color:#1f5f35}
.wz-steps li.on{color:#1f3d2b;font-weight:600}
.wz-steps .n{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;background:#f3efe7;flex-shrink:0}
.wz-steps li.on .n{background:#1f3d2b;color:#fff}
.wz-steps li.done .n{background:#d9f2e0;color:#1f5f35}
.wz-body{padding:20px 24px;overflow-y:auto;flex:1}
.wz-body label,.wz-label{display:block;font-size:13px;font-weight:600;color:#4a4136}
.wz-body label{margin-bottom:14px}
.wz-label{margin-bottom:8px}
.wz-body input:not([type=checkbox]):not([type=radio]):not([type=file]),.wz-body textarea{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px 12px;border:1px solid #e4dccf;border-radius:10px;font:inherit;font-weight:400;font-size:14px;background:#fffdf9;outline:none}
.wz-body input:focus,.wz-body textarea:focus{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(31,61,43,.12)}
.wz-body .bad{border-color:#dc2626!important}
.wz-body small{display:block;margin-top:5px;font-weight:400;font-size:12px;color:#7a6d5a}
.wz-err{margin-top:5px;font-size:12px;font-weight:500;color:#b91c1c}
.opt{font-weight:400;color:#6b5e4b;font-size:12px}
.wz-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
.wz-grid .full{grid-column:1/-1}
.wz-row{display:flex;gap:12px}
.wz-row>*{flex:1}
.wz-row.tight{gap:8px;align-items:center}
.wz-row.tight input{margin-top:0!important}
.wz-prefix{position:relative}
.wz-prefix span{position:absolute;left:12px;top:50%;transform:translateY(-50%);margin-top:3px;color:#7a6d5a;font-weight:400}
.wz-prefix input{padding-left:26px!important}
.wz-step{display:flex;align-items:center;margin-top:6px;border:1px solid #e4dccf;border-radius:10px;overflow:hidden;background:#fffdf9}
.wz-step button{width:40px;height:40px;border:none;background:#f7f3ec;font-size:18px;cursor:pointer;color:#1f3d2b}
.wz-step input{margin:0!important;border:none!important;border-radius:0!important;text-align:center;box-shadow:none!important}
.wz-types{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.wz-type{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:42px;padding:0 6px;white-space:nowrap;border-radius:10px;border:1.5px solid #e4dccf;background:#fff;font:inherit;font-size:13px;font-weight:500;color:#3b3328;cursor:pointer}
.wz-type:hover{background:#f7f3ec}
.wz-type.on{border-color:#1f3d2b;background:#f3f7f2;color:#1f3d2b;font-weight:600}
.wz-check{display:flex!important;align-items:center;gap:8px;font-weight:500!important}
.wz-check input{width:18px;height:18px;accent-color:#1f3d2b}
.wz-drop{display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:34px 16px;border:2px dashed #d6cbb8;border-radius:14px;background:#faf7f2;cursor:pointer;text-align:center}
.wz-drop:hover{border-color:#1f3d2b;background:#f3efe7}
.wz-drop:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.wz-drop b{font-size:15px;color:#1f3d2b}
.wz-drop span{font-size:13px;font-weight:400;color:#7a6d5a}
.wz-drop.busy{opacity:.6;pointer-events:none}
.wz-hint{font-size:13px;color:#7a6d5a;margin:10px 0}
.wz-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}
.wz-ph{position:relative;border-radius:10px;overflow:hidden;border:1px solid #ece4d6;background:#f3efe7;aspect-ratio:4/3;cursor:grab}
.wz-ph.drag{opacity:.4}
.wz-phw{display:flex;flex-direction:column;gap:6px}
.wz-phw textarea{width:100%;box-sizing:border-box;font:inherit;font-size:12px;padding:6px 8px;border:1px solid #e3d9c6;border-radius:8px;resize:vertical;background:#fff}
.wz-ph img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.wz-ph .cover{position:absolute;top:6px;left:6px;background:#1f3d2b;color:#fff;font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px}
.wz-ph .ctl{position:absolute;bottom:6px;left:6px;right:6px;display:flex;justify-content:space-between}
.wz-ph .ctl button{width:26px;height:26px;border-radius:50%;border:none;background:rgba(255,255,255,.92);cursor:pointer;font-size:13px;line-height:1}
.wz-ph .ctl button:disabled{opacity:.35}
.wz-chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{border:1px solid #e4dccf;background:#fff;border-radius:999px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer;color:#4a4136}
.chip.on{background:#eef3ec;border-color:#9db89f;color:#1f5f35;font-weight:500}
.wz-faq{border:1px solid #efe8dc;border-radius:12px;padding:12px;margin-bottom:10px;background:#fcfaf6}
.wz-faq textarea{margin-bottom:8px}
.wz-btn{height:40px;padding:0 16px;border-radius:10px;border:1px solid #e4dccf;background:#fff;font:inherit;font-size:14px;font-weight:500;cursor:pointer;color:#3b3328;flex:0 0 auto!important}
.wz-btn:hover:not(:disabled){background:#f7f3ec}
.wz-btn.del{color:#b42318;border-color:#f3d1cc;height:36px;padding:0 12px;font-size:13px}
.wz-btn.primary{background:#1f3d2b;border-color:#1f3d2b;color:#fff;font-weight:600;padding:0 22px}
.wz-btn.primary:hover:not(:disabled){background:#2a5139}
.wz-btn:disabled{opacity:.5;cursor:default}
.wz-foot{display:flex;align-items:center;gap:10px;padding:14px 24px;border-top:1px solid #efe8dc;background:#fcfaf6}
.wz-card{max-width:320px;border-radius:16px;overflow:hidden;border:1px solid #ece4d6;box-shadow:0 4px 14px rgba(0,0,0,.08);margin-bottom:16px}
.wz-card .img{position:relative;height:180px;background:#eee6d8}
.wz-card .img img{width:100%;height:100%;object-fit:cover}
.wz-card .img span{position:absolute;bottom:10px;left:10px;background:rgba(0,0,0,.8);color:#fff;font-size:12px;padding:4px 10px;border-radius:4px}
.wz-card .body{padding:14px}
.wz-card h3{margin:0;font-size:16px}
.wz-card p{margin:4px 0 8px;font-size:13px;color:#6b7280}
.wz-card .tags{display:flex;gap:6px}
.wz-card .tags span{background:#f3f4f6;font-size:12px;padding:3px 8px;border-radius:4px}
.wz-sum{margin:0 0 16px;padding-left:18px;font-size:14px;line-height:1.8;color:#4a4136}
.wz-pub{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.wz-pub label{display:flex!important;gap:10px;align-items:flex-start;border:1.5px solid #e4dccf;border-radius:12px;padding:12px;cursor:pointer;margin:0!important}
.wz-pub label.on{border-color:#1f3d2b;background:#f3f7f2}
.wz-pub input{accent-color:#1f3d2b;margin-top:3px}
.wz-pub small{margin-top:2px!important}
@media (max-width:640px){
  .wz-body input:not([type=checkbox]):not([type=radio]),.wz-body textarea{font-size:16px}
  .wz-ph .ctl button{width:32px;height:32px}
  .wz-step button{flex-shrink:0;width:44px}
  .wz-x{width:40px;height:40px}
  .wz-btn.del{height:40px}
  .wz-overlay{padding:0;align-items:stretch}
  .wz{max-height:100vh;height:100%;border-radius:0}
  .wz-head,.wz-body,.wz-foot{padding-left:16px;padding-right:16px}
  .wz-steps{margin:10px 16px 0}
  .wz-steps li:not(.on) .t{display:none}
  .wz-grid,.wz-pub{grid-template-columns:1fr}
  .wz-photos{grid-template-columns:repeat(2,1fr)}
}
`
