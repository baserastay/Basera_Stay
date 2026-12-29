'use client'
// Admin → Notes & Finance, property by property: first a card per property, inside it its expenses, revenue and notes with reminders. Looks like Revenue.
// Money received for bookings (month of the check-in, like in Revenue) and their diesel come in by themselves; everything else is typed here.
import SourceIcon from './SourceIcon'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Skeleton } from '../components/Placeholder'
import type { SiteContent } from '@/lib/types'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { isDate, localToday, MAX_DATE, MIN_DATE } from '@/lib/stayDates'
import { amountProblem, numberOf, typedNumber } from '@/lib/amounts'
import { itemsToText, parseItems } from '@/lib/itemText'
import { center, Badge, Tile, api, type ApiResult } from './BackendPanels'
import { thisMonth } from './BookingCalendar'
import type { BookingJump } from './OverviewBookings'
import { RV_CSS, left, total, type Row } from './RevenuePanel'
import { PFD_CSS } from './PlatformDialog'
import NotesPad, { PropertySelect, isDue, type Note } from './NotesPad'
import { ask, tell } from './askDialog'

const BASE = '/api/v1/admin/finance'
type Kind = 'expense' | 'income'
type Entry = { id: string; kind: Kind; propertyId: string; propertyCode: string; propertyTitle: string; amount: number; date: string; category: string; mode: '' | 'Cash' | 'Online'; details: string; paidTo: string; items: Item[]; createdBy: string }
type Item = { name: string; qty: number; price: number }
/** one line of a list: typed here, or read from a booking (booking set) */
type Line = Omit<Entry, 'createdBy' | 'items' | 'paidTo'> & { entry?: Entry; booking?: Row; pending?: number }
type Part = 'expense' | 'diesel' | 'income' // diesel is an expense, but always shown apart from the others
type Section = Part | 'notes'

const GROUPS: Record<Kind, [string, string[]][]> = {
  expense: [
    ['Staff', ['Caretaker salary', 'Staff salary', 'Salary advance', 'Cook', 'Guard', 'Daily labour']],
    ['Shopping', ['Groceries', 'New items', 'Furniture', 'Bedsheets and towels', 'Cleaning supplies', 'Kitchen items', 'Bonfire and barbecue']],
    ['Damage and repairs', ['Damage', 'Repairs', 'Plumber', 'Electrician', 'Painting']],
    ['Fuel and travel', ['Petrol', 'Travel']],
    ['Bills', ['Electricity', 'Water', 'Gas', 'Wi-Fi and phone', 'Rent', 'Tax and licence']],
    ['Upkeep', ['Cleaning', 'Laundry', 'Garbage collection', 'Swimming pool', 'Garden']],
    ['Other', ['Advertising', 'Celebration', 'Guest refund', 'Miscellaneous']],
  ],
  income: [['', ['Event or party', 'Food', 'Decoration', 'Photo shoot', 'Extra guests', 'Late check-out', 'Damage charge', 'Rent received', 'Refund received']]],
}
/** categories where an item list opens by itself */
const SHOPPING = ['Groceries', 'New items', 'Furniture', 'Bedsheets and towels', 'Cleaning supplies', 'Kitchen items', 'Damage', 'Repairs']
/** Total of an item list in whole rupees, added up in paise (same as the server) */
const paise = (i: { qty: number | string; price: number | string }) => Math.round(Number(i.qty || 0) * Number(i.price || 0) * 100)
const itemsTotal = (l: { qty: number | string; price: number | string }[]) => Math.round(l.reduce((t, i) => t + paise(i), 0) / 100)
const OTHER = 'Other…'
const WORD = { expense: { one: 'expense', many: 'Expenses', what: 'Category' }, diesel: { one: 'diesel', many: 'Diesel', what: 'Category' }, income: { one: 'income', many: 'Revenue', what: 'Source' } }
const DIESEL = 'Diesel'
const partOf = (l: { kind: Kind; category: string }): Part => (l.kind === 'income' ? 'income' : l.category.toLowerCase() === 'diesel' ? 'diesel' : 'expense')
const rs = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`
const show = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const sum = (l: Line[], p: Part) => l.reduce((t, x) => t + (partOf(x) === p ? x.amount : 0), 0)

/** number of reminders due today or earlier, for the menu */
export function useDueNotes(on: boolean) {
  const [n, setN] = useState(0)
  useEffect(() => { let live = true; if (on) api<Note[]>(`${BASE}/notes`).then(r => { if (live && r.ok) setN(r.data.filter(isDue).length) }); return () => { live = false } }, [on])
  return [n, setN] as const
}

/** popup with a form; asks before typed text is lost */
export function FormDialog({ title, changed, busy, err, onSave, onClose, yes, children }: { title: string; changed: boolean; busy: boolean; err: string; onSave: () => void; onClose: () => void; yes: string; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), uid = useId()
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal() }, [])
  const close = async () => { if (!busy && (!changed || (await ask({ title: 'Close without saving?', text: 'What you typed here is lost.', yes: 'Close', no: 'Keep editing' })))) onClose() }
  return (
    <dialog ref={box} className="pfd" aria-labelledby={uid} onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); close() }}>
      <style dangerouslySetInnerHTML={{ __html: PFD_CSS }} />
      <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); if (!busy) onSave() }}>
        <div className="pfd-head"><h2 id={uid}>{title}</h2><button type="button" className="pfd-x" aria-label="Close" onClick={close}>✕</button></div>
        <div className="pfd-body">{children}</div>
        <div className="pfd-foot">{err && <p role="alert">{err}</p>}<button type="button" onClick={close}>Cancel</button><button className="go" disabled={busy}>{busy ? 'Saving…' : yes}</button></div>
      </form>
    </dialog>
  )
}

function EntryForm({ kind, start, content, used, bought, onSaved, onClose }: { kind: Kind; start: Partial<Entry>; content: SiteContent; used: string[]; bought: Map<string, Item> /* items written before, to fill in the last price */; onSaved: (e: Entry) => void; onClose: () => void }) {
  const diesel = kind === 'expense' && start.category?.toLowerCase() === 'diesel', word = WORD[diesel ? 'diesel' : kind]
  const uid = useId(), known = GROUPS[kind].flatMap(g => g[1]), own = Array.from(new Set([...used, ...(start.category ? [start.category] : [])])).filter(n => !known.includes(n) && n.toLowerCase() !== 'diesel'), names = [...known, ...own]
  const [f, setF] = useState({ amount: start.amount && !start.items?.length ? String(start.amount) : '', date: start.date ?? localToday(), category: start.category ?? '', other: '', propertyId: start.propertyId ?? '', mode: start.mode ?? 'Cash', details: start.details ?? '', paidTo: start.paidTo ?? '' })
  const [rows, setItems] = useState(() => (start.items ?? []).map(i => ({ name: i.name, qty: String(i.qty), price: String(i.price) })))
  const [text, setText] = useState<string | null>(null) // all items in one box; null = one row per item
  const read = parseItems(text ?? ''), items = text === null ? rows : read.items, listed = text !== null || rows.length > 0
  const first = useRef(JSON.stringify([f, items.filter(i => i.name || i.price)])), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const setItem = (i: number, p: Partial<(typeof items)[number]>) => { setItems(l => l.map((x, n) => (n === i ? { ...x, ...p } : x))); setErr('') }
  const BOX = 'finance-items-in-one-box', blank = { name: '', qty: '1', price: '' }
  const openList = () => { let box = false; try { box = localStorage.getItem(BOX) === '1' } catch {} if (box) setText(''); else setItems([blank]) }
  const mode = (box: boolean) => {
    if (box === (text !== null)) return
    if (!box && read.problems.length) return setErr(read.problems[0])
    if (box) setText(itemsToText(rows)); else { setItems(read.items.length ? read.items : [blank]); setText(null) }
    setErr(''); try { localStorage.setItem(BOX, box ? '1' : '') } catch {}
  }
  const more = () => { setItems(l => [...l, { name: '', qty: '1', price: '' }]); setTimeout(() => document.getElementById(`${uid}n${items.length}`)?.focus()) }
  const caretaker = (id: string) => content.properties.find(p => p.id === id)?.caretakerName ?? ''
  const choose = (category: string) => {
    if (kind === 'expense' && SHOPPING.includes(category) && !listed && !f.amount) openList()
    if (listed && !SHOPPING.includes(category) && !text?.trim() && items.every(i => !i.name && !i.price)) { setItems([]); setText(null) }
    set({ category, ...(category === 'Caretaker salary' && !f.paidTo && { paidTo: caretaker(f.propertyId) }) })
  }
  const decimal = (v: string) => (/^\d{0,8}(\.\d{0,3})?$/.test(v) ? v : null)
  const list = items.filter(i => i.name.trim() || i.price), sumOf = itemsTotal(list), bill = numberOf(f.amount), wrong = amountProblem(f.amount), rest = listed && bill && sumOf ? bill - sumOf : 0
  const addRest = () => { const other = { name: 'Other items', qty: '1', price: String(rest) }; if (text === null) setItems([...list, other]); else setText(`${text.trimEnd()}\n${other.name} ${rest}`); setErr('') }
  const save = async () => {
    if (wrong) return setErr(wrong)
    if (text !== null && read.problems.length) return setErr(read.problems[0])
    if (list.length > 100) return setErr('At most 100 items in one list.')
    const half = list.findIndex(i => !i.name.trim() || !i.price || !Number(i.qty))
    if (half >= 0) return setErr(`Write name, quantity and price of ${list[half].name.trim() || `item ${half + 1}`}.`)
    if (listed && !list.length) return setErr('Write at least one item, or choose “Write only the total”.')
    if (rest) return setErr(`The items add up to ${rs(sumOf)}, but the bill total is ${rs(bill)}. Correct one of them.`)
    if (listed ? !sumOf : !Number(f.amount)) return setErr('Enter an amount of more than ₹0.')
    if (!isDate(f.date)) return setErr('Enter a valid date.')
    const category = f.category === OTHER ? f.other.trim() : f.category
    if (!category) return setErr(`Write the name of the ${word.what.toLowerCase()}.`)
    if (f.date > localToday() && f.date !== start.date && !(await ask({ title: 'Is this date right?', rows: [['Date', f.date.split('-').reverse().join('/')]], text: 'This date is in the future.', yes: 'Save with this date', no: 'Go back' }))) return
    setBusy(true)
    const body = { kind, propertyId: f.propertyId, amount: listed ? sumOf : Number(f.amount), items: list.map(i => ({ name: i.name.trim(), qty: Number(i.qty), price: Number(i.price) })), paidTo: f.paidTo, date: f.date, category: category.toLowerCase() === 'diesel' && kind === 'expense' ? DIESEL : names.find(n => n.toLowerCase() === category.toLowerCase()) ?? category, mode: f.mode, details: f.details }
    const send = (extra: object) => api<Entry>(start.id ? `${BASE}/entries/${start.id}` : `${BASE}/entries`, { method: start.id ? 'PUT' : 'POST', body: JSON.stringify({ ...body, ...extra }) })
    let r = await send({})
    if (!r.ok && r.status === 409) {
      if (!(await ask({ title: 'Already written down?', text: <><p style={{ margin: '0 0 10px' }}>{r.error}</p><p style={{ margin: 0 }}>Save this one as well?</p></>, yes: 'Save anyway', no: 'Go back' }))) return setBusy(false)
      r = await send({ allowTwice: true })
    }
    setBusy(false)
    if (r.ok) onSaved(r.data); else setErr(r.error)
  }
  return (
    <FormDialog title={`${start.id ? 'Edit' : 'Add'} ${word.one}`} changed={JSON.stringify([f, list]) !== first.current || !!read.problems.length} busy={busy} err={err} onSave={save} onClose={onClose} yes={`Save ${word.one}`}>
      {!diesel && <div className={f.category === OTHER ? '' : 'wide'}><label htmlFor={uid + 'c'}>{word.what} *</label>
        <select id={uid + 'c'} required autoFocus value={f.category} onChange={e => choose(e.target.value)}><option value="" disabled>Choose…</option>
          {GROUPS[kind].map(([g, l]) => g ? <optgroup key={g} label={g}>{l.map(n => <option key={n}>{n}</option>)}</optgroup> : l.map(n => <option key={n}>{n}</option>))}
          {own.length > 0 && <optgroup label="My own">{own.map(n => <option key={n}>{n}</option>)}</optgroup>}<option>{OTHER}</option></select></div>}
      {f.category === OTHER && <div><label htmlFor={uid + 'o'}>Name it *</label><input id={uid + 'o'} required maxLength={60} autoComplete="off" value={f.other} onChange={e => set({ other: e.target.value })} /></div>}
      {listed && <div className="wide fn-items" role="group" aria-label="Items">
        <div className="fn-im"><div role="group" aria-label="How to write the items">{([[false, 'One by one'], [true, 'All in one box']] as const).map(([b, l]) => <button type="button" key={l} aria-pressed={b === (text !== null)} onClick={() => mode(b)}>{l}</button>)}</div>
          <label htmlFor={uid + 'b'}>Bill total (₹), optional</label><input id={uid + 'b'} autoComplete="off" inputMode="numeric" value={f.amount} aria-invalid={!!wrong} onChange={e => set({ amount: typedNumber(e.target.value) })} />{wrong && <p role="alert" className="pfd-bad">{wrong}</p>}</div>
        {text !== null ? <>
          <label htmlFor={uid + 'x'}>Items with their price</label>
          <textarea id={uid + 'x'} className="fn-ta" rows={5} maxLength={8000} aria-describedby={uid + 'h'} placeholder={'Milk 60, Bread 40\nRice 10 x 45\nOil 5 kg 700'} value={text} onChange={e => { setText(e.target.value); setErr('') }} />
          <p id={uid + 'h'} className="fn-hint">Price at the end. A comma or a new line starts the next item. More than one: 10 x 45.</p>
          {read.problems.map((x, i) => <p key={i} className="fn-bad">{x}</p>)}
          {list.length > 0 && <table className="fn-prev"><tbody>{list.map((i, n) => <tr key={n}><td>{i.name}</td><td>{i.qty} × {rs(Number(i.price))}</td><td>{rs(paise(i) / 100)}</td></tr>)}</tbody></table>}
        </> : <>
        <div className="fn-ih" aria-hidden="true"><span>Item</span><span>Quantity</span><span>Price of 1 (₹)</span><span>Total</span></div>
        {items.map((it, i) => <div className="fn-ir" key={i}>
          <input id={`${uid}n${i}`} aria-label={`Item ${i + 1}`} list={uid + 'l'} placeholder={i ? '' : 'For example: Milk'} maxLength={80} autoComplete="off" value={it.name} onChange={e => { const old = bought.get(e.target.value.trim().toLowerCase()); setItem(i, { name: e.target.value, ...(old && !it.price && { price: String(old.price) }) }) }} />
          <input aria-label={`Quantity ${i + 1}`} inputMode="decimal" autoComplete="off" value={it.qty} onChange={e => { const v = decimal(e.target.value); if (v !== null) setItem(i, { qty: v }) }} />
          <input aria-label={`Price ${i + 1}`} inputMode="decimal" autoComplete="off" value={it.price} onChange={e => { const v = decimal(e.target.value); if (v !== null) setItem(i, { price: v }) }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (i === items.length - 1) more() } }} />
          <b>{rs(paise(it) / 100)}</b><button type="button" className="fn-ix" aria-label={`Remove item ${i + 1}`} onClick={() => { setItems(l => (l.length > 1 ? l.filter((_, n) => n !== i) : [{ name: '', qty: '1', price: '' }])); setErr('') }}>✕</button>
        </div>)}
        </>}
        <datalist id={uid + 'l'}>{Array.from(bought.values()).map(b => <option key={b.name} value={b.name} />)}</datalist>
        <div className="fn-if">{text === null && <button type="button" className="ab" disabled={items.length >= 100} onClick={more}>+ Add item</button>}<button type="button" className="fn-link" onClick={() => { setItems([]); setText(null); if (!bill) set({ amount: sumOf ? String(sumOf) : '' }) }}>Write only the total</button><span>Total <b>{rs(sumOf)}</b></span></div>
        {rest !== 0 && <div className="fn-rest" role="status"><span>{rest > 0 ? <><b>{rs(rest)}</b> of the bill is not in the list yet.</> : <>The items are <b>{rs(-rest)}</b> more than the bill.</>}</span>{rest > 0 && <button type="button" className="ab" onClick={addRest}>Add {rs(rest)} as “Other items”</button>}<button type="button" className="ab" onClick={() => set({ amount: '' })}>Use {rs(sumOf)}</button></div>}
      </div>}
      {!listed && <div><label htmlFor={uid + 'a'}>Amount (₹) *</label><input id={uid + 'a'} required autoComplete="off" inputMode="numeric" autoFocus={diesel} value={f.amount} aria-invalid={!!wrong} onChange={e => set({ amount: typedNumber(e.target.value) })} />{wrong && <p role="alert" className="pfd-bad">{wrong}</p>}{kind === 'expense' && !diesel && <button type="button" className="fn-link" onClick={openList}>Write each item and its price</button>}</div>}
      <div className={listed ? 'wide' : ''}><label htmlFor={uid + 'd'}>Date *</label><input id={uid + 'd'} type="date" required min={MIN_DATE} max={MAX_DATE} value={f.date} onChange={e => set({ date: e.target.value })} /></div>
      <div className="wide"><label htmlFor={uid + 'p'}>Property</label><PropertySelect id={uid + 'p'} value={f.propertyId} old={start as Entry} content={content} onChange={v => set({ propertyId: v, ...(f.category === 'Caretaker salary' && f.paidTo === caretaker(f.propertyId) && { paidTo: caretaker(v) }) })} /></div>
      <div><label htmlFor={uid + 'm'}>{kind === 'expense' ? 'Paid by' : 'Received by'}</label><select id={uid + 'm'} value={f.mode} onChange={e => set({ mode: e.target.value as Entry['mode'] })}><option>Cash</option><option>Online</option><option value="">Not written down</option></select></div>
      {kind === 'expense' && <div><label htmlFor={uid + 'w'}>Paid to</label><input id={uid + 'w'} maxLength={100} autoComplete="off" placeholder="Name of the person or shop" value={f.paidTo} onChange={e => set({ paidTo: e.target.value })} /></div>}
      <div className={kind === 'expense' ? 'wide' : ''}><label htmlFor={uid + 't'}>Details</label><input id={uid + 't'} maxLength={500} autoComplete="off" placeholder={diesel ? 'For example: 40 litres, generator' : kind === 'expense' ? 'For example: December salary, or what was broken' : 'For example: birthday party'} value={f.details} onChange={e => set({ details: e.target.value })} /></div>
      {isDate(f.date) && f.date > localToday() && <p role="status" className="wide pfd-note">⚠ This date is in the future.</p>}
      {kind === 'income' && <p className="wide pfd-note">Money of bookings is added by itself. Write only other income here.</p>}
      {f.category === 'Damage' && <p className="wide pfd-note">If the guest paid for the damage, add that money under Revenue as “Damage charge”.</p>}
      {diesel && <p className="wide pfd-note">Diesel already written beside a booking in Revenue is counted by itself. Do not write it twice.</p>}
    </FormDialog>
  )
}

function Lines({ lines, onJump, onEdit, onRepeat, onDelete }: { lines: Line[]; onJump: (j: BookingJump) => void; onEdit: (e: Entry) => void; onRepeat: (e: Entry) => void; onDelete: (e: Entry) => void }) {
  return (
    <ul>
      {lines.map(l => (
        <li key={l.kind + l.id}>
          <span className="fn-what"><b>{l.booking && <SourceIcon kind={l.booking.kind} source={l.booking.source} title={l.booking.source} />}{l.category}</b>{l.booking ? (l.booking.kind === 'direct' ? <button type="button" className="rv-guest" onClick={() => onJump({ id: l.booking!.id })}>{l.details}</button> : <span>{l.details}</span>) : <>{l.entry?.paidTo && <span>Paid to {l.entry.paidTo}</span>}{l.details && <span>{l.details}</span>}</>}
            {!!l.entry?.items.length && <details className="fn-list"><summary>{l.entry.items.length} item{l.entry.items.length === 1 ? '' : 's'}</summary><table><tbody>{l.entry.items.map((i, n) => <tr key={n}><td>{i.name}</td><td>{i.qty} × {rs(i.price)}</td><td>{rs(paise(i) / 100)}</td></tr>)}</tbody></table></details>}</span>
          <span className="fn-meta"><span>{show(l.date)}{l.mode && `, ${l.mode}`}</span>{!!l.pending && <Badge text={`${rs(l.pending)} pending`} tone="amber" />}</span>
          <b className={'fn-amt ' + l.kind}>{l.kind === 'income' ? '+' : '−'} {rs(l.amount)}</b>
          <span className="fn-act">{l.entry ? <><button type="button" className="ab" aria-label={`Edit ${l.category}, ${show(l.date)}, ${rs(l.amount)}`} onClick={() => onEdit(l.entry!)}>Edit</button><button type="button" className="ab" title="Add the same again, with today’s date" aria-label={`Repeat ${l.category}, ${show(l.date)}, ${rs(l.amount)}`} onClick={() => onRepeat(l.entry!)}>Repeat</button><button type="button" className="ab ab-del" aria-label={`Delete ${l.category}, ${show(l.date)}, ${rs(l.amount)}`} onClick={() => onDelete(l.entry!)}>Delete</button></> : <small>From the booking</small>}</span>
        </li>
      ))}
    </ul>
  )
}

export default function FinancePanel({ content, onJump, onDue }: { content: SiteContent; onJump: (j: BookingJump) => void; onDue: (n: number) => void }) {
  const now = thisMonth()
  const [at, setAt] = useState({ y: now.y, m: now.m }), [whole, setWhole] = useState(false)
  const [money, setMoney] = useState<{ year: number; entries: ApiResult<Entry[]>; bookings: ApiResult<Row[]> } | null>(null)
  const [notes, setNotes] = useState<ApiResult<Note[]> | null>(null)
  const [used, setUsed] = useState<{ kind: Kind; category: string }[]>([])
  const [section, setSection] = useState<Section>('expense'), [scope, setScope] = useState('all'), [type, setType] = useState('') // scope: a property id, '' = general; type: '' = every type
  const [cat, setCat] = useState(''), [find, setFind] = useState('')
  const [form, setForm] = useState<{ kind: Kind; start: Partial<Entry> } | null>(null)
  const uid = useId()

  const year = useRef(at.y); year.current = at.y
  const loadMoney = useCallback(async () => {
    const [entries, bookings, names] = await Promise.all([api<Entry[]>(`${BASE}/entries?year=${at.y}`), api<Row[]>(`/api/v1/admin/platform-bookings/report?year=${at.y}`), api<{ kind: Kind; category: string }[]>(`${BASE}/categories`)])
    if (year.current === at.y) setMoney({ year: at.y, entries, bookings })
    if (names.ok) setUsed(names.data)
  }, [at.y])
  const loadNotes = useCallback(async () => { setNotes(await api<Note[]>(`${BASE}/notes`)) }, [])
  useEffect(() => { if (notes?.ok) onDue(notes.data.filter(isDue).length) }, [notes, onDue])
  const setNoteList = (f: (l: Note[]) => Note[]) => setNotes(r => (r?.ok ? { ...r, data: f(r.data) } : r))
  useEffect(() => { loadMoney() }, [loadMoney])
  useEffect(() => { loadNotes() }, [loadNotes])

  const step = (n: number) => { const d = whole ? new Date(at.y + n, at.m, 1) : new Date(at.y, at.m + n, 1); setAt({ y: d.getFullYear(), m: d.getMonth() }) }
  const name = whole ? String(at.y) : new Date(at.y, at.m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const ready = money?.year === at.y ? money : null, bad = ready && (!ready.entries.ok ? ready.entries.error : !ready.bookings.ok ? ready.bookings.error : '')
  const inTime = (d: string) => whole || Number(d.slice(5, 7)) - 1 === at.m
  const rows = ready?.bookings.ok ? ready.bookings.data.filter(b => b.status === 'confirmed' && inTime(b.checkIn)) : []
  const fromBooking = (b: Row, kind: Kind, amount: number, details: string, mode: Entry['mode']) => ({ id: b.id, kind, propertyId: b.propertyId, propertyCode: b.propertyCode, propertyTitle: b.propertyTitle, amount, date: b.checkIn, category: kind === 'income' ? 'Booking' : 'Diesel', mode, details, booking: b })
  const lines: Line[] = [
    ...(ready?.entries.ok ? ready.entries.data.filter(e => inTime(e.date)).map(e => ({ ...e, entry: e })) : []),
    ...rows.filter(b => total(b) > 0).map(b => ({ ...fromBooking(b, 'income', total(b) - left(b), `${b.guestName}${b.kind === 'platform' ? `, ${b.source}` : ''}${b.noShowKept !== null ? ', no-show' : ''}`, ''), pending: left(b) })),
    ...rows.filter(b => b.diesel > 0).map(b => fromBooking(b, 'expense', b.diesel, `Stay of ${b.guestName}`, b.dieselMode as Entry['mode'])),
  ].sort((a, b) => b.date.localeCompare(a.date))

  const SK = stayTypesOf(content.stayTypes), known = new Set(content.properties.map(p => p.id))
  const noteList = notes?.ok ? notes.data : []
  const gone = Array.from(new Map([...lines, ...noteList].filter(x => x.propertyId && !known.has(x.propertyId)).map(x => [x.propertyId, x])).values())
  const places = [
    ...content.properties.map(p => ({ id: p.id, code: p.code ?? '', title: p.title.replace(/\s*[–—-]\s*a unit of basera stay.?s/i, ''), photo: p.coverImage || p.images?.[0] || '', kind: stayKind(p, content.stayTypes ?? null) as string })).sort((a, b) => a.code.localeCompare(b.code)),
    ...gone.map(x => ({ id: x.propertyId, code: x.propertyCode, title: `${x.propertyTitle} (deleted)`, photo: '', kind: '' })),
    { id: '', code: 'General', title: 'Not for one property', photo: '', kind: '' },
  ]
  const types = SK.list.map(k => ({ ...k, n: places.filter(p => p.kind === k.key).length })).filter(k => k.n)
  const place = places.find(p => p.id === scope), kind = place ? place.kind : types.some(k => k.key === type) ? type : ''
  const cards = places.filter(p => !kind || p.kind === kind), shown = new Set(place ? [place.id] : cards.map(p => p.id)), mine = lines.filter(l => shown.has(l.propertyId))
  const income = sum(mine, 'income'), expense = sum(mine, 'expense'), diesel = sum(mine, 'diesel'), profit = income - expense - diesel, pending = mine.reduce((t, l) => t + (l.pending ?? 0), 0)
  const words = find.trim().toLowerCase(), hit = (...v: string[]) => !words || v.join(' ').toLowerCase().includes(words)
  const bought = new Map<string, Item>() // newest first: the last price wins
  if (ready?.entries.ok) for (const e of ready.entries.data) for (const i of e.items) if (!bought.has(i.name.toLowerCase())) bought.set(i.name.toLowerCase(), i)
  const go = (s: Section) => { setSection(s); setCat(''); setFind('') }
  const choose = (id: string, k = '') => { setScope(id); setType(k); setCat(''); setFind(''); window.scrollTo({ top: 0 }) }

  const del = async (e: Entry) => {
    if (!(await ask({ title: `Delete this ${WORD[partOf(e)].one}${partOf(e) === 'diesel' ? ' entry' : ''}?`, rows: [[WORD[e.kind].what, e.category], ['Date', show(e.date)], ['Amount', rs(e.amount)]], text: 'This cannot be undone.', yes: 'Delete', no: 'Keep', danger: true }))) return
    const r = await api(`${BASE}/entries/${e.id}`, { method: 'DELETE' }); if (!r.ok) await tell('Not deleted', r.error); loadMoney()
  }
  const add = (part: Part) => setForm({ kind: part === 'income' ? 'income' : 'expense', start: { ...(part === 'diesel' && { category: DIESEL }), propertyId: place && known.has(place.id) ? place.id : '' } })

  /** "Groceries ₹5,000" … biggest first */
  const byCategory = (part: Part) => Array.from(mine.filter(l => partOf(l) === part && l.amount > 0).reduce((m, l) => m.set(l.category, (m.get(l.category) ?? 0) + l.amount), new Map<string, number>())).sort((a, b) => b[1] - a[1])
  const listOf = (part: Part) => {
    const cats = byCategory(part), on = cats.some(c => c[0] === cat) ? cat : '', all = mine.filter(l => partOf(l) === part), seen = all.filter(l => (!on || l.category === on) && hit(l.category, l.details, l.mode, l.entry?.paidTo ?? '', ...(l.entry?.items.map(i => i.name) ?? []), String(l.amount)))
    return (
      <section aria-label={WORD[part].many} className="rv-list">
        <div className="fn-bar"><h2>{WORD[part].many} in {name}</h2><input type="search" aria-label="Search" placeholder="Search" value={find} onChange={e => setFind(e.target.value)} /><button type="button" className="ab ab-primary" onClick={() => add(part)}>+ Add {WORD[part].one}</button></div>
        {cats.length > 1 && <div className="rv-tabs fn-cats" role="group" aria-label={WORD[part].what}>{[['', sum(all, part)] as [string, number], ...cats].map(([c, n]) => <button type="button" key={c || 'all'} aria-pressed={on === c} onClick={() => setCat(c)}>{c || 'All'} <b>{rs(n)}</b></button>)}</div>}
        {seen.length ? <Lines lines={seen} onJump={onJump} onEdit={e => setForm({ kind: e.kind, start: e })} onRepeat={({ id: _, ...e }) => setForm({ kind: e.kind, start: { ...e, date: localToday(), propertyId: !e.propertyId || known.has(e.propertyId) ? e.propertyId : '' } })} onDelete={del} /> : <p className="rv-no">{all.length ? 'Nothing found.' : part === 'expense' ? 'No expenses written down yet.' : part === 'diesel' ? 'No diesel written down yet.' : 'No revenue yet.'}</p>}
      </section>
    )
  }

  const dueN = noteList.filter(n => shown.has(n.propertyId) && isDue(n)).length
  const icon = (on: boolean, soft: string, v: string) => <i aria-hidden="true" style={{ background: on ? undefined : soft }}>{v || '•'}</i>
  const pill = (key: string, on: boolean, ic: React.ReactNode, label: string, go: () => void) => <button type="button" key={key} ref={on ? center : undefined} aria-pressed={on} onClick={go}>{ic}{label}</button>

  return (
    <div className="rv fn">
      <style>{RV_CSS + CSS}</style>
      <div className="rv-top">
        <div><h1>Notes & Finance</h1><p>Expenses, revenue and notes of each property. Only admins see this.</p></div>
        {!(place && section === 'notes') && <div className="rv-mon">
          <button type="button" className="ab" aria-pressed={whole} onClick={() => setWhole(!whole)}>{whole ? 'Show one month' : 'Whole year'}</button>
          <button type="button" className="ab rv-ar" aria-label={whole ? 'Year before' : 'Month before'} onClick={() => step(-1)}>‹</button><b aria-live="polite">{name}</b><button type="button" className="ab rv-ar" aria-label={whole ? 'Year after' : 'Month after'} onClick={() => step(1)}>›</button>
        </div>}
      </div>

      <div className="rv-pick">
        <div className="rv-tabs" role="group" aria-label="Choose property type">
          {pill('all', scope === 'all' && !kind, icon(scope === 'all' && !kind, '#f3efe7', '▦'), 'All properties', () => choose('all'))}
          {types.map(k => pill(k.key, kind === k.key, icon(kind === k.key, k.soft, k.icon), `${k.label} (${k.n})`, () => choose('all', k.key)))}
          {pill('general', scope === '', icon(scope === '', '#f3efe7', '•'), 'General', () => choose(''))}
        </div>
        {kind && <div className="rv-tabs sub" role="group" aria-label="Choose property" style={{ background: SK.get(kind).soft, borderLeftColor: SK.get(kind).color }}>
          {pill('all', !place, icon(!place, '#fff', '▦'), `All ${SK.get(kind).label.toLowerCase()}`, () => choose('all', kind))}
          {cards.map(p => pill(p.id, place === p, <i aria-hidden="true" style={{ background: `#eee6d8 center/cover${p.photo ? ` url("${p.photo}")` : ''}` }} />, `${p.code} ${p.title}`.trim(), () => choose(p.id)))}
        </div>}
      </div>

      {!(place && section === 'notes') && ready && !bad && <section aria-label="Total" className="rv-tiles">
        <Tile label="Revenue received" value={rs(income)} sub={pending ? <Badge text={`${rs(pending)} more pending`} tone="amber" /> : 'Bookings and other income'} />
        <Tile label="Expenses" value={rs(expense)} sub={byCategory('expense')[0] ? `Most: ${byCategory('expense')[0][0]}` : 'Nothing yet'} />
        <Tile label="Diesel" value={rs(diesel)} sub="Not in the expenses" />
        <Tile label={profit < 0 ? 'Loss' : 'Profit'} value={<span className={profit < 0 ? 'due' : 'fn-plus'}>{rs(Math.abs(profit))}</span>} sub="After expenses and diesel" />
      </section>}

      {place && <div className="fn-sec" role="group" aria-label="Section">
        {([['expense', 'Expenses'], ['diesel', 'Diesel'], ['income', 'Revenue'], ['notes', `Notes${dueN ? ` (${dueN} due)` : ''}`]] as [Section, string][]).map(([k, l]) => <button type="button" key={k} aria-pressed={section === k} onClick={() => go(k)}>{l}</button>)}
      </div>}

      {place && section === 'notes' ? (!notes ? <Skeleton /> : !notes.ok ? <p role="alert" className="rv-err">{notes.error} <button type="button" className="ab" onClick={loadNotes}>Try again</button></p> : (
        <NotesPad notes={noteList} propertyId={place.id} content={content} onMove={id => setScope(id)}
          onNote={n => setNoteList(l => [n, ...l.filter(x => x.id !== n.id)])} onGone={id => setNoteList(l => l.filter(x => x.id !== id))} />
      )) : !ready ? <Skeleton /> : bad ? <p role="alert" className="rv-err">{bad} <button type="button" className="ab" onClick={loadMoney}>Try again</button></p>
        : place && section !== 'notes' ? listOf(section)
        : (
          <section aria-labelledby={uid + 'p'}><h2 id={uid + 'p'}>Each property in {name}</h2>
            <div className="rv-cards">{cards.map(p => {
              const l = lines.filter(x => x.propertyId === p.id), a = sum(l, 'income'), b = sum(l, 'expense'), c = sum(l, 'diesel'), left = a - b - c, open = noteList.filter(n => n.propertyId === p.id && !n.doneAt), due = open.filter(isDue).length, color = p.kind ? SK.get(p.kind).color : '#6b5e4b'
              return <button type="button" key={p.id || 'general'} className="rv-card" style={{ borderTopColor: color }} onClick={() => choose(p.id)}>
                <span className="rv-head"><span className="rv-tag" style={{ background: color }}>{p.code}</span><b>{p.title}</b><span className="rv-go">Details →</span></span>
                <span className="rv-nums fn-nums"><span><b>{rs(a)}</b>revenue received</span><span><b>{rs(b)}</b>expenses</span><span><b>{rs(c)}</b>diesel</span><span><b className={left < 0 ? 'due' : 'fn-plus'}>{rs(Math.abs(left))}</b>{left < 0 ? 'loss' : 'profit'}</span><span><b>{notes?.ok ? open.length : '–'}</b>{open.length === 1 ? 'open note' : 'open notes'}{due > 0 && <Badge text={`${due} due`} tone="red" />}</span></span>
              </button>
            })}</div>
          </section>
        )}

      {form && <EntryForm key={form.start.id ?? form.kind} kind={form.kind} start={form.start} content={content} bought={bought} used={used.filter(u => u.kind === form.kind).map(u => u.category)} onClose={() => setForm(null)}
        onSaved={e => { setForm(null); const [y, m] = e.date.split('-').map(Number); if (y !== at.y || (!whole && m - 1 !== at.m)) setAt({ y, m: m - 1 }); setScope(e.propertyId); setSection(partOf(e)); setCat(''); setFind(''); if (y === at.y) loadMoney() }} />}
    </div>
  )
}

const CSS = `
.fn .fn-plus{color:#1f5f35}.fn .rv-nums .fn-plus{color:#1f5f35}
.fn-sec{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;background:#ebe4d8;margin-bottom:-8px}
.fn-sec button{min-height:44px;padding:4px 6px;border:0;background:none;color:#4b4234;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.fn-sec button[aria-pressed=true]{background:#fff;color:#1f3d2b;box-shadow:0 1px 4px rgba(60,45,20,.18)}
.fn-sec button:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.fn-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:14px}
.fn-bar h2{flex:1 1 220px;margin:0!important}
.fn-bar input{width:190px;height:38px;padding:0 12px;border:1px solid #d9cdb8;background:#fff;font:inherit;font-size:15px;box-sizing:border-box}
.fn .fn-cats button{padding:6px 12px;gap:6px}
.fn .rv-list li{grid-template-columns:minmax(0,1.8fr) minmax(0,1fr) 110px 240px}
.fn .rv-list li:first-child{border-top:0}
.fn-what{display:grid;gap:2px;justify-items:start;min-width:0;overflow-wrap:anywhere}
.fn-what>span{font-size:14px;color:#5f5546}
.fn-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:14px;color:#5f5546}
.fn-amt{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fn-amt.income{color:#1f5f35}.fn-amt.expense{color:#a3352a}
.fn-act{display:flex;justify-content:flex-end;gap:8px}
.fn-act .ab{height:36px;padding:0 12px}
.fn-act small{font-size:13px;color:#6b5e4b}
.fn .fn-nums{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 12px}
.fn .fn-nums>span>span{margin-left:8px}
.fn .rv-nums .due{color:#a3352a}
.fn h3{margin:16px 0 2px!important;padding:0!important;font-size:14px!important;color:#6b5e4b!important}.fn h3::before{content:none!important}
.fn summary{margin-top:16px;padding:8px 0;font-weight:600;color:#1f3d2b;cursor:pointer}
.fn-list summary{display:inline-block;margin:2px 0 0!important;padding:2px 0!important;font-size:14px;font-weight:500!important;text-decoration:underline}
.fn-list table{border-collapse:collapse;margin:4px 0;font-size:14px;font-variant-numeric:tabular-nums}
.fn-list td{padding:3px 18px 3px 0;vertical-align:top;overflow-wrap:anywhere}.fn-list td:nth-child(n+2){text-align:right;white-space:nowrap;color:#5f5546}.fn-list td:last-child{color:#2b2b2b;padding-right:0}
.fn-items{padding:14px;background:#f7f2e8;border-radius:10px}
.fn-im{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-bottom:12px}
.fn-im>div{display:flex;padding:3px;margin-right:auto;background:#e9dfcc}.fn-im button{min-height:38px;padding:0 13px;border:0;background:none;font:inherit;font-size:14px;font-weight:600;color:#4b4234;cursor:pointer}
.fn-im button[aria-pressed=true]{background:#fff;color:#1f3d2b;box-shadow:0 1px 3px rgba(60,45,20,.2)}
.pfd .fn-im label{margin:0;font-weight:500}.pfd .fn-im input{width:96px}
.fn-hint,.fn-bad{margin:6px 0;font-size:13px;color:#6b5e4b}.fn-bad{color:#a3352a;font-weight:600;overflow-wrap:anywhere}
.fn-prev{width:100%;margin:8px 0;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.fn-prev td{padding:5px 0;border-top:1px solid #e4dccf;overflow-wrap:anywhere}.fn-prev td:nth-child(n+2){padding-left:12px;text-align:right;white-space:nowrap}.fn-prev td:nth-child(2){color:#6b5e4b}
.fn-rest{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;padding:10px 12px;background:#fbe7c6;color:#6d4610;font-size:14px}.fn-rest>span{flex:1 1 100%}
.fn-ih,.fn-ir{display:grid;grid-template-columns:minmax(0,1fr) 74px 104px 84px 36px;gap:8px;align-items:center}
.fn-ih{margin-bottom:6px;font-size:13px;font-weight:600;color:#3f3526}.fn-ih span:last-child{text-align:right}
.fn-ir{margin-bottom:8px}.fn-ir b{text-align:right;font-size:14.5px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.fn-ix{width:36px;height:44px;border:0;background:none;color:#a3352a;font-size:15px;cursor:pointer}
.fn-if{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}.fn-if>span{margin-left:auto;font-size:15px}.fn-if>span b{margin-left:6px;font-size:19px;color:#1f3d2b}
.fn-link{padding:8px 0;border:0;background:none;font:inherit;font-size:14px;color:#1f5f35;text-decoration:underline;cursor:pointer;text-align:left}
.pfd .fn-ta{width:100%;padding:10px 12px;border:1px solid #cfc4b0;border-radius:10px;font:inherit;font-size:16px;background:#fffdf9;color:inherit;resize:vertical}
.pfd .fn-ta:focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
@media (max-width:760px){
  .fn-sec button{font-size:14px}
  .fn-list summary{padding:12px 0!important}
  .fn .rv-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
  .fn-bar input{flex:1 1 100%;order:3;font-size:16px;height:42px}
  .fn-bar h2{flex-basis:100%}
  .fn .rv-list li{grid-template-columns:minmax(0,1fr) auto;gap:6px 12px}
  .fn-what{grid-column:1;grid-row:1}.fn-amt{grid-column:2;grid-row:1}.fn-meta{grid-column:1;grid-row:2}
  .fn-act{grid-column:1/-1;grid-row:3;justify-content:flex-start}
  .fn-im>div{width:100%}.fn-im>div button{flex:1}.pfd .fn-im input{flex:1}
  .fn-items{padding:10px}.fn-ih{display:flex;gap:0}.fn-ih span:last-child{display:none}.fn-ih span:nth-child(2)::before,.fn-ih span:nth-child(3)::before{content:',\\00a0'}
  .fn-ir{grid-template-columns:60px minmax(0,1fr) auto 36px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid #e4dccf}.fn-ir>input:first-child{grid-column:1/-1}
    }
`
