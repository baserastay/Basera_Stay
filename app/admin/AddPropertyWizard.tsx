'use client'
import { TAB_HINT, TAB_HINT_CSS } from './tabFill'
import { countProblem, numberOf, typedNumber } from '@/lib/amounts'
import { useEffect, useRef, useState } from 'react'
import { img as small } from '@/lib/img'
import type { PropertyItem, Faq, Listing } from '@/lib/types'
import type { ReactNode } from 'react'
import { isMapLink } from '@/lib/mapLink'
import { ALT_MAX, ALT_HINT, ALT_EXAMPLES } from '@/lib/altText'
import { codeTakenBy } from '@/lib/contactInfo'
import { nextCode, codeProblem, codeLetters } from '@/lib/propertyCodes'
import CodeInput, { padDigits } from './CodeInput'
import { isFullLink, listingName, PLATFORM_PRESETS } from '@/lib/platforms'
import { ask, tell, viewerStop } from './askDialog'
import { UploadNotes, UploadTiles, dropUploads, uploadsRunning, pickFromS3, uploadInBackground, useUploadList, useUploads, type PhotoList } from './s3Photos'
import { isViewer } from '@/lib/viewer'
import { FARM_EXTRAS } from '@/lib/strictRules'
import { DEFAULT_PROPERTY_TYPE, kindOptions, kindChoices, HOTEL_TAG } from '@/lib/propertyTypes'
import { isAirbnbStay } from '@/lib/urls'
import type { StayTypes, RoomType } from '@/lib/types'
import SortableRows, { LineBox } from './SortableRows'
import { draftChanged, dropDraftChanges, openDraft, saveDraft, type PropertyDraft } from './drafts'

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
// Hotel rooms: fixed 1 bedroom · 1 washroom, number of people per category, no pool, room-style amenities
const HOTEL_AMENITY_PRESETS = [
  '❄️ Air Conditioning',
  '📶 Free Wi-Fi',
  '📺 Smart TV',
  '♨️ Hot water (geyser)',
  '🛁 Attached washroom with toiletries',
  '🧴 Fresh towels & linen',
  '🧹 Daily housekeeping',
  '🛎️ 24/7 front desk',
  '🍽️ Room service',
  '🍳 Complimentary breakfast',
  '☕ Tea / coffee maker',
  '🧊 Mini fridge',
  '🔐 Electronic key card access',
  '🚗 Parking available',
  '🛗 Lift / elevator',
  '📹 CCTV security',
]
/** "Maximum 3 guests per room", or per category when they differ */
const people = (r: { guests: string }) => numberOf(r.guests)
const sameForAll = (rooms: RoomDraft[]) => rooms.every(r => people(r) === people(rooms[0]))
const eachRoom = (rooms: RoomDraft[]) => rooms.map((r, i) => `${r.name.trim() || `Category ${i + 1}`} ${people(r)}`).join(', ')
const guestRule = (rooms: RoomDraft[]) => !rooms.length || sameForAll(rooms) ? `Maximum ${rooms[0] ? pl(people(rooms[0]), 'guest') : '2 guests'} per room` : `Maximum guests per room: ${eachRoom(rooms)}`
const hotelRules = (rooms: RoomDraft[]) => [
  'Check-in after 12 PM, check-out before 11 AM',
  'Valid government photo ID required for all guests at check-in',
  guestRule(rooms),
  'Any damage to the room will result in additional charges.',
]
// no price in this form: every price is set in Admin → Pricing, which opens after Create
type RoomDraft = { id: string /* photos on their way find their room by it */; name: string; count: string; guests: string; features: string; images: string[]; amenities: string[] }
const DEFAULT_ROOMS: RoomDraft[] = [
  { id: 'r1', name: 'Standard', count: '1', guests: '2', features: '', images: [], amenities: [] },
  { id: 'r2', name: 'Deluxe', count: '1', guests: '2', features: '', images: [], amenities: [] },
  { id: 'r3', name: 'Super Deluxe', count: '1', guests: '2', features: '', images: [], amenities: [] },
]
const hotelFaqs = (rooms: RoomDraft[]): Faq[] => [
  { question: 'What is the check-in and check-out time?', answer: 'Check-in after 12:00 PM, check-out before 11:00 AM.' },
  { question: 'How many guests can stay in a room?', answer: !rooms.length || sameForAll(rooms) ? `Each room comfortably accommodates ${rooms[0] ? pl(people(rooms[0]), 'guest') : '2 guests'}.` : `It depends on the room. Guests per room: ${eachRoom(rooms)}.` },
  { question: 'Is an ID required at check-in?', answer: 'Yes, a valid government photo ID is required for every guest.' },
  { question: 'Is parking available?', answer: 'Yes, parking is available for guests.' },
]
// Airbnb: a flat / apartment (1–3 BHK), whole place for the guests, no pool
const AIRBNB_AMENITY_PRESETS = [
  '❄️ Air Conditioning',
  '📶 High-Speed Wi-Fi',
  '📺 Smart TV with OTT apps',
  '🍳 Fully equipped kitchen',
  '🧊 Refrigerator',
  '🧺 Washing machine',
  '♨️ Geyser for hot water',
  '🧴 Fresh towels & linen',
  '🔑 Self check-in',
  '💻 Dedicated workspace',
  '🌇 Private balcony',
  '🛗 Lift / elevator',
  '🔋 Power backup',
  '🚗 Parking available',
  '🛡️ 24/7 society security',
  '📹 CCTV in common areas',
]
const AIRBNB_RULES = [
  'Check-in after 2 PM, check-out before 11 AM',
  'Valid government photo ID required for all guests',
  'No smoking inside the apartment',
  'No parties or loud music — please respect the neighbours',
  'Any damage to the apartment will result in additional charges.',
]
const airbnbFaqs = (): Faq[] => [
  { question: 'What is the check-in and check-out time?', answer: 'Check-in after 2:00 PM, check-out before 11:00 AM.' },
  { question: 'Is the whole apartment private?', answer: 'Yes, the entire apartment is yours for the stay — nothing is shared.' },
  { question: 'Is there a kitchen?', answer: 'Yes, the kitchen is fully equipped so you can cook your own meals.' },
  { question: 'Is parking available?', answer: 'Yes, parking is available for guests.' },
]
const DEFAULT_RULES = [
  'Check-in After 1 PM, Check-out before 11 AM',
  'Any vomiting or damage to property will result in additional charges.',
]
const defaultFaqs = (pool: boolean): Faq[] => [
  { question: 'What is the check-in and check-out time?', answer: 'Check-in After: 1:00 PM, Check-out before: 11:00 AM' },
  { question: 'Is parking available?', answer: 'Yes, free parking is available for guests.' },
  { question: 'Are pets allowed?', answer: 'Yes, this property is pet friendly.' },
  ...(pool ? [{ question: 'Is the swimming pool private?', answer: 'Yes, the swimming pool is private and exclusively for guests.' }] : []),
]

const uniq = (a: string[]) => a.filter((x, i) => a.indexOf(x) === i)
const pl = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
/** one space between words, none around: how a typed line is saved */
const tidy = (v: string) => v.replace(/\s+/g, ' ').trim()
const hasLetter = (v: string) => new RegExp('\\p{L}', 'u').test(v)
/** two amenities with the same words are the same one, whatever their emoji */
const words = (v: string) => { const t = v.toLowerCase().replace(new RegExp('[^\\p{L}\\p{M}\\p{N}]+', 'gu'), ' ').trim(); return t || v.trim() }
/** '' or what is wrong with a number box. An empty box is not 0 */
const between = (v: string, min: number, max: number) => countProblem(v) || (!v.trim() || Number(v) < min || Number(v) > max ? `Enter a number from ${min} to ${max.toLocaleString('en-IN')}` : '')
/** the link inside whatever was pasted ("Aravali Farm https://maps.app.goo.gl/x") */
const linkIn = (v: string) => (v.match(/https?:\/\/[^\s"'<>]+/i)?.[0] ?? v.trim()).replace(/^http:/i, 'https:')
const isGoogle = (u: string) => { try { return /(^|\.)(google(\.[a-z]{2,3}){1,2}|goo\.gl|g\.page|g\.co)$/i.test(new URL(u).hostname) } catch { return false } }
// the most the server takes
const MAX_ROOMS = 20, MAX_LIST = 50, MAX_AMENITIES = 100, MAX_PHOTOS = 200, MAX_ROOM_PHOTOS = 100, MAX_TEXT = 10000


type Draft = {
  title: string; propertyType: string; location: string; mapQuery: string; mapUrl: string; code: string; cardTitle: string
  bedrooms: string; bathrooms: string; beds: string; pool: boolean
  images: string[]; imageAlts: Record<string, string>; description: string; amenities: string[]; houseRules: string[]; faqs: Faq[]; faqsTouched: boolean
  rooms: RoomDraft[]
  listings: Listing[]
  publish: boolean
}
const EMPTY: Draft = {
  title: '', propertyType: DEFAULT_PROPERTY_TYPE, location: '', mapQuery: '', mapUrl: '', code: '', cardTitle: '',
  bedrooms: '2', bathrooms: '2', beds: '', pool: true,
  images: [], imageAlts: {}, description: '', amenities: [], houseRules: DEFAULT_RULES, faqs: [], faqsTouched: false,
  rooms: DEFAULT_ROOMS,
  listings: [],
  publish: true,
}

export const STEPS = ['Basics', 'Photos', 'Details', 'Rules & FAQs', 'Listed on', 'Review'] as const

/** A saved draft may be from before a field existed: what it does not have is as in a new form */
const roomFrom = (r: Partial<RoomDraft>, i: number): RoomDraft => ({ id: `r${i + 1}`, name: '', count: '1', guests: '2', features: '', images: [], amenities: [], ...r })
const formFrom = (d?: Record<string, unknown>): Draft => { const x = { ...EMPTY, ...d } as Draft; return { ...x, rooms: x.rooms.map(roomFrom) } }

export default function AddPropertyWizard({ newId, draftId, draft, onDraft, onCancel, onCreate, stayTypes, renderListings, existing = [], codePrefix }: {
  newId: string
  /** what is typed is saved under this id (drafts.ts); draft: go on with this one */
  draftId: string
  draft?: PropertyDraft
  onDraft: (d: PropertyDraft) => void
  /** all properties (live + Recovery) and the code letters, to check the property code is unique */
  existing?: PropertyItem[]
  codePrefix?: string
  /** the admin's "Also listed on" editor (same one as on the property edit screen) */
  renderListings?: (items: Listing[], onChange: (v: Listing[]) => void) => ReactNode
  stayTypes?: StayTypes
  /** kept: it is in Draft Properties; empty: nothing was entered */
  onCancel: (how: 'kept' | 'empty' | 'lost') => void
  onCreate: (p: PropertyItem) => void
}) {
  const [doc] = useState(() => openDraft(draftId, draft)), was = useState(() => doc.data)[0]
  const [d, setD] = useState<Draft>(() => formFrom(was?.d))
  const isHotelType = (v: string) => v === HOTEL_TAG || /hotel/i.test(kindOptions(stayTypes).find(o => o.value === v)?.label ?? '')
  const isHotel = isHotelType(d.propertyType)
  // FM / HL / AB + next free number of that type (live + Recovery). Room categories make it a hotel, whatever its tag is stored as
  const asType = { propertyType: d.propertyType, roomTypes: isHotel ? [1] : [] }
  // the wizard keeps only the typed number; the letters follow the chosen type (FM / HL / AB)
  const autoCode = nextCode({ id: newId, ...asType }, existing)
  const codeL = codeLetters(asType)
  const codeShown = d.code ? codeL + padDigits(d.code) : autoCode
  const codeTakenNow = codeTakenBy(codeShown, { id: newId }, existing, codePrefix)
  const codeBad = codeProblem({ code: codeShown, ...asType }) ? 'Use a number with 3 or 4 digits' : /^0+$/.test(codeShown.slice(codeL.length)) ? 'The number cannot be 0' : ''
  const [step, setStep] = useState(() => Math.min(Math.max(was?.step ?? 0, 0), STEPS.length - 1))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const jobs = useUploads().filter(j => j.list.startsWith(`new${newId}:`))
  const uploading = jobs.some(j => ['waiting', 'sending', 'taking'].includes(j.state))
  const unanswered = jobs.filter(j => j.state === 'failed' || j.state === 'exists') // not in the property until the admin says what to do
  useEffect(() => () => dropUploads(`new${newId}:`), [newId]) // closed: nothing left to add them to
  const [custom, setCustom] = useState(was?.custom ?? '')
  // editing a field clears that field's red error (it is checked again on Next)
  const set = (p: Partial<Draft>) => {
    setD(x => ({ ...x, ...p }))
    setErrors(e => {
      const keys = Object.keys(p).filter(k => e[k])
      if (!keys.length) return e
      const n = { ...e }; keys.forEach(k => { delete n[k] }); return n
    })
  }

  // Everything typed is saved by itself as a draft, with the step that is open (drafts.ts). A Viewer saves nothing
  const [cat, setCat] = useState(was?.cat ?? 0)
  // steps the admin has opened (a ⚠ shows only on those, so untouched steps are not red from the start)
  const [seen, setSeen] = useState<Set<number>>(() => new Set(was?.seen ?? [0]))
  const [, draw] = useState(0)
  const typed = JSON.stringify(d.faqsTouched ? d : { ...d, faqs: [] }) !== JSON.stringify(EMPTY) || !!custom.trim() // looking at the steps is not typing
  useEffect(() => { if (typed || doc.text || doc.rev) draftChanged(doc, { d, step, cat, seen: Array.from(seen), custom }, draft?.local) }, [doc, draft, typed, d, step, cat, seen, custom])
  const told = useRef(onDraft); told.current = onDraft
  useEffect(() => {
    doc.saved = x => told.current(x); doc.redraw = () => draw(x => x + 1)
    const now = () => void saveDraft(doc), hide = () => { if (document.visibilityState === 'hidden') now() }
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', now)
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', now); doc.redraw = undefined; now() }
  }, [doc])
  const dirty = typed || jobs.length > 0
  const photosLost = jobs.length > 0
  useEffect(() => { // the browser asks before a refresh only when something would be lost: photos that are not added yet, or a browser that cannot keep the draft
    if (isViewer()) return
    const stay = (e: BeforeUnloadEvent) => { if (photosLost || (doc.dirty && !doc.kept)) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay)
  }, [doc, photosLost])
  // Closing keeps the draft. It asks only when something would be lost
  const close = async () => {
    if (busy) return // being created
    if (isViewer()) { if (!dirty || await ask({ title: 'Discard this new property?', text: 'What you entered will be lost.', yes: 'Discard', no: 'Keep editing', danger: true })) onCancel('empty'); return }
    if (photosLost && !await ask({ title: 'Close without these photos?', text: `${pl(jobs.length, 'photo')} ${jobs.length === 1 ? 'is' : 'are'} not added yet and will not be in the draft. Everything else is kept.`, yes: 'Close', no: 'Keep editing', danger: true })) return
    if (doc.clash || (doc.dirty && !doc.kept)) {
      if (!await ask({ title: 'Close without your last changes?', text: doc.clash ? 'This draft was changed in another window. That version stays, your last changes here are lost.' : 'The draft could not be saved.', yes: 'Close', no: 'Keep editing', danger: true })) return
      dropDraftChanges(doc); onCancel('lost'); return
    }
    void saveDraft(doc)
    onCancel(typed || draft ? 'kept' : 'empty')
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  // lock background scroll
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  const isAirbnbType = (v: string) => !isHotelType(v) && (isAirbnbStay({ propertyType: v }) || /airbnb/i.test(kindOptions(stayTypes).find(o => o.value === v)?.label ?? ''))
  const isAirbnb = isAirbnbType(d.propertyType)
  type Kind = 'farm' | 'hotel' | 'airbnb'
  const kindOfType = (v: string): Kind => isHotelType(v) ? 'hotel' : isAirbnbType(v) ? 'airbnb' : 'farm'
  const PRESETS: Record<Kind, string[]> = { farm: AMENITY_PRESETS, hotel: HOTEL_AMENITY_PRESETS, airbnb: AIRBNB_AMENITY_PRESETS }
  const RULES: Record<Kind, string[]> = { farm: DEFAULT_RULES, hotel: hotelRules(d.rooms), airbnb: AIRBNB_RULES }
  const faqsFor = (k: Kind) => k === 'hotel' ? hotelFaqs(d.rooms) : k === 'airbnb' ? airbnbFaqs() : defaultFaqs(d.pool)
  const amenityPresets = PRESETS[kindOfType(d.propertyType)]
  // switching to/from Hotel resets the room details to that type's defaults
  const pickType = (v: string) => {
    const was = kindOfType(d.propertyType), now = kindOfType(v)
    if (was === now) return set({ propertyType: v })
    const rulesUntouched = JSON.stringify(d.houseRules) === JSON.stringify(RULES[was])
    // amenities: keep the admin's own + the ones that also exist for the new type; drop the old type's presets
    const pool = uniq([...d.amenities, ...d.rooms.flatMap(r => r.amenities)])
    const ams = pool.filter(a => PRESETS[now].includes(a) || !PRESETS[was].includes(a))
    // photos already uploaded are never lost: → hotel puts them on the first room; hotel → other gathers every room's photos
    const roomImgs = uniq(d.rooms.flatMap(r => r.images))
    const base = { propertyType: v, amenities: now === 'hotel' ? d.amenities.filter(a => ams.includes(a)) : ams, ...(rulesUntouched ? { houseRules: RULES[now] } : {}) }
    if (now === 'hotel') return set({ ...base, bedrooms: '1', bathrooms: '1', pool: false,
      // the admin's own amenities go to every category, the photos to the first one
      rooms: d.rooms.map((r, i) => ({ ...r, amenities: uniq([...r.amenities, ...d.amenities.filter(a => ams.includes(a))]), ...(i === 0 && !r.images.length && d.images.length ? { images: d.images } : {}) })) })
    const images = was === 'hotel' ? [...d.images, ...roomImgs.filter(x => !d.images.includes(x))] : d.images
    if (now === 'airbnb') return set({ ...base, images, bedrooms: '1', bathrooms: '1', pool: false })
    set({ ...base, images, bedrooms: '2', bathrooms: '2', pool: true })
  }
  const guestsText = isHotel && d.rooms.some(r => people(r)) ? pl(Math.max(...d.rooms.map(people)), 'Guest') : '' // farm / Airbnb: no limit until the admin writes one in “Guests” when editing
  const totalRooms = d.rooms.reduce((n, r) => n + numberOf(r.count), 0)
  // the house rule and the FAQ about guests per room follow the categories, unless the admin wrote their own
  const withRooms = (x: Draft, rooms: RoomDraft[]) => { const was = hotelFaqs(x.rooms)[1].answer; return { rooms, houseRules: x.houseRules.map(h => (h === guestRule(x.rooms) ? guestRule(rooms) : h)), faqs: x.faqs.map(f => (f.answer === was ? { ...f, answer: hotelFaqs(rooms)[1].answer } : f)) } }
  const setRooms = (rooms: RoomDraft[]) => set(withRooms(d, rooms))
  const setRoom = (i: number, p: Partial<RoomDraft>) => setRooms(d.rooms.map((r, k) => (k === i ? { ...r, ...p } : r)))
  // hotel: photos and amenities are added per room category (cat = the category tab being edited)
  const catIdx = Math.min(cat, Math.max(0, d.rooms.length - 1))
  const room = isHotel ? d.rooms[catIdx] : undefined
  const roomList = (id: string) => `new${newId}:${id};`
  const removeRoom = async (i: number) => {
    const r = d.rooms[i], n = r.images.length, up = uploadsRunning(roomList(r.id))
    if ((n || up) && !await ask({ title: `Remove ${r.name.trim() || `category ${i + 1}`}?`, text: `Its ${n ? pl(n, 'photo') : 'photos'} and amenities are removed too.`, yes: 'Remove', no: 'Keep', danger: true })) return
    dropUploads(roomList(r.id))
    setD(x => ({ ...x, ...withRooms(x, x.rooms.filter(y => y.id !== r.id)) }))
    setErrors(({ rooms: _r, images: _i, ...e }) => e)
    if (i < cat) setCat(cat - 1)
  }
  const lastRoom = useRef(Math.max(DEFAULT_ROOMS.length, ...d.rooms.map(r => Number(r.id.slice(1)) || 0))) // an id is never used twice: late photos of a removed category must not land in a new one
  const addRoom = () => setRooms([...d.rooms, { id: `r${++lastRoom.current}`, name: '', count: '1', guests: '2', features: '', images: [], amenities: [] }])
  const imgs = room ? room.images : d.images
  const ams = room ? room.amenities : d.amenities
  const setImgs = (a: string[]) => (room ? setRoom(catIdx, { images: a }) : set({ images: a }))
  const setAms = (a: string[]) => (room ? setRoom(catIdx, { amenities: a }) : set({ amenities: a }))
    const allImages = isHotel ? uniq(d.rooms.flatMap(r => r.images)) : d.images
  const allAmenities = isHotel ? uniq(d.rooms.flatMap(r => r.amenities)) : d.amenities
  const CatTabs = () => !isHotel ? null : (
    <div className="wz-cats" role="tablist" aria-label="Room category">
      {d.rooms.map((r, i) => (
        <button key={i} type="button" role="tab" aria-selected={i === catIdx} className={'wz-cat' + (i === catIdx ? ' on' : '')} onClick={() => { addCustom(); setCat(i) }}>
          {r.name.trim() || `Category ${i + 1}`}<small>{step === 1 ? `${r.images.length} photo${r.images.length === 1 ? '' : 's'}` : `${r.amenities.length} selected`}</small>
        </button>
      ))}
    </div>
  )

  // what is typed in "Add your own" counts as added when the admin goes on without pressing Add
  const [note, setNote] = useState('')
  const addCustom = () => {
    const t = tidy(custom); if (!t) return
    const same = [...ams, ...amenityPresets].find(a => words(a) === words(t)), on = !!same && ams.includes(same)
    if (!on && ams.length < MAX_AMENITIES) setAms([...ams, same ?? t])
    setCustom(''); setNote(on ? `“${same}” is already selected.` : ams.length >= MAX_AMENITIES ? `At most ${MAX_AMENITIES} amenities.` : '')
  }
  const sameName = (a: RoomDraft, b: RoomDraft) => tidy(a.name).toLowerCase() === tidy(b.name).toLowerCase()
  const twin = existing.find(p => tidy(d.title).length >= 5 && tidy(p.title ?? '').toLowerCase() === tidy(d.title).toLowerCase())
  useEffect(() => { setErrors(e => (e.images ? { ...e, images: '' } : e)) }, [unanswered.length]) // answered: checked again on Next
  // after Next / Create: show the first problem, it may be far up on a phone
  const body = useRef<HTMLDivElement>(null), [jump, setJump] = useState(0)
  useEffect(() => {
    const err = jump ? body.current?.querySelector<HTMLElement>('.wz-err') : null; if (!err) return
    const box = body.current!.querySelector<HTMLElement>('input.bad,textarea.bad') ?? err.closest('label')?.querySelector<HTMLElement>('input,textarea')
    box?.focus({ preventScroll: true }); (box ?? err).scrollIntoView({ block: 'center' })
  }, [jump])

  // problems of one step (no side effects) — used by Next, Create, and the step bar's ⚠ marks
  const check = (s: number) => {
    const e: Record<string, string> = {}
    if (s === 0) {
      if (tidy(d.title).length < 5) e.title = 'Enter a property name (at least 5 characters)'
      else if (!hasLetter(d.title)) e.title = 'The property name needs letters, not only numbers or signs'
      if (d.cardTitle.trim() && !hasLetter(d.cardTitle)) e.cardTitle = 'The card name needs letters, or leave it empty'
      if (!d.location.trim()) e.location = 'Enter the location shown to guests'
      else if (/https?:\/\//i.test(d.location)) e.location = 'Write the area here, e.g. Noida · Sector 135. A map link goes in “Google Maps link” below'
      else if (!hasLetter(d.location)) e.location = 'Enter the name of the area, not only numbers'
      if (/https?:\/\//i.test(d.mapQuery)) e.mapQuery = 'This is a link. Put it in “Google Maps link” below and write the address here'
      if (isHotel) {
        if (!d.rooms.length) e.rooms = 'Add at least one room category'
        else if (d.rooms.some(r => !r.name.trim())) e.rooms = 'Every room category needs a name'
        else if (d.rooms.some((r, i) => d.rooms.findIndex(x => sameName(x, r)) !== i)) e.rooms = 'Two room categories have the same name — give each a different name'
        else if (d.rooms.some(r => countProblem(r.count) || countProblem(r.guests))) e.rooms = 'Rooms and people: whole numbers only, without a dot or minus'
        else if (d.rooms.some(r => !(Number(r.count) >= 1))) e.rooms = 'Each category needs at least 1 room'
        else if (d.rooms.some(r => Number(r.count) > 999)) e.rooms = 'At most 999 rooms in one category'
        else if (d.rooms.some(r => !(people(r) >= 1 && people(r) <= 50))) e.rooms = 'Enter the number of people (1 to 50) for every category'
      } else {
        const sizes: [string, string][] = [['bedrooms', isAirbnb && d.bedrooms === '0' ? 'Enter at least 1. A studio counts as 1' : between(d.bedrooms, 0, 50)], ['bathrooms', between(d.bathrooms, 0, 50)], ['beds', d.beds ? between(d.beds, 0, 200) : '']]
        for (const [k, m] of sizes) if (m) e[k] = m
      }
      if (!d.mapUrl.trim()) e.mapUrl = 'Paste the Google Maps link. Google Maps → Share → Copy link'
      else if (!(isMapLink(d.mapUrl) && isFullLink(d.mapUrl))) e.mapUrl = 'This is not a complete link. Google Maps → Share → Copy link'
      if (codeBad) e.code = codeBad
      else { const taken = codeTakenBy(codeShown, { id: newId }, existing, codePrefix); if (taken) e.code = `${codeShown} is already used by “${taken}”. Choose a different code.` }
    }
    if (s === 1) {
      if (isHotel) { const miss = d.rooms.find(r => !r.images.length); if (miss) e.images = `Add at least one photo for “${miss.name.trim() || 'each category'}”` }
      else if (d.images.length === 0) e.images = 'Add at least one photo — the first photo is the cover shown on the website'
      const full = isHotel && d.rooms.find(r => r.images.length > MAX_ROOM_PHOTOS)
      if (full) e.images = `“${full.name.trim()}” has ${full.images.length} photos. At most ${MAX_ROOM_PHOTOS} for one category`
      else if (allImages.length > MAX_PHOTOS) e.images = `${allImages.length} photos are too many. At most ${MAX_PHOTOS} for one property`
    }
    if (uploading) delete e.images // on their way; Create waits for them
    else if (s === 1 && unanswered.length) e.images = `${pl(unanswered.length, 'photo')} not added yet${isHotel ? ` (${uniq(unanswered.map(j => d.rooms.find(r => roomList(r.id) === j.list)?.name.trim() ?? '')).filter(Boolean).join(', ')})`.replace(' ()', '') : ''}. Choose “Try again”, “Use it” or remove ${unanswered.length === 1 ? 'it' : 'them'}`
    if (s === 2) {
      if (tidy(d.description).length < 30) e.description = 'Write a short description (at least 30 characters)'
      else if (!hasLetter(d.description)) e.description = 'Describe the property in words'
      const many = isHotel ? d.rooms.find(r => r.amenities.length > MAX_AMENITIES)?.amenities : allAmenities.length > MAX_AMENITIES ? allAmenities : undefined
      if (many) e.amenities = `${many.length} amenities are too many. At most ${MAX_AMENITIES}`
    }
    if (s === 3) {
      const half = d.faqs.findIndex(f => !!f.question.trim() !== !!f.answer.trim())
      if (half >= 0) e.faqs = `FAQ ${half + 1} has no ${d.faqs[half].question.trim() ? 'answer' : 'question'}. Write it, or remove this FAQ`
    }
    if (s === 4) {
      const l = d.listings, bad = l.find(x => x.url.trim() && !isFullLink(x.url)), key = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase()
      const twice = l.find((x, i) => x.url.trim() && l.findIndex(y => key(y.url) === key(x.url)) !== i)
      if (bad) e.listings = `The ${listingName(bad)} link is not complete. Example: https://www.airbnb.co.in/rooms/123`
      else if (twice) e.listings = `The same link is there twice (${listingName(twice)}). Remove one of them`
    }
    return e
  }
  // FAQs that will be saved: the admin's own, or (never opened / not edited) the defaults for this type
  const faqsFinal = d.faqsTouched ? d.faqs : faqsFor(kindOfType(d.propertyType))
  const validate = (s: number) => { const e = check(s), ok = !Object.keys(e).length; setErrors(e); if (!ok) setJump(n => n + 1); return ok }
  const REQUIRED = [0, 1, 2, 3, 4] // 3 and 4 may stay empty, but what is there must be right
  const stepOk = (i: number) => !REQUIRED.includes(i) || Object.keys(check(i)).length === 0
  const todo = REQUIRED.filter(i => !stepOk(i))
  // open any step: free to look around; what is missing is marked ⚠ and Create still checks everything
  const open = (i: number) => {
    const to = Math.max(0, Math.min(i, STEPS.length - 1))
    addCustom(); setNote('')
    // FAQs follow the basics until the admin edits them (type / pool / guests may have changed since)
    if (to === 3 && !d.faqsTouched) set({ faqs: faqsFor(kindOfType(d.propertyType)) })
    setErrors({}); setSeen(v => new Set(v).add(step).add(to)); setStep(to)
  }
  const next = () => { if (validate(step)) open(step + 1) }
  const back = () => open(step - 1)
  const goTo = (i: number) => { if (i !== step) open(i) }

  const made = useRef(onCreate); made.current = onCreate
  const create = () => {
    const bad = REQUIRED.find(s => !stepOk(s))
    if (bad !== undefined) { setSeen(v => new Set(v).add(step).add(bad)); setStep(bad); setErrors(check(bad)); setJump(n => n + 1); return }
    if (uploading || busy) return
    if (viewerStop()) return
    setBusy(true)
    const p: PropertyItem = {
      id: newId,
      title: tidy(d.title), location: tidy(d.location), price: '',
      bedrooms: Number(d.bedrooms), bathrooms: Number(d.bathrooms), beds: isHotel ? 0 : Number(d.beds) || 0,
      images: allImages, imageAlts: Object.fromEntries(Object.entries(d.imageAlts).map(([s, a]) => [s, a.trim()]).filter(([s, a]) => a && allImages.includes(s))), description: d.description.trim(),
      amenities: allAmenities.filter(a => a.trim()).slice(0, MAX_AMENITIES), // hotel: every category keeps its own full list
      faqs: faqsFinal.filter(f => f.question.trim() && f.answer.trim()),
      cardTitle: tidy(d.cardTitle) || tidy(d.title), cardLocation: tidy(d.location), cardPrice: '', coverImage: allImages[0],
      bookedDates: [],
      propertyType: d.propertyType.trim() || DEFAULT_PROPERTY_TYPE, guests: guestsText,
      showPool: !isHotel && !isAirbnb && d.pool, poolLabel: 'Swimming Pool',
      houseRules: uniq(d.houseRules.map(tidy).filter(Boolean)),
      paidExtras: codeL === 'FM' ? FARM_EXTRAS.map(x => ({ ...x })) : [],
      roomTypes: isHotel ? d.rooms.map((r): RoomType => ({ name: tidy(r.name), price: 0, count: Number(r.count), guests: people(r), features: tidy(r.features), images: r.images, amenities: r.amenities.filter(a => a.trim()) })) : [],
      mapQuery: tidy(d.mapQuery), mapUrl: d.mapUrl.trim(), code: codeShown,
      listings: d.listings.map(l => ({ ...l, name: l.name.trim(), url: l.url.trim() })),
      hidden: !d.publish,
    }
    // the form stays a moment: the second click of a double click must not land on the calendar behind it and block a date
    setTimeout(() => made.current(p), 400)
  }

  const move = (i: number, dir: number) => {
    const a = [...imgs]; const j = i + dir; if (j < 0 || j >= a.length) return
    ;[a[i], a[j]] = [a[j], a[i]]; setImgs(a)
  }
  const [drag, setDrag] = useState<number | null>(null)
  // photos are uploaded in the background: every step stays usable and more can be added. They go into the form as it is by then.
  const roomId = room?.id ?? 'all'
  const plus = (a: string[], u: string[]) => uniq([...a, ...u])
  const list: PhotoList = {
    id: roomList(roomId), title: d.title || 'New property', property: newId, meta: { name: d.title, code: codeShown }, have: imgs,
    add: u => {
      // their own category, wherever it is by now; the type was changed meanwhile: the first one
      setD(x => { const at = Math.max(0, x.rooms.findIndex(r => r.id === roomId)); return isHotelType(x.propertyType) && x.rooms.length ? { ...x, rooms: x.rooms.map((r, k) => (k === at ? { ...r, images: plus(r.images, u) } : r)) } : { ...x, images: plus(x.images, u) } })
      setErrors(e => ({ ...e, images: '' }))
    },
  }
  useUploadList(list)
  const addFiles = (files: FileList | null) => uploadInBackground(files, list)

  // a wrong number is told while it is typed, everything else on Next
  const wrong: Record<string, string> = { bedrooms: countProblem(d.bedrooms), bathrooms: countProblem(d.bathrooms), beds: countProblem(d.beds),
    rooms: isHotel ? d.rooms.map(r => countProblem(r.count) || countProblem(r.guests)).find(Boolean) ?? '' : '' }
  const Err = ({ k }: { k: string }) => { const m = errors[k] || wrong[k]; return m ? <div className="wz-err" role="alert">{m}</div> : null }

  return (
    <div className="wz-overlay" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <style>{CSS}</style>
      <div className="wz" data-tabfill role="dialog" aria-modal="true" aria-label="Add new property">
        {/* header */}
        <div className="wz-head">
          <div>
            <h2>Add new property</h2>
            <p>Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
            {!isViewer() && (doc.clash
              ? <p className="wz-draft bad" role="alert">This draft was changed in another window or by another admin. Your changes here are not saved. <button type="button" onClick={() => void saveDraft(doc, true)}>Save mine instead</button></p>
              : doc.error && doc.dirty ? <p className="wz-draft bad" role="alert">{doc.kept ? 'Draft kept in this browser, not on the server yet' : 'The draft could not be saved'}: {doc.error} Trying again…</p>
              : (doc.rev > 0 || doc.dirty || doc.busy) && <p className="wz-draft" role="status">{doc.dirty || doc.busy ? 'Saving draft…' : 'Draft saved ✓'}</p>)}
          </div>
          <button className="wz-x" onClick={close} aria-label="Close">✕</button>
        </div>
        {/* stepper */}
        <ol className="wz-steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              {(() => {
                const warn = i !== step && seen.has(i) && !stepOk(i)
                const done = i !== step && seen.has(i) && stepOk(i)
                return (
                  <button type="button" className={i === step ? 'on' : warn ? 'warn' : done ? 'done' : ''} onClick={() => goTo(i)}
                    aria-current={i === step ? 'step' : undefined} title={warn ? `${s}: something is missing` : `Go to ${s}`}>
                    <span className="n">{warn ? '!' : done ? '✓' : i + 1}</span><span className="t">{s}</span>
                  </button>
                )
              })()}
            </li>
          ))}
        </ol>

        <div className="wz-body" ref={body}>
          {step === 0 && (
            <div>
              <style>{TAB_HINT_CSS}</style><p className="tab-hint">{TAB_HINT}</p>
              <div className="wz-box wz-grid">
              <div className="wz-sec full">Name</div>
              <label className="full">Property name (on the property page) *
                <input value={d.title} placeholder={isHotel ? "e.g. Raj Residency – A Unit of Basera Stay's" : isAirbnb ? "e.g. Skyline Studio – A Unit of Basera Stay's" : "e.g. Aravali Farm – A Unit of Basera Stay's"} onChange={e => set({ title: e.target.value })} className={errors.title ? 'bad' : ''} maxLength={200} autoFocus />
                {twin && !errors.title && <small className="wz-warn">Another property already has this name ({twin.code || 'no code'}). You can keep it, but guests may mix them up.</small>}
                <Err k="title" />
              </label>
              <label className="full">Card name (on the Home page &amp; Gallery) <span className="opt">optional</span>
                <input value={d.cardTitle} placeholder={d.title.trim() || (isHotel ? 'e.g. Hotel Rooms In Noida Sector 62' : isAirbnb ? 'e.g. 2 BHK Airbnb Apartment In Gurgaon' : 'e.g. 3 BHK Farmhouse With Swimming Pool In Gurgaon')} onChange={e => set({ cardTitle: e.target.value })} className={errors.cardTitle ? 'bad' : ''} maxLength={200} />
                <small>Leave empty to use the property name.</small>
                <Err k="cardTitle" />
              </label>
              </div>
              <div className="wz-box wz-grid">
              <div className="wz-sec full">Type &amp; location</div>
              <div className="full" style={{ marginBottom: 18 }}>
                <div className="wz-label" style={{ marginBottom: 6 }}>Property type *</div>
                <div className="wz-types" role="radiogroup" aria-label="Property type">
                  {kindChoices(stayTypes, d.propertyType).map(t => (
                    <button key={t.value} type="button" role="radio" aria-checked={d.propertyType === t.value}
                      className={'wz-type' + (d.propertyType === t.value ? ' on' : '')} onClick={() => pickType(t.value)}>
                      <span aria-hidden="true">{t.icon}</span>{t.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="full">Location shown to guests *
                <input value={d.location} placeholder="e.g. Noida · Sector 135" onChange={e => set({ location: e.target.value })} className={errors.location ? 'bad' : ''} maxLength={200} />
                <Err k="location" />
              </label>
              </div>
              <div className="wz-box wz-grid">
              {!isHotel && <div className="wz-sec">Size</div>}
              <p className="wz-hint full" style={{ margin: '0 0 12px' }}>The price is set in the Pricing section. It opens when the property is created.</p>
              {isHotel ? (
                <div className="full" style={{ marginBottom: 14 }}>
                  <div className="wz-sec">Rooms</div>
                  <div className="wz-label" style={{ marginBottom: 6 }}>Room categories * <span className="opt">each with its own number of rooms and number of people</span></div>
                  <div className="wz-rooms">
                    {d.rooms.map((r, i) => (
                      <div key={r.id} className="wz-room">
                        <div className="wz-room-grid">
                          <div><span className="wz-mini">Category name</span>
                            <input value={r.name} placeholder="e.g. Deluxe" maxLength={60} aria-label={`Room category ${i + 1} name`} className={errors.rooms && (!r.name.trim() || d.rooms.some((x, k) => k < i && sameName(x, r))) ? 'bad' : ''} onChange={e => setRoom(i, { name: e.target.value })} /></div>
                          <div><span className="wz-mini">Rooms</span>
                            <div className="wz-step"><button type="button" aria-label="One room less" onClick={() => setRoom(i, { count: String(Math.max(1, numberOf(r.count) - 1)) })}>−</button><input inputMode="numeric" className={errors.rooms && between(r.count, 1, 999) ? 'bad' : ''} aria-label={`${r.name || 'Category'} number of rooms`} value={r.count} onChange={e => setRoom(i, { count: typedNumber(e.target.value, 5) })} /><button type="button" aria-label="One room more" onClick={() => setRoom(i, { count: String(Math.min(999, numberOf(r.count) + 1)) })}>+</button></div></div>
                          <div><span className="wz-mini">Number of people</span>
                            <div className="wz-step"><button type="button" aria-label="One person less" onClick={() => setRoom(i, { guests: String(Math.max(1, people(r) - 1)) })}>−</button><input inputMode="numeric" className={errors.rooms && between(r.guests, 1, 50) ? 'bad' : ''} aria-label={`${r.name || 'Category'} number of people`} value={r.guests} onChange={e => setRoom(i, { guests: typedNumber(e.target.value, 4) })} /><button type="button" aria-label="One person more" onClick={() => setRoom(i, { guests: String(Math.min(50, people(r) + 1)) })}>+</button></div></div>
                          <button type="button" className="wz-btn del wz-room-x" aria-label={`Remove ${r.name || 'category'}`} title="Remove this category" onClick={() => void removeRoom(i)}>✕</button>
                        </div>
                        <input className="wz-room-feat" value={r.features} placeholder="Features (optional): King bed · City view · Bathtub" maxLength={300} aria-label={`${r.name || 'Category'} features`} onChange={e => setRoom(i, { features: e.target.value })} />
                      </div>
                    ))}
                  </div>
                  <button type="button" className="wz-btn" disabled={d.rooms.length >= MAX_ROOMS} title={d.rooms.length >= MAX_ROOMS ? `At most ${MAX_ROOMS} categories` : undefined} onClick={addRoom}>+ Add category</button>
                  <div className="wz-room-sum">
                    <span className="wz-room-sum-t">Every room has</span>
                    <span className="wz-room-chip"><span aria-hidden="true">🛏️</span>1 Bedroom</span>
                    <span className="wz-room-chip"><span aria-hidden="true">🚿</span>1 Washroom</span>
                    <span className="wz-room-total"><b>{totalRooms} room{totalRooms === 1 ? '' : 's'}</b> in total</span>
                  </div>
                  <Err k="rooms" />
                </div>
              ) : <>
              <div className="wz-row">
                <label htmlFor="wz-bedrooms">{isAirbnb ? 'Bedrooms (BHK)' : 'Bedrooms'}
                  <div className="wz-step"><button type="button" aria-label="One bedroom less" onClick={() => set({ bedrooms: String(Math.max(0, numberOf(d.bedrooms) - 1)) })}>−</button><input id="wz-bedrooms" inputMode="numeric" value={d.bedrooms} className={errors.bedrooms ? 'bad' : ''} onChange={e => set({ bedrooms: typedNumber(e.target.value, 4) })} /><button type="button" aria-label="One bedroom more" onClick={() => set({ bedrooms: String(Math.min(50, numberOf(d.bedrooms) + 1)) })}>+</button></div>
                  <Err k="bedrooms" />
                </label>
                <label htmlFor="wz-bathrooms">Bathrooms
                  <div className="wz-step"><button type="button" aria-label="One bathroom less" onClick={() => set({ bathrooms: String(Math.max(0, numberOf(d.bathrooms) - 1)) })}>−</button><input id="wz-bathrooms" inputMode="numeric" value={d.bathrooms} className={errors.bathrooms ? 'bad' : ''} onChange={e => set({ bathrooms: typedNumber(e.target.value, 4) })} /><button type="button" aria-label="One bathroom more" onClick={() => set({ bathrooms: String(Math.min(50, numberOf(d.bathrooms) + 1)) })}>+</button></div>
                  <Err k="bathrooms" />
                </label>
              </div>
              <label htmlFor="wz-beds">Beds <span className="wz-opt">optional</span>
                <div className="wz-step" style={{ maxWidth: 220 }}><button type="button" aria-label="One bed less" onClick={() => set({ beds: String(Math.max(0, numberOf(d.beds) - 1)) })}>−</button><input id="wz-beds" inputMode="numeric" value={d.beds} placeholder="0" className={errors.beds ? 'bad' : ''} onChange={e => set({ beds: typedNumber(e.target.value, 5) })} /><button type="button" aria-label="One bed more" onClick={() => set({ beds: String(Math.min(200, numberOf(d.beds) + 1)) })}>+</button></div>
                <small>{Number(d.beds) > 0 && !between(d.beds, 1, 200) ? `Shown as “${pl(Number(d.beds), 'Bed')}” on the card and property page` : 'Total beds (double + single). Leave 0 to hide it.'}</small>
                <Err k="beds" />
              </label>
              {!isAirbnb && <label className="wz-check full">
                <input type="checkbox" checked={d.pool} onChange={e => set({ pool: e.target.checked })} /> Has a swimming pool (shows the “Swimming Pool” tag)
              </label>}
              {isAirbnb && <p className="wz-hint full" style={{ margin: '0 0 14px' }}>🏢 Airbnb = a whole private apartment for the guests. Shown as “{d.bedrooms || 1} BHK” on the card.</p>}
              </>}
              </div>
              <div className="wz-box wz-grid">
              <div className="wz-sec full">Code &amp; map</div>
              <div className="full" style={{ marginBottom: 14 }}>
                <CodeInput variant="wizard" label="Property code" letters={codeL} digits={d.code || autoCode.slice(codeL.length)} suggested={autoCode}
                  takenBy={d.code ? codeTakenNow || undefined : undefined}
                  onDigits={v => set({ code: v })} />
                <Err k="code" />
              </div>
              <label className="full">Address for Google Map <span className="opt">optional</span>
                <input value={d.mapQuery} placeholder="e.g. Sector 135, Noida, Uttar Pradesh" onChange={e => set({ mapQuery: e.target.value })} className={errors.mapQuery ? 'bad' : ''} maxLength={300} />
                <small>Leave empty to hide the map on the property page</small>
                <Err k="mapQuery" />
              </label>
              <label className="full">Google Maps link *
                <input value={d.mapUrl} placeholder="https://maps.app.goo.gl/… (Google Maps → Share → Copy link)" onChange={e => set({ mapUrl: linkIn(e.target.value) })} onBlur={() => { if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(d.mapUrl)) set({ mapUrl: 'https://' + d.mapUrl }) }} className={errors.mapUrl ? 'bad' : ''} autoCapitalize="none" spellCheck={false} maxLength={2000} />
                <small>Guests get exactly this link in the WhatsApp message, email and PDF.{isMapLink(d.mapUrl) && <> <a href={d.mapUrl} target="_blank" rel="noopener noreferrer">Test link ↗</a></>}</small>
                {isFullLink(d.mapUrl) && (!isGoogle(d.mapUrl) || /\/maps\/embed/.test(d.mapUrl)) && <small className="wz-warn">{isGoogle(d.mapUrl) ? 'This is an embed code. In Google Maps use Share → Copy link instead.' : 'This does not look like a Google Maps link. Check it with “Test link”.'}</small>}
                <Err k="mapUrl" />
              </label>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <CatTabs />
              {room && <p className="wz-hint">Uploading photos for <b>{room.name.trim() || `Category ${catIdx + 1}`}</b>. Guests see these when they pick this room.</p>}
              <label className={'wz-drop' + (busy ? ' busy' : '')} role="button" tabIndex={0}
                onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.querySelector('input')?.click() } }}
                onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
                onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files) } }}>
                <input type="file" accept="image/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
                <b>{uploading ? 'Click to add more photos' : 'Click to upload photos'}</b>
                <span>or drag & drop images here · JPG, PNG, WebP</span>
              </label>
              <button type="button" className="wz-btn" style={{ marginTop: 10 }} disabled={busy} onClick={async () => { const u = await pickFromS3({ ...list, multiple: true }); if (u.length) list.add(u) }}>Choose photos already in S3</button>
              <UploadNotes list={list.id} />
              <Err k="images" />
              {imgs.length > 0 && <p className="wz-hint">Drag to reorder. The <b>first photo is the cover</b> on the website. Under each photo, write what it shows (helps you appear in Google search). You can also add or change these later.</p>}
              <div className="wz-photos">
                {imgs.map((src, i) => (
                  <div key={src + i} className="wz-phw">
                  <div className={'wz-ph' + (drag === i ? ' drag' : '')} draggable
                    onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); if (drag !== null && drag !== i) { const a = [...imgs]; const [x] = a.splice(drag, 1); a.splice(i, 0, x); setImgs(a) } setDrag(null) }}>
                    <img src={small(src, 640)} alt="" loading="lazy" draggable={false} />
                    {i === 0 && <span className="cover">Cover</span>}
                    <div className="ctl">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move left">‹</button>
                      <button type="button" onClick={() => setImgs(imgs.filter((_, k) => k !== i))} aria-label="Remove">✕</button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === imgs.length - 1} aria-label="Move right">›</button>
                    </div>
                  </div>
                  <textarea rows={2} maxLength={ALT_MAX} value={d.imageAlts[src] ?? ''} title={ALT_HINT}
                    placeholder={`What's in this photo? e.g. ${ALT_EXAMPLES[i % ALT_EXAMPLES.length]}`} aria-label={`Description of photo ${i + 1} (alt text)`}
                    onChange={e => set({ imageAlts: { ...d.imageAlts, [src]: e.target.value.replace(/\s*\n\s*/g, ' ').trimStart() } })} />
                  </div>
                ))}
                <UploadTiles list={list.id} />
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="wz-box">
              <label className="full">About this property *
                <textarea rows={6} value={d.description} placeholder={isHotel ? "Describe the hotel: location, nearby places, what guests love, services, connectivity…" : isAirbnb ? "Describe the apartment: BHK, floor & view, kitchen, society, nearby places, metro / office connectivity…" : "Describe the farmhouse: rooms, pool, garden, what it is ideal for, connectivity…"} onChange={e => set({ description: e.target.value })} className={errors.description ? 'bad' : ''} maxLength={MAX_TEXT} />
                <small>{d.description.trim().length.toLocaleString('en-IN')} characters{d.description.length >= MAX_TEXT ? ' — this is the most that can be saved, the rest was cut off' : d.description.length > MAX_TEXT * .9 ? ` of at most ${MAX_TEXT.toLocaleString('en-IN')}` : ''}</small>
                <Err k="description" />
              </label>
              </div>
              <div className="wz-box pad">
              <CatTabs />
              <div className="wz-sec">Amenities{room ? <> for {room.name.trim() || `Category ${catIdx + 1}`}</> : null} <span className="opt">tap to add / remove</span></div>
              <div className="wz-chips">
                {[...amenityPresets, ...ams.filter(a => !amenityPresets.includes(a))].map(a => {
                  const on = ams.includes(a)
                  return <button type="button" key={a} className={'chip' + (on ? ' on' : '')} onClick={() => setAms(ams.includes(a) ? ams.filter(y => y !== a) : [...ams, a])}>{on ? '✓ ' : '+ '}{a}</button>
                })}
              </div>
              <div className="wz-row tight" style={{ marginTop: 10 }}>
                <input value={custom} placeholder={isAirbnb ? "Add your own, e.g. 🎮 PlayStation" : isHotel ? "Add your own, e.g. 🏋️ Gym" : "Add your own, e.g. 🎱 Pool table"} aria-label="Add your own amenity" maxLength={300} onChange={e => { setCustom(e.target.value); setNote('') }}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addCustom() } }} />
                <button type="button" className="wz-btn" onClick={addCustom}>Add</button>
              </div>
              <small className="wz-hint" role="status">{ams.length} selected{note && ` · ${note}`}</small>
              {room && d.rooms.length > 1 && ams.length > 0 && <button type="button" className="wz-btn" style={{ marginTop: 10 }} onClick={() => { setRooms(d.rooms.map(r => ({ ...r, amenities: uniq([...r.amenities, ...ams]).slice(0, MAX_AMENITIES) }))); setNote('Added to every category.') }}>Add these to every category</button>}
              {isHotel && allAmenities.length > 0 && d.rooms.some(r => !r.amenities.length) && <small className="wz-warn" role="status" style={{ display: 'block', marginTop: 10 }}>No amenities chosen for {d.rooms.filter(r => !r.amenities.length).map(r => `“${r.name.trim() || 'a category'}”`).join(', ')}. Guests see none for {d.rooms.filter(r => !r.amenities.length).length === 1 ? 'it' : 'them'}.</small>}
              <Err k="amenities" />
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <div className="wz-box pad">
              <div className="wz-sec">House rules {d.houseRules.length > 1 && <span className="opt">drag ⠿ to reorder</span>}</div>
              <SortableRows items={d.houseRules} onChange={v => set({ houseRules: v })} name="house rule">
              {(r, i, handle) => (
                <div className="wz-line">
                  {handle}
                  <LineBox value={r} maxLength={500} aria-label={`House rule ${i + 1}`} placeholder={isAirbnb ? "e.g. Visitors not allowed after 10 PM" : "e.g. No loud music after 10 PM"} onText={v => set({ houseRules: d.houseRules.map((x, k) => k === i ? v : x) })} />
                  <button type="button" className="wz-btn del" onClick={() => set({ houseRules: d.houseRules.filter((_, k) => k !== i) })} aria-label="Remove rule">✕</button>
                </div>
              )}
              </SortableRows>
              <button type="button" className="wz-btn" disabled={d.houseRules.length >= MAX_LIST} title={d.houseRules.length >= MAX_LIST ? `At most ${MAX_LIST} rules` : undefined} onClick={() => set({ houseRules: [...d.houseRules, ''] })}>+ Add rule</button>

              </div>
              <div className="wz-box pad">
              <div className="wz-sec">FAQs <span className="opt">pre-filled — edit as needed{d.faqs.length > 1 ? ' · drag ⠿ to reorder' : ''}</span></div>
              <SortableRows items={d.faqs} onChange={v => set({ faqsTouched: true, faqs: v })} name="FAQ">
              {(f, i, handle) => (
                <div className="wz-faq">
                  <div className="wz-faq-top">{handle}<b>FAQ {i + 1}</b>
                    <button type="button" className="wz-btn del" aria-label={`Remove FAQ ${i + 1}`} title="Remove this FAQ" onClick={() => set({ faqsTouched: true, faqs: d.faqs.filter((_, k) => k !== i) })}>✕</button></div>
                  <input value={f.question} placeholder="Question" aria-label={`FAQ ${i + 1} question`} maxLength={500} className={errors.faqs && !f.question.trim() && f.answer.trim() ? 'bad' : ''} onChange={e => set({ faqsTouched: true, faqs: d.faqs.map((x, k) => k === i ? { ...x, question: e.target.value } : x) })} />
                  <textarea rows={2} value={f.answer} placeholder="Answer" aria-label={`FAQ ${i + 1} answer`} maxLength={3000} className={errors.faqs && f.question.trim() && !f.answer.trim() ? 'bad' : ''} onChange={e => set({ faqsTouched: true, faqs: d.faqs.map((x, k) => k === i ? { ...x, answer: e.target.value } : x) })} />
                </div>
              )}
              </SortableRows>
              <Err k="faqs" />
              <button type="button" className="wz-btn" disabled={d.faqs.length >= MAX_LIST} title={d.faqs.length >= MAX_LIST ? `At most ${MAX_LIST} FAQs` : undefined} onClick={() => set({ faqsTouched: true, faqs: [...d.faqs, { question: '', answer: '' }] })}>+ Add FAQ</button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="wz-box pad">
              {renderListings
                ? renderListings(d.listings, v => set({ listings: v }))
                : <p className="wz-hint">You can add platform links after creating the property.</p>}
              <Err k="listings" />
              <p className="wz-hint" style={{ marginTop: 12 }}>Optional — skip this step if the property is not listed anywhere else.</p>
            </div>
          )}

          {step === 5 && (
            <div className="wz-review">
              {todo.length > 0 && (
                <div className="wz-todo" role="alert">
                  <b>Before you can create it, finish:</b>
                  <ul>{todo.map(i => <li key={i}><button type="button" onClick={() => open(i)}>{STEPS[i]}</button> — {Object.values(check(i))[0]}</li>)}</ul>
                </div>
              )}
              <p className="wz-hint">This is how the property card will look on the website:</p>
              <div className="wz-card">
                <div className="img">{allImages[0] && <img src={small(allImages[0], 640)} alt="" />}<span>Set the price in Pricing</span></div>
                <div className="body">
                  <h3 style={d.cardTitle.trim() || d.title.trim() ? undefined : { color: '#9ca3af' }}>{d.cardTitle.trim() || d.title.trim() || 'Property name'}</h3>
                  <p>{d.location.trim() || 'Location'}</p>
                  <div className="tags">{isHotel
                    ? <><span>{d.rooms.length} room type{d.rooms.length === 1 ? '' : 's'}</span><span>{totalRooms} room{totalRooms === 1 ? '' : 's'}</span>{guestsText && <span>{sameForAll(d.rooms) ? guestsText.toLowerCase() : `up to ${guestsText.toLowerCase()}`} / room</span>}</>
                    : isAirbnb ? <><span>{d.bedrooms || 1} BHK apartment</span><span>{d.bathrooms} bathroom{d.bathrooms === '1' ? '' : 's'}</span>{Number(d.beds) > 0 && <span>{pl(Number(d.beds), 'bed')}</span>}</>
                    : <><span>{d.bedrooms} bedroom{d.bedrooms === '1' ? '' : 's'}</span><span>{d.bathrooms} bathroom{d.bathrooms === '1' ? '' : 's'}</span>{Number(d.beds) > 0 && <span>{pl(Number(d.beds), 'bed')}</span>}</>}</div>
                </div>
              </div>
              <dl className="wz-sum">
                <dt>Name</dt><dd>{d.title.trim() || <span className="wz-missing">Not set</span>}</dd>
                <dt>Type &amp; code</dt><dd>{kindOptions(stayTypes).find(o => o.value === d.propertyType)?.label ?? d.propertyType} · <b>{codeShown}</b></dd>
                <dt>Tags</dt><dd>{[isAirbnb ? `${d.bedrooms || 1} BHK` : pl(Number(d.bedrooms), 'Bedroom'), pl(Number(d.bathrooms), isHotel ? 'Washroom' : 'Bathroom'), !isHotel && Number(d.beds) > 0 && pl(Number(d.beds), 'Bed'), !isHotel && !isAirbnb && d.pool && 'Swimming Pool', guestsText || null].filter(Boolean).join(' · ')}</dd>
                {isHotel && <><dt>Room categories</dt><dd className="wz-sum-rooms">{d.rooms.map(r => (
                  <span key={r.id}><b>{r.name.trim()}</b> · {pl(Number(r.count), 'room')} · {pl(people(r), 'guest')} · {pl(r.images.length, 'photo')} · {pl(r.amenities.length, 'amenity', 'amenities')}</span>
                ))}</dd></>}
                <dt>Photos</dt><dd>{allImages.length ? pl(allImages.length, 'photo') : <span className="wz-missing">No photos yet</span>}</dd>
                <dt>Content</dt><dd>{pl(allAmenities.length, 'amenity', 'amenities')} · {pl(uniq(d.houseRules.map(tidy).filter(Boolean)).length, 'house rule')} · {pl(faqsFinal.filter(f => f.question.trim() && f.answer.trim()).length, 'FAQ')}</dd>
                <dt>Map</dt><dd>{d.mapQuery || d.mapUrl ? [d.mapQuery, d.mapUrl && 'Google Maps link added'].filter(Boolean).join(' · ') : 'Not shown'}</dd>
                <dt>Also listed on</dt><dd>{d.listings.filter(l => isFullLink(l.url) && !l.hidden).length ? d.listings.filter(l => isFullLink(l.url) && !l.hidden).map(l => l.name || PLATFORM_PRESETS.find(x => x.key === l.platform)?.name || l.platform).join(', ') : 'None'}</dd>
                <dt>Availability</dt><dd>All dates open — block dates after creating</dd>
              </dl>
              <div className="wz-pub">
                <label className={d.publish ? 'on' : ''}><input type="radio" checked={d.publish} onChange={() => set({ publish: true })} /><span><b>Publish now</b><small>Visible on the website right after saving</small></span></label>
                <label className={!d.publish ? 'on' : ''}><input type="radio" checked={!d.publish} onChange={() => set({ publish: false })} /><span><b>Keep hidden</b><small>Save it now, show it on the website later</small></span></label>
              </div>
            </div>
          )}
        </div>

        {/* footer */}
        <div className="wz-foot">
          <button type="button" className="wz-btn" onClick={step === 0 ? close : back}>{step > 0 ? '← Back' : typed && !isViewer() ? 'Save draft & close' : 'Cancel'}</button>
          <div style={{ flex: 1 }} />
          {step < STEPS.length - 1
            ? <button type="button" className="wz-btn primary" onClick={next} disabled={busy}>Next →</button>
            : <button type="button" className="wz-btn primary" onClick={create} disabled={busy || uploading}>{uploading ? 'Uploading photos…' : d.publish ? 'Create & publish' : 'Create (hidden)'}</button>}
        </div>
      </div>
    </div>
  )
}

const CSS = `
.wz-overlay{position:fixed;inset:0;z-index:150;background:rgba(20,20,20,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.wz{background:#fff;border-radius:20px;width:100%;max-width:780px;height:min(860px,calc(100vh - 32px));display:flex;flex-direction:column;box-shadow:0 30px 70px rgba(0,0,0,.3);overflow:hidden;color:#2b2b2b}
.wz-head{display:flex;align-items:flex-start;gap:12px;padding:22px 24px 6px}
.wz-head h2{margin:0;font-size:21px;color:#1f3d2b}
.wz-head p{margin:4px 0 0;font-size:13px;color:#7a6d5a}
.wz-x{margin-left:auto;border:none;background:#f3efe7;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:14px;color:#5c5245}
.wz-steps{display:flex;gap:6px;list-style:none;margin:10px 24px 0;padding:0 0 14px;border-bottom:1px solid #efe8dc;overflow-x:auto;scrollbar-width:none}
.wz-steps li{display:flex}
.wz-steps button{display:flex;align-items:center;gap:7px;font:inherit;font-size:13px;color:#6b5e4b;white-space:nowrap;padding:4px 10px 4px 4px;border:none;background:none;border-radius:999px;cursor:pointer}
.wz-steps button:hover{background:#f7f3ec}
.wz-steps button:focus-visible{outline:2px solid #1f3d2b;outline-offset:1px}
.wz-steps button.done{color:#1f5f35}
.wz-steps button.on{color:#1f3d2b;font-weight:600}
.wz-steps button.warn{color:#b45309}
.wz-steps button.warn .n{background:#fde68a;color:#92400e;font-weight:700}
.wz-steps .n{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;background:#f3efe7;flex-shrink:0}
.wz-steps button.on .n{background:#1f3d2b;color:#fff}
.wz-steps button.done .n{background:#d9f2e0;color:#1f5f35}
.wz-body{padding:20px 24px;overflow-y:auto;flex:1}
.wz-body label,.wz-label{display:block;font-size:13px;font-weight:600;color:#4a4136}
.wz-body label{margin-bottom:14px}
.wz-label{margin-bottom:8px}
.wz-body input:not([type=checkbox]):not([type=radio]):not([type=file]):not(.code-in),.wz-body textarea{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px 12px;border:1px solid #e4dccf;border-radius:10px;font:inherit;font-weight:400;font-size:14px;background:#fffdf9;outline:none}
.wz-body input:not(.code-in):focus,.wz-body textarea:focus{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(31,61,43,.12)}
.wz-body .bad{border-color:#dc2626!important}
.wz-step:has(.bad){border-color:#dc2626!important}
.wz-body small.wz-warn{color:#92400e}
.wz-body small{display:block;margin-top:5px;font-weight:400;font-size:12px;color:#7a6d5a}
.wz-err{margin-top:5px;font-size:12px;font-weight:500;color:#b91c1c}
.opt{font-weight:400;color:#6b5e4b;font-size:12px}
.wz-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
.wz-grid .full{grid-column:1/-1}
.wz-row{display:flex;gap:12px}
.wz-opt{font-weight:400;font-size:12px;color:#8a7d6a}
.wz-row>*{flex:1}
.wz-row.tight{gap:8px;align-items:center}
.wz-row.tight input{margin-top:0!important}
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
.wz-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
.wz-ph{position:relative;border-radius:10px;overflow:hidden;border:1px solid #ece4d6;background:#f3efe7;aspect-ratio:4/3;cursor:grab}
.wz-ph.drag{opacity:.4}
.wz-phw{display:flex;flex-direction:column;gap:6px}
.wz-phw textarea{width:100%;box-sizing:border-box;font:inherit;font-size:12px;padding:6px 8px;min-height:54px;border:1px solid #e3d9c6;border-radius:8px;resize:vertical;background:#fff}
.wz-ph img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.wz-ph .cover{position:absolute;top:6px;left:6px;background:#1f3d2b;color:#fff;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px}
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
.wz-card .tags{display:flex;gap:6px;flex-wrap:wrap}
.wz-cats{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.wz-cat{display:flex;flex-direction:column;align-items:flex-start;padding:8px 14px;border-radius:10px;border:1.5px solid #e4dccf;background:#fff;font:inherit;font-size:14px;font-weight:600;color:#3b3328;cursor:pointer}
.wz-cat small{font-weight:400;font-size:12px;color:#8a7d6a}
.wz-cat.on{border-color:#1f3d2b;background:#f3f7f2;color:#1f3d2b}
.wz-rooms{display:grid;gap:10px;margin-bottom:8px}
.wz-room{border:1px solid #e4dccf;border-radius:12px;padding:12px;background:#fffdf9}
.wz-room-grid{display:grid;grid-template-columns:minmax(0,1fr) 138px 138px 36px;gap:10px;align-items:end}
.wz-room-grid input{margin-top:4px!important}
.wz-room-grid .wz-step{margin-top:4px}
.wz-room-grid .wz-step button{height:38px;width:36px}
.wz-room-grid .wz-step input{padding:8px 4px!important}
.wz-room-x{height:40px!important;width:36px;padding:0!important}
.wz-room-feat{margin-top:10px!important}
.wz-room-sum{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px;padding:10px 14px;border:1px solid #ece4d6;border-radius:12px;background:#faf6ee;font-size:13px;line-height:1.4;color:#6b5e4b}
.wz-room-sum-t{font-weight:600;color:#3f3526}
.wz-room-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid #e4dccf;border-radius:999px;background:#fff;font-weight:500;color:#3b3328;white-space:nowrap}
.wz-room-total{margin-left:auto}
.wz-room-total b{font-weight:700;color:#1f3d2b}
.wz-mini{display:block;font-size:12px;font-weight:600;color:#8a7d6a;text-transform:uppercase;letter-spacing:.05em}
.wz-sec{grid-column:1/-1;display:flex;align-items:center;gap:10px;margin:6px 0 12px;font-size:12px;font-weight:700;color:#1f3d2b;text-transform:uppercase;letter-spacing:.08em}
.wz-sec::after{content:'';flex:1;height:1px;background:#efe8dc}
.wz-sec:not(:first-child){margin-top:14px}
.wz-line{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.wz-line input,.wz-line textarea{margin-top:0!important;flex:1}
.wz-line .drag-h,.wz-faq-top .drag-h{flex:0 0 auto}
.wz-faq-top{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.wz-faq-top b{font-size:12px;color:#6b5e4b;flex:1}
.wz-faq-top .wz-btn.del{height:32px;width:32px;padding:0}
.wz-faq input{margin-top:0!important}
.wz-card .tags span{background:#f3f4f6;font-size:12px;padding:3px 8px;border-radius:4px}
.wz-sum{display:grid;grid-template-columns:150px 1fr;gap:0;margin:0 0 16px;font-size:14px;color:#3b3328;border:1px solid #efe8dc;border-radius:12px;overflow:hidden}
.wz-sum dt,.wz-sum dd{margin:0;padding:9px 14px;border-bottom:1px solid #f3eee5}
.wz-sum dt{background:#faf7f2;color:#7a6d5a;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;display:flex;align-items:center}
.wz-sum dt:nth-last-of-type(1),.wz-sum dd:last-of-type{border-bottom:none}
.wz-sum-rooms{display:flex;flex-direction:column;gap:4px}
.wz-missing{color:#b45309;font-style:italic}
.wz-todo{background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:12px 14px;margin-bottom:14px;font-size:13px;color:#78350f}
.wz-todo ul{margin:6px 0 0;padding-left:18px;line-height:1.7}
.wz-todo button{all:unset;cursor:pointer;font-weight:700;text-decoration:underline;color:#92400e}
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
  .wz-steps button:not(.on) .t{display:none}
  .wz-grid,.wz-pub{grid-template-columns:1fr}
  .wz-room-grid{grid-template-columns:1fr 1fr}
  .wz-room-grid>div:first-child{grid-column:1/-1}
  .wz-room-grid .wz-step input{min-width:0}
  .wz-room-x{position:absolute;top:10px;right:10px}
  .wz-room{position:relative}
  .wz-room-total{flex-basis:100%;margin-left:0}
  .wz-room-grid>div:first-child{padding-right:42px}
  .wz-sum{grid-template-columns:1fr}
  .wz-sum dt{border-bottom:none;padding-bottom:2px}
  .wz-photos{grid-template-columns:repeat(2,1fr)}
}
/* the look: steps on a green side panel, every group of fields on its own white card */
.wz{max-width:1060px;border-radius:20px;background:#faf7f2}
.wz-head{padding:22px 28px 16px;background:#fff;border-bottom:1px solid #ece4d6}
.wz-head h2{font-size:22px}
.wz-head p{font-size:14px;color:#6b5e4b}
.wz-x{width:40px;height:40px}
.wz-x:hover{background:#ece4d6}
.wz-head .wz-draft{margin-top:6px;font-size:13px;color:#1f5f35}
.wz-head .wz-draft.bad{color:#b42318}
.wz-draft button{all:unset;cursor:pointer;font-weight:700;text-decoration:underline}
.wz-draft button:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.wz-body{padding:22px 28px;min-height:0}
.wz-foot{padding:14px 28px;background:#fff;border-top:1px solid #ece4d6}
.wz-box{background:#fff;border:1px solid #ece4d6;border-radius:16px;padding:22px 22px 6px;margin-bottom:16px;box-shadow:0 1px 3px rgba(60,45,20,.06)}
.wz-box:last-child{margin-bottom:0}
.wz-box.pad{padding-bottom:22px}
.wz-grid{gap:0 18px}
.wz-sec,.wz-sec:not(:first-child){margin:0 0 18px;padding-bottom:14px;border-bottom:1px solid #f0e9dc;font-size:17px;text-transform:none;letter-spacing:0;font-weight:700}
.wz-sec::after{display:none}
.wz-sec::before{content:'';width:5px;height:18px;border-radius:3px;background:#c9a24a}
.wz-sec .opt{margin-left:-4px}
.wz-body label{margin-bottom:18px}
.wz-body label,.wz-label{color:#3f3526}
.wz-body input:not([type=checkbox]):not([type=radio]):not([type=file]):not(.code-in),.wz-body textarea{min-height:46px;padding:10px 14px;border-color:#ddd3c2;background:#fff;transition:border-color .15s,box-shadow .15s}
.wz-body input:not([type=checkbox]):not([type=radio]):hover,.wz-body textarea:hover{border-color:#c9b48a}
.wz-body input:not(.code-in):not([type=checkbox]):not([type=radio]):focus,.wz-body textarea:focus{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(201,162,74,.28)}
.wz-body input::placeholder,.wz-body textarea::placeholder{color:#85796a}
.wz-body small,.wz-hint,.wz-opt,.opt,.wz-mini,.wz-cat small{color:#6b5e4b}
.wz-body small{font-size:12.5px;line-height:1.5}
.wz-body label .wz-row.tight{margin-top:6px}
.wz-body .code-in{min-height:44px}
.wz-step{border-color:#ddd3c2;background:#fff}
.wz-step:focus-within{border-color:#1f3d2b;box-shadow:0 0 0 3px rgba(201,162,74,.28)}
.wz-step button{width:46px;height:46px;flex:none}
.wz-step button:hover{background:#ece4d6}
.wz-step input{min-width:0;font-weight:600!important}
.wz-types{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.wz-type{height:auto;min-height:78px;flex-direction:column;gap:6px;font-size:14px;border-radius:12px;white-space:normal}
.wz-type span{font-size:24px;line-height:1}
.wz-type.on{background:#eef5f0;box-shadow:inset 0 0 0 1px #1f3d2b}
.wz-type:focus-visible,.wz-btn:focus-visible,.chip:focus-visible,.wz-cat:focus-visible,.wz-x:focus-visible,.wz-step button:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.wz-check{padding:12px 14px;border:1px solid #ece4d6;border-radius:12px;background:#faf7f2;cursor:pointer}
.wz-check:has(input:checked){background:#eef5f0;border-color:#9db89f}
.wz-room{border-radius:14px;padding:16px;background:#faf7f2;border-color:#ece4d6}
.wz-room .wz-mini{text-transform:none;letter-spacing:0;font-size:12.5px;color:#3f3526}
.wz-room-grid .wz-step button{height:44px;width:36px}
.wz-room-x{height:46px!important}
.wz-drop{padding:44px 16px;background:#fff;border-radius:16px}
.wz-body .wz-drop{margin-bottom:16px}
.chip{min-height:40px;padding:8px 14px}
.chip:hover{border-color:#c9b48a}
.chip.on{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.wz-btn{min-height:44px}
.wz-btn.del{min-height:44px}
.wz-faq{border-radius:14px;background:#faf7f2;border-color:#ece4d6}
.wz-review{display:grid;grid-template-columns:290px minmax(0,1fr);gap:16px;align-items:start}
.wz-review>.wz-todo,.wz-review>.wz-hint,.wz-review>.wz-pub{grid-column:1/-1;margin:0}
.wz-review .wz-card,.wz-review .wz-sum{margin:0;background:#fff}
.wz-pub label{background:#fff;padding:16px}
.wz-pub label.on{background:#eef5f0;box-shadow:inset 0 0 0 1px #1f3d2b}
@media (min-width:901px){
  .wz{display:grid;grid-template-columns:232px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;grid-template-areas:'steps head' 'steps body' 'steps foot'}
  .wz-head{grid-area:head}.wz-body{grid-area:body}.wz-foot{grid-area:foot}
  .wz-steps{grid-area:steps;flex-direction:column;gap:6px;margin:0;padding:26px 14px;border:0;background:#1f3d2b;overflow-y:auto}
  .wz-steps button{width:100%;gap:12px;padding:9px 12px;border-radius:12px;font-size:15px;color:#e6ece4}
  .wz-steps button:hover{background:rgba(255,255,255,.08)}
  .wz-steps button:focus-visible{outline-color:#e3c57f}
  .wz-steps button.done{color:#fff}
  .wz-steps button.warn{color:#fde68a}
  .wz-steps button.on{background:#fff;color:#1f3d2b}
  .wz-steps .n{width:28px;height:28px;font-size:13px;font-weight:700;background:rgba(255,255,255,.14);color:#fff}
}
@media (max-width:900px){.wz-steps{margin:0;padding:12px 28px;background:#fff}}
@media (max-width:720px){.wz-review{grid-template-columns:minmax(0,1fr)}.wz-card{max-width:none}}
@media (max-width:640px){
  .wz{border-radius:0}
  .wz-head,.wz-foot{padding:14px 16px}
  .wz-steps{padding:10px 16px}
  .wz-body{padding:14px 12px}
  .wz-box{padding:18px 14px 4px}
  .wz-box.pad{padding-bottom:18px}
  .wz-body input:not([type=checkbox]):not([type=radio]):not([type=file]):not(.code-in),.wz-body textarea{font-size:16px}
  .wz-types{grid-template-columns:repeat(2,minmax(0,1fr))}
  .wz-foot .primary{flex:1 1 auto!important}
  .wz-steps button{min-height:40px}
  .wz .drag-h{min-width:40px!important;min-height:40px!important}
  .wz-faq-top .wz-btn.del{width:40px}
  .wz-body li>button{min-height:40px}
}
@media (prefers-reduced-motion:reduce){.wz *{transition:none!important}}
`
