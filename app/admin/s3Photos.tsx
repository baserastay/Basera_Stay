'use client'
// Photos in the admin panel, from this device or from S3:
//   uploadInBackground(...)          → lists of photos: the files are sent while the admin goes on working (any page,
//                                      more photos can be added meanwhile). <UploadTiles/> and <UploadStatus/> show them
//   await uploadPhoto(file, {...})   → the address of one photo (cover, logo…)
//   A photo that is already in S3 is not uploaded again: the admin is asked whether to use the one that is there.
//   One that only looks the same (another size, a WhatsApp copy…) can also be uploaded as a new photo
//   await pickFromS3({...})          → addresses of the photos chosen in the "Choose from S3" window
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { img as small } from '@/lib/img'
import { isViewer } from '@/lib/viewer'
import { tell } from './askDialog'

export type PhotoTarget = {
  /** id of the property the photos belong to; none = photos of the website itself (slides, logos…) */
  property?: string
  /** its name/code, so a property that is not saved yet still gets its own named folder */
  meta?: { name?: string; code?: string }
  /** photos already in the list being edited */
  have?: string[]
}
type Item = {
  bucket: string; key: string; name: string; folder: string; place: string; size: number; date: string
  kind: 'image' | 'video' | 'unsupported'; mine: boolean; byHand: boolean; url?: string; preview: string; problem?: string
}
type Sent = { name: string; url?: string; repeated?: boolean; duplicate?: Item; alike?: boolean }

const PAGE = 48
const idOf = (i: Item) => `${i.bucket}/${i.key}`
const uniq = (a: string[]) => a.filter((x, i) => x && a.indexOf(x) === i)
const n = (count: number, one = 'photo') => `${count} ${one}${count === 1 ? '' : 's'}`
const mb = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
const OFFLINE = 'The server could not be reached. Is it running?'
const problemOf = (status: number, d: { error?: string }) => (status === 401 ? 'Your admin session expired. Please log in again. Your unsaved edits are kept.'
  : d.error || (status === 413 ? 'This file is too large (max 200 MB).' : 'Something went wrong. Please try again.'))

// ---- the server -----------------------------------------------------------------------------------------------

/** Makes one photo in S3 this property's */
async function take(i: Item, t: PhotoTarget): Promise<string> {
  if (isViewer()) { // preview only: nothing is stored
    if (i.url) return i.url
    const r = await fetch(i.preview)
    if (!r.ok) throw new Error('This photo has no preview.')
    return `${URL.createObjectURL(await r.blob())}#${encodeURIComponent(i.name)}`
  }
  let r: Response
  try {
    r = await fetch('/api/media/use', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucket: i.bucket, key: i.key, property: t.property, propertyName: t.meta?.name?.slice(0, 200), propertyCode: t.meta?.code?.slice(0, 20) }) })
  } catch { throw new Error(OFFLINE) }
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.url) throw Object.assign(new Error(problemOf(r.status, d)), { stop: r.status === 401 || r.status === 429 })
  return d.url
}

/** One after the other: a big photo takes the server a second or two, and one that fails does not stop the rest */
async function takeAll(items: Item[], t: PhotoTarget, onStep: (done: number) => void, stopped: () => boolean) {
  const urls = new Map<string, string>(), failed: [string, string][] = []
  for (let k = 0; k < items.length; k++) {
    const i = items[k]
    if (stopped()) break
    onStep(k)
    try { urls.set(idOf(i), await take(i, t)) }
    catch (e) { failed.push([i.name, (e as Error).message]); if ((e as { stop?: boolean }).stop) break }
  }
  return { urls, failed }
}
const tellFailed = (failed: [string, string][]) => tell(`${n(failed.length)} could not be added`, failed.length > 5 ? `…and ${failed.length - 5} more.` : undefined, failed.slice(0, 5))

/** Sends one file. A connection that broke is tried once more: a photo that did arrive is recognised, not stored twice */
async function send(f: File, t: PhotoTarget, anyway = false, again = false): Promise<Sent> {
  const fd = new FormData()
  if (t.property) fd.append('property', t.property)
  if (t.property && t.meta?.name) fd.append('propertyName', t.meta.name)
  if (t.property && t.meta?.code) fd.append('propertyCode', t.meta.code)
  if (anyway) fd.append('anyway', '1')
  fd.append('files', f)
  let r: Response | undefined
  try { r = await fetch('/api/upload', { method: 'POST', body: fd, signal: AbortSignal.timeout(10 * 60_000) }) } catch {}
  if ((!r || r.status >= 500) && !again) { await new Promise(x => setTimeout(x, 1500)); return send(f, t, anyway, true) }
  if (!r) throw Object.assign(new Error(OFFLINE), { stop: true })
  const d: { urls?: string[]; files?: Sent[]; error?: string } = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(problemOf(r.status, d)), { stop: r.status === 401 || r.status === 429 })
  const one = d.files?.[0] ?? { name: f.name, url: d.urls?.[0] }
  return again && !one.alike && one.duplicate?.mine && one.duplicate.url ? { name: f.name, url: one.duplicate.url } : one
}

const blobOf = (f: File) => `${URL.createObjectURL(f)}#${encodeURIComponent(f.name)}` // a Viewer's preview: the file stays in this browser

/** One photo for a place that holds one (cover, logo…). '' = nothing to use */
export async function uploadPhoto(file: File, t: PhotoTarget = {}): Promise<string> {
  if (isViewer()) return blobOf(file)
  return whileBusy(async () => {
    for (let anyway = false; ; anyway = true) {
      let one: Sent
      try { one = await send(file, t, anyway) } catch (e) { await tell('Upload failed', (e as Error).message); return '' }
      if (!one.duplicate) return one.url ?? ''
      const i = one.duplicate, pic = one.alike ? URL.createObjectURL(file) : ''
      const r = await open<Map<string, string> | 'new'>(done => <Exists i={i} pic={pic} target={t} onDone={done} />)
      if (pic) URL.revokeObjectURL(pic)
      if (r !== 'new') return r.get(idOf(i)) ?? ''
    }
  })
}

// ---- uploads in the background --------------------------------------------------------------------------------
// Kept outside the page's components: opening another property or tab does not stop them.

type Job = { id: number; list: string; file: File; pic: string; state: 'waiting' | 'sending' | 'ready' | 'exists' | 'taking' | 'failed'; url?: string; item?: Item; error?: string; alike?: boolean /* the item only looks the same */; anyway?: boolean }
/** Where the photos of a list go. add() must work on the newest content: the page may show something else by then */
export type PhotoList = PhotoTarget & { id: string; title?: string; add: (urls: string[]) => void }

let jobs: Job[] = [], lastId = 0, single = 0
let round = { of: 0, done: 0 } // since nothing was running
const lists = new Map<string, PhotoList>(), here = new Map<string, number>() // how many photos were in the list already
const inView = new Map<string, number>() // lists on the screen: they show their own photos
const listeners = new Set<() => void>(), idle = new Set<() => void>()
const active = (j: Job) => j.state === 'waiting' || j.state === 'sending' || j.state === 'taking'
const running = () => single > 0 || jobs.some(active)
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
function change(next: Job[] = jobs) {
  for (const j of jobs) if (j.pic && !next.some(x => x.id === j.id)) setTimeout(() => URL.revokeObjectURL(j.pic), 3000)
  jobs = [...next]
  listeners.forEach(f => f())
  if (!running()) { idle.forEach(f => f()); idle.clear() }
}
const patch = (ids: number[], p: Partial<Job>) => change(jobs.map(j => (ids.includes(j.id) ? { ...j, ...p } : j)))
async function whileBusy<T>(fn: () => Promise<T>): Promise<T> { single++; change(); try { return await fn() } finally { single--; change() } }

export const useUploads = (list?: string) => { const all = useSyncExternalStore(subscribe, () => jobs, () => jobs); return list === undefined ? all : all.filter(j => j.list === list) }
export const uploadsRunning = (list?: string) => (list === undefined ? running() : jobs.some(j => j.list === list && active(j)))
/** Resolves when nothing is being sent any more (what failed or waits for an answer does not count) */
export const uploadsDone = () => (running() ? new Promise<void>(f => idle.add(f)) : Promise.resolve())
/** Forgets the photos of these lists that are not in the page yet ('' = all) */
export const dropUploads = (start = '') => change(jobs.filter(j => !j.list.startsWith(start)))

export function uploadInBackground(files: FileList | File[] | null, to: PhotoList) {
  const chosen = Array.from(files ?? [])
  if (!chosen.length) return
  if (isViewer()) return to.add(chosen.map(blobOf))
  lists.set(to.id, to); here.delete(to.id)
  if (!running()) round = { of: 0, done: 0 }
  round.of += chosen.length
  change([...jobs, ...chosen.map((file): Job => ({ id: ++lastId, list: to.id, file, pic: file.type.startsWith('image/') ? URL.createObjectURL(file) : '', state: 'waiting' }))])
  pump()
}

/** Two at a time, in the order they were chosen */
function pump() {
  while (jobs.filter(j => j.state === 'sending').length < 2) {
    const j = jobs.find(x => x.state === 'waiting')
    if (!j) return
    patch([j.id], { state: 'sending' })
    void send(j.file, lists.get(j.list) ?? {}, j.anyway).then(
      r => settle(j, r.duplicate ? { state: 'exists', item: r.duplicate, alike: r.alike } : r.url ? { state: 'ready', url: r.url } : { state: 'failed', error: 'Something went wrong. Please try again.' }),
      e => {
        settle(j, { state: 'failed', error: (e as Error).message })
        // logged out, no connection…: the others would fail the same way
        if ((e as { stop?: boolean }).stop) { const rest = jobs.filter(x => x.state === 'waiting').map(x => x.id); round.done += rest.length; patch(rest, { state: 'failed', error: (e as Error).message }) }
      }).then(pump)
  }
}

const justAdded = new Map<string, Set<string>>() // list → photos added in this round (the same photo chosen twice finds the first)
function settle(j: Job, p: Partial<Job>) {
  if (!jobs.some(x => x.id === j.id)) return // removed meanwhile
  round.done++
  patch([j.id], p)
  // into the page in the order they were chosen: a photo waits for the ones before it
  const to = lists.get(j.list), mine = jobs.filter(x => x.list === j.list), end = mine.findIndex(x => x.state === 'waiting' || x.state === 'sending')
  const ready = (end < 0 ? mine : mine.slice(0, end)).filter(x => x.state === 'ready')
  const added = justAdded.get(j.list) ?? new Set<string>(); justAdded.set(j.list, added)
  if (ready.length) { const urls = ready.map(x => x.url!); urls.forEach(u => added.add(u)); to?.add(uniq(urls)) }
  const again = new Set([...Array.from(added), ...jobs.filter(x => x.list === j.list && x.state === 'ready').map(x => x.url!)])
  const twice = jobs.filter(x => x.list === j.list && x.state === 'exists' && !x.alike && x.item?.url && again.has(x.item.url))
  const known = jobs.filter(x => x.list === j.list && x.state === 'exists' && !x.alike && x.item?.url && !again.has(x.item.url) && to?.have?.includes(x.item.url))
  if (known.length) here.set(j.list, (here.get(j.list) ?? 0) + known.length)
  const out = [...ready, ...twice, ...known]
  if (end < 0) justAdded.delete(j.list)
  change(jobs.filter(x => !out.includes(x)))
}
const retry = (ids: number[]) => { if (!running()) round = { of: 0, done: 0 }; round.of += ids.length; patch(ids, { state: 'waiting', error: undefined }); pump() }
const remove = (ids: number[]) => { const gone = jobs.filter(j => ids.includes(j.id)); round.of -= gone.filter(j => j.state === 'waiting' || j.state === 'sending').length; change(jobs.filter(j => !ids.includes(j.id))) }

/** "Upload as new": it only looks like the one in S3 */
const uploadAnyway = (ids: number[]) => { change(jobs.map(j => (ids.includes(j.id) ? { ...j, anyway: true, alike: false, item: undefined } : j))); retry(ids) }
/** "Use it": the photos that are in S3 already, for these lists */
async function takeExisting(found: Job[]) {
  patch(found.map(j => j.id), { state: 'taking' })
  for (const j of found) {
    const to = lists.get(j.list)
    if (!to || !jobs.some(x => x.id === j.id)) continue
    try { const url = await take(j.item!, to); if (jobs.some(x => x.id === j.id)) { to.add([url]); change(jobs.filter(x => x.id !== j.id)) } }
    catch (e) { patch([j.id], { state: 'failed', error: (e as Error).message }) }
  }
}

/** A list on the screen: keeps what it holds up to date and shows its photos that are on their way */
export function useUploadList(to: PhotoList) {
  if (lists.has(to.id)) lists.set(to.id, to)
  useEffect(() => { inView.set(to.id, (inView.get(to.id) ?? 0) + 1); listeners.forEach(f => f()); return () => { inView.set(to.id, (inView.get(to.id) ?? 1) - 1); setTimeout(() => listeners.forEach(f => f())) } }, [to.id])
  return useUploads(to.id)
}

/** The photos of a list that are on their way: inside its grid */
export function UploadTiles({ list }: { list: string }) {
  const mine = useUploads(list)
  return <>{mine.map(j => (
    <div key={j.id} className={`upj ${j.state}`} role="group" aria-label={`${j.file.name}: ${j.state === 'failed' ? 'not uploaded' : j.state === 'exists' ? (j.alike ? 'looks like a photo in S3' : 'already in S3') : 'uploading'}`}>
      <style dangerouslySetInnerHTML={{ __html: JOB_CSS }} />
      <span className="upj-pic">{j.pic ? <img src={j.pic} alt="" loading="lazy" decoding="async" /> : <b>▶ Video</b>}{active(j) && j.state !== 'waiting' && <i aria-hidden="true" />}</span>
      <span className="upj-t" title={j.error}>{j.state === 'waiting' ? 'Waiting…' : j.state === 'sending' ? 'Uploading…' : j.state === 'taking' ? 'Adding…' : j.state === 'ready' ? 'Uploaded' : j.state === 'exists' ? (j.alike ? 'Looks the same as one in S3' : 'Already in S3') : j.error}</span>
      {!active(j) && j.state !== 'ready' && <span className="upj-b">
        {j.state === 'failed' ? <button type="button" onClick={() => retry([j.id])}>Try again</button> : <button type="button" onClick={() => void takeExisting([j])}>Use it</button>}
        <button type="button" aria-label={`Remove ${j.file.name}`} onClick={() => remove([j.id])}>✕</button></span>}
      {j.state === 'waiting' && <span className="upj-b"><button type="button" aria-label={`Do not upload ${j.file.name}`} onClick={() => remove([j.id])}>✕</button></span>}
    </div>
  ))}</>
}

function Answer({ mine }: { mine: Job[] }) {
  const found = mine.filter(j => j.state === 'exists' && !j.alike), alike = mine.filter(j => j.state === 'exists' && j.alike), failed = mine.filter(j => j.state === 'failed')
  return <>
    {found.length > 0 && <div className="upn" role="status"><b>{found.length === 1 ? 'This photo already exists in S3.' : `${n(found.length)} already exist in S3.`}</b> Not uploaded again. Use {found.length === 1 ? 'the one that is' : 'the ones that are'} there?
      <span><button type="button" className="go" onClick={() => void takeExisting(found)}>{found.length === 1 ? 'Use it from S3' : `Use all ${found.length} from S3`}</button><button type="button" onClick={() => remove(found.map(j => j.id))}>{found.length === 1 ? 'Don’t use it' : 'Don’t use them'}</button></span></div>}
    {alike.length > 0 && <div className="upn ask" role="status"><b>{alike.length === 1 ? 'This photo looks the same as one in S3.' : `${n(alike.length)} look the same as photos in S3.`}</b> Perhaps another size or quality. Not uploaded yet.
      <ul>{alike.map(j => <li key={j.id}><figure>{j.pic && <img src={j.pic} alt="" />}<figcaption>Yours · {mb(j.file.size)}</figcaption></figure><figure><Thumb i={j.item!} /><figcaption>In S3 · {j.item!.place}</figcaption></figure>
        {alike.length > 1 && <span><button type="button" onClick={() => void takeExisting([j])}>Use the S3 one</button><button type="button" onClick={() => uploadAnyway([j.id])}>Upload mine</button></span>}</li>)}</ul>
      <span><button type="button" className="go" onClick={() => void takeExisting(alike)}>{alike.length === 1 ? 'Use the one in S3' : 'Use all from S3'}</button><button type="button" onClick={() => uploadAnyway(alike.map(j => j.id))}>{alike.length === 1 ? 'Upload mine as a new photo' : 'Upload all as new photos'}</button><button type="button" onClick={() => remove(alike.map(j => j.id))}>{alike.length === 1 ? 'Don’t add it' : 'Don’t add them'}</button></span></div>}
    {failed.length > 0 && <div className="upn bad" role="alert"><b>{n(failed.length)} not added.</b> {uniq(failed.map(j => j.error ?? '')).length === 1 ? failed[0].error : ''}
      <span><button type="button" onClick={() => retry(failed.map(j => j.id))}>Try again</button><button type="button" onClick={() => remove(failed.map(j => j.id))}>Remove</button></span></div>}
  </>
}

/** Under a list: what the admin should know or answer */
export function UploadNotes({ list }: { list: string }) {
  const mine = useUploads(list), known = here.get(list) ?? 0, busy = mine.filter(active).length
  if (!mine.length && !known) return null
  return <div className="upns"><style dangerouslySetInnerHTML={{ __html: JOB_CSS }} />
    {busy > 0 && <p role="status">{n(busy)} uploading. You can go on working and add more.</p>}
    <Answer mine={mine} />
    {known > 0 && <p role="status">{n(known)} you chose {known === 1 ? 'is' : 'are'} already in this list and {known === 1 ? 'was' : 'were'} not added twice.</p>}
  </div>
}

/** In a corner on every admin page: how far the uploads are, and answers needed for a list that is not on the screen */
export function UploadStatus() {
  const all = useUploads(), busy = all.some(active)
  const away = uniq(all.filter(j => !active(j) && j.state !== 'ready' && !inView.get(j.list)).map(j => j.list))
  useEffect(() => { // closing or refreshing the page would stop them
    if (!busy) return
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay)
  }, [busy])
  if (!busy && !away.length) return null
  return <aside className="ups" aria-label="Uploads"><style dangerouslySetInnerHTML={{ __html: JOB_CSS }} />
    {busy && <><b role="status">Uploading {Math.min(round.done + 1, round.of)} of {round.of}…</b><progress max={round.of} value={round.done} aria-label="Uploaded" /></>}
    {away.map(l => <div key={l}><small>{lists.get(l)?.title}</small><Answer mine={all.filter(j => j.list === l)} /></div>)}
  </aside>
}

/** The "Choose from S3" window */
export const pickFromS3 = (o: PhotoTarget & { multiple?: boolean; video?: boolean }): Promise<string[]> => open<string[]>(done => <Picker {...o} onDone={done} />)

// ---- windows --------------------------------------------------------------------------------------------------

function open<T>(show: (done: (v: T) => void) => React.ReactNode): Promise<T> {
  return new Promise(resolve => {
    const host = document.body.appendChild(document.createElement('div'))
    const back = document.activeElement as HTMLElement | null
    const root = createRoot(host)
    let over = false
    root.render(show(v => {
      if (over) return
      over = true
      setTimeout(() => { root.unmount(); host.remove(); back?.focus?.({ preventScroll: true }); resolve(v) })
    }))
  })
}

function Window({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); d?.querySelector<HTMLElement>('[data-first]')?.focus() }, [])
  return (
    <dialog ref={box} className={'s3p' + (wide ? ' wide' : '')} aria-labelledby={id} onKeyDown={e => e.stopPropagation() /* Esc must not also close what is behind */}
      onCancel={e => { e.preventDefault(); onClose() }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="s3p-in">
        <div className="s3p-head"><h2 id={id}>{title}</h2><button type="button" className="s3p-x" aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </dialog>
  )
}

function Thumb({ i }: { i: Item }) {
  const [bad, setBad] = useState(false)
  if (i.kind !== 'image' || bad) return <span className="s3p-none">{i.kind === 'video' ? '▶ Video' : i.kind === 'unsupported' ? i.name.split('.').pop()?.toUpperCase() : 'No preview'}</span>
  return <img src={i.url ? small(i.url, 256) : i.preview} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />
}

function Card({ i, on, off, note, radio, onChange }: { i: Item; on: boolean; off?: boolean; note?: string; radio?: string; onChange: () => void }) {
  return (
    <label className={'s3p-card' + (on ? ' on' : '') + (off ? ' off' : '')} title={note || i.name}>
      <input type={radio ? 'radio' : 'checkbox'} name={radio} checked={on} disabled={off} onChange={onChange} aria-label={`${i.name}, ${i.place}${note ? `, ${note}` : ''}`} />
      <span className="s3p-pic"><Thumb i={i} /></span>
      <b>{i.name}</b>
      <small>{note || `${i.place} · ${mb(i.size)}`}</small>
    </label>
  )
}

/** After the upload of one photo: it is in S3 already, or (pic = the chosen one) one that looks the same is */
function Exists({ i, pic, target, onDone }: { i: Item; pic?: string; target: PhotoTarget; onDone: (v: Map<string, string> | 'new') => void }) {
  const [busy, setBusy] = useState(false)
  const use = async () => {
    if (busy) return
    setBusy(true)
    const { urls, failed } = await takeAll([i], target, () => {}, () => false)
    if (failed.length) await tellFailed(failed)
    onDone(urls)
  }
  const close = () => { if (!busy) onDone(new Map()) }
  return (
    <Window title={pic ? 'This photo looks the same as one in S3' : 'This photo already exists in S3'} onClose={close}>
      <p className="s3p-text">{pic ? 'Perhaps another size or quality of the same photo. It was not uploaded yet. Which one do you want to use?' : 'It was not uploaded again. Do you want to use the one that is already there?'}</p>
      <div className="s3p-grid">{pic && <div className="s3p-card"><span className="s3p-pic"><img src={pic} alt="" /></span><b>Your photo</b><small>Not uploaded yet</small></div>}<Card i={i} on off={busy} note={i.problem} onChange={() => {}} /></div>
      <div className="s3p-foot">
        <button type="button" disabled={busy} onClick={close}>{pic ? 'Cancel' : 'Don’t use it'}</button>
        {pic && <button type="button" disabled={busy} onClick={() => onDone('new')}>Upload mine as a new photo</button>}
        <button type="button" className="go" data-first disabled={busy || !!i.problem} onClick={use}>{busy ? 'Adding…' : pic ? 'Use the one in S3' : 'Use it from S3'}</button>
      </div>
    </Window>
  )
}

function Picker({ property, meta, have = [], multiple, video, onDone }: PhotoTarget & { multiple?: boolean; video?: boolean; onDone: (v: string[]) => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [total, setTotal] = useState(0)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<'mine' | 'hand' | 'all'>('all')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [on, setOn] = useState<string[]>([]) // in the order they were ticked: that is the order they are added
  const [step, setStep] = useState(-1)
  const stop = useRef(false), closed = useRef(false)
  const group = useId()
  const busy = step >= 0
  const word = video ? 'video' : 'photo'

  const load = async () => {
    setErr(''); setItems(null)
    try {
      const r = await fetch(`/api/media${property ? `?property=${encodeURIComponent(property)}` : ''}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (closed.current) return
      if (r.status === 404 || d.enabled === false) return setErr('S3 is not set up on this server, so there is nothing to choose from. It works on the live website.')
      if (!r.ok) return setErr(problemOf(r.status, d))
      const list = (d.items as Item[]).filter(i => (video ? i.kind === 'video' : i.kind !== 'video'))
      setItems(list); setTotal(d.total)
      setOn(o => o.filter(x => list.some(i => idOf(i) === x))) // gone since: no longer chosen
      setTab(t => (t === 'all' && property && list.some(i => i.mine) ? 'mine' : t))
    } catch { if (!closed.current) setErr(OFFLINE) }
  }
  useEffect(() => { closed.current = false; void load(); return () => { closed.current = true } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (items ?? []).filter(i => (tab === 'all' || (tab === 'mine' ? i.mine : i.byHand)) && words.every(w => `${i.name} ${i.folder} ${i.place}`.toLowerCase().includes(w)))
  }, [items, tab, q])
  const show = (t: typeof tab) => { setTab(t); setShown(PAGE) }
  const tick = (id: string) => setOn(o => (!multiple ? [id] : o.includes(id) ? o.filter(x => x !== id) : [...o, id]))
  const usable = (i: Item) => !i.problem && !(i.url && have.includes(i.url))
  const visible = list.slice(0, shown).filter(usable).map(idOf)
  const allOn = visible.length > 0 && visible.every(x => on.includes(x))

  const add = async () => {
    const chosen = on.map(x => items?.find(i => idOf(i) === x)).filter((i): i is Item => !!i)
    if (busy || !chosen.length) return
    setStep(0)
    const { urls, failed } = await takeAll(chosen, { property, meta }, setStep, () => stop.current)
    if (failed.length) await tellFailed(failed)
    const got = uniq(chosen.map(i => urls.get(idOf(i)) ?? ''))
    const fresh = got.filter(u => !have.includes(u))
    if (multiple && got.length > fresh.length) await tell('Already here', `${n(got.length - fresh.length, word)} you chose ${got.length - fresh.length === 1 ? 'is' : 'are'} already in this list and ${got.length - fresh.length === 1 ? 'was' : 'were'} not added twice.`)
    if (!got.length && failed.length) { setStep(-1); stop.current = false; void load(); return } // nothing worked: stay open with a fresh list
    onDone(multiple ? fresh : got)
  }
  const close = () => { if (busy) stop.current = true; else onDone([]) }
  const count = (t: typeof tab) => (items ?? []).filter(i => t === 'all' || (t === 'mine' ? i.mine : i.byHand)).length

  return (
    <Window title={`Choose ${multiple ? word + 's' : 'a ' + word} from S3`} onClose={close} wide>
      <div className="s3p-bar">
        <div className="s3p-tabs" role="group" aria-label="Which photos">
          {([...(property ? [['mine', 'This property']] : []), ['hand', 'Added by hand in S3'], ['all', 'Everything']] as [typeof tab, string][]).map(([t, name]) =>
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => show(t)}>{name}{items ? ` (${count(t)})` : ''}</button>)}
        </div>
        <input type="search" data-first value={q} placeholder="Search name or folder" aria-label="Search name or folder" onChange={e => { setQ(e.target.value); setShown(PAGE) }} />
        <button type="button" onClick={load} disabled={busy || (!items && !err)}>Refresh</button>
      </div>
      <div className="s3p-body">
        {err ? <p className="s3p-empty" role="alert">{err}</p>
          : !items ? <p className="s3p-empty" role="status">Loading what is in S3…</p>
          : !list.length ? <p className="s3p-empty">{q ? `Nothing found for “${q}”.` : `No ${word}s here yet.`}</p>
          : <>
            <div className="s3p-grid">
              {list.slice(0, shown).map(i => { const here = !!i.url && have.includes(i.url)
                return <Card key={idOf(i)} i={i} radio={multiple ? undefined : group} on={on.includes(idOf(i))} off={busy || !usable(i)} note={i.problem || (here ? 'Already in this list' : undefined)} onChange={() => tick(idOf(i))} /> })}
            </div>
            {list.length > shown && <button type="button" className="s3p-more" onClick={() => setShown(s => s + PAGE)}>Show more ({list.length - shown} left)</button>}
            {total > 5000 && <p className="s3p-text">Only the newest 5,000 files are listed.</p>}
          </>}
      </div>
      <div className="s3p-foot">
        <span role="status">{busy ? `Adding ${Math.min(step + 1, on.length)} of ${on.length}…` : on.length ? `${on.length} chosen` : ''}</span>
        {multiple && visible.length > 0 && <button type="button" disabled={busy} onClick={() => setOn(o => (allOn ? o.filter(x => !visible.includes(x)) : uniq([...o, ...visible])))}>{allOn ? 'Clear these' : 'Select these'}</button>}
        <button type="button" onClick={close}>{busy ? 'Stop' : 'Cancel'}</button>
        <button type="button" className="go" disabled={busy || !on.length} onClick={add}>{multiple && on.length ? `Add ${n(on.length, word)}` : `Use this ${word}`}</button>
      </div>
    </Window>
  )
}

const CSS = `
.s3p{border:none;padding:0;margin:auto;background:transparent;width:min(560px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);border-radius:18px;box-shadow:0 25px 60px rgba(0,0,0,.3);overflow:hidden}
.s3p.wide{width:min(1040px,calc(100vw - 24px))}
.s3p::backdrop{background:rgba(20,20,20,.55)}
.s3p,.s3p *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;text-transform:none;letter-spacing:normal}
.s3p-in{background:#fff;color:#2b2b2b;font-size:15px;line-height:1.5;padding:20px 22px;display:flex;flex-direction:column;gap:14px;max-height:calc(100dvh - 24px)}
.s3p.wide .s3p-in{height:min(760px,calc(100dvh - 24px))}
.s3p-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.s3p h2{margin:0;padding:0;border:none;font-size:19px;line-height:1.3;font-weight:700;color:#1f3d2b}
.s3p h2::before,.s3p h2::after{content:none}
.s3p-text{margin:0;color:#4a4136}
.s3p button{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid #d9cdb8;background:#fff;color:#3b3328;font-size:14px;font-weight:600;cursor:pointer}
.s3p button:hover:not(:disabled){background:#f7f3ec}
.s3p button:disabled{opacity:.5;cursor:default}
.s3p button.go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}.s3p button.go:hover:not(:disabled){background:#2a5139}
.s3p button.s3p-x{width:44px;padding:0;border:none;font-size:18px}
.s3p button:focus-visible,.s3p input:focus-visible,.s3p-card:focus-within{outline:3px solid #c9a24a;outline-offset:1px}
.s3p-bar{display:flex;flex-wrap:wrap;gap:10px}
.s3p-tabs{display:flex;flex-wrap:wrap;gap:6px}
.s3p-tabs button[aria-pressed=true]{background:#e6eee8;border-color:#1f3d2b;color:#1f3d2b}
.s3p-bar input{flex:1 1 180px;min-width:0;min-height:44px;padding:0 12px;border:1px solid #cfc4b0;border-radius:10px;font-size:16px;background:#fffdf9;color:inherit}
.s3p-body{flex:1;min-height:0;overflow:auto;padding:3px}
.s3p-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;overflow:auto;padding:3px;min-height:0}
.s3p-body .s3p-grid{overflow:visible}
.s3p-card{position:relative;display:flex;flex-direction:column;border:2px solid #e8e0d2;border-radius:12px;overflow:hidden;cursor:pointer;background:#fff;padding-bottom:8px;min-width:0}
.s3p-card.on{border-color:#1f3d2b;background:#f1f6f2}
.s3p-card.off{cursor:default}.s3p-card.off .s3p-pic{opacity:.45}
.s3p-card input{position:absolute;top:8px;left:8px;width:22px;height:22px;margin:0;z-index:1;accent-color:#1f3d2b}
.s3p-pic{display:block;height:104px;background:#f3eee4}
.s3p-pic img{display:block;width:100%;height:100%;object-fit:cover}
.s3p-none{display:grid;place-items:center;height:100%;color:#6b5e4b;font-size:14px;font-weight:600}
.s3p-card b{font-size:13px;font-weight:600;padding:6px 8px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.s3p-card small{font-size:12px;color:#6b5e4b;padding:0 8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.s3p-more{display:block;margin:14px auto 4px}
.s3p-empty{margin:40px auto;max-width:440px;text-align:center;color:#6b5e4b}
.s3p-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:10px}
.s3p-foot span{margin-right:auto;font-size:14px;color:#6b5e4b}
@media (max-width:560px){.s3p-in{padding:16px}.s3p-grid{grid-template-columns:repeat(2,1fr)}.s3p-foot button{flex:1}.s3p-foot span{flex-basis:100%}}
`

const JOB_CSS = `
.upj{position:relative;display:flex;flex-direction:column;border:1px dashed #c9a24a;border-radius:8px;overflow:hidden;background:#fffaf0;min-width:0;font-size:13px;color:#4a4136}
.upj.failed{border-color:#b42318;background:#fff5f4}.upj.exists{border-color:#1f3d2b;background:#f1f6f2}
.upj-pic{position:relative;display:block;height:90px;background:#f3eee4}.upj-pic img{display:block;width:100%;height:100%;object-fit:cover;opacity:.55}
.upj.exists .upj-pic img,.upj.ready .upj-pic img{opacity:1}
.upj-pic b{display:grid;place-items:center;height:100%}
.upj-pic i{position:absolute;inset:0;margin:auto;width:28px;height:28px;border-radius:50%;border:3px solid rgba(255,255,255,.7);border-top-color:#1f3d2b;animation:upj 1s linear infinite}
@keyframes upj{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.upj-pic i{animation-duration:4s}}
.upj-t{padding:6px 8px;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.upj-b{display:flex;gap:6px;padding:0 6px 6px;margin-top:auto}
.upj-b button,.upn button{min-height:36px;padding:0 10px;border:1px solid #d9cdb8;border-radius:8px;background:#fff;color:#3b3328;font:inherit;font-weight:600;cursor:pointer}
.upj-b button:first-child:not(:last-child){flex:1}
.upns{margin-top:10px;font-size:14px;color:#4a4136}.upns p{margin:0 0 8px}
.upn{margin:0 0 8px;padding:10px 12px;border-radius:10px;background:#f1f6f2;border:1px solid #b9cfc0}.upn.bad{background:#fff5f4;border-color:#efb8b1}
.upn span{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.upn button.go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}
.upn.ask{background:#fff8e8;border-color:#e3c885}.upn ul{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:10px;max-height:320px;overflow:auto}.upn li{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.upn li>span{margin:0}
.upn figure{margin:0;width:120px}.upn figure img,.upn figure .s3p-none{display:grid;place-items:center;width:120px;height:80px;object-fit:cover;border-radius:6px;background:#f3eee4}.upn figcaption{font-size:12px;margin-top:3px;overflow-wrap:anywhere}
.upj-b button:focus-visible,.upn button:focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
.ups{position:fixed;left:18px;bottom:84px;z-index:200;width:min(300px,calc(100vw - 36px));padding:12px 14px;border-radius:14px;background:#fff;border:1px solid #e4dccf;box-shadow:0 10px 30px rgba(0,0,0,.2);font-size:14px;color:#2b2b2b}
.ups progress{display:block;width:100%;height:8px;margin-top:8px;accent-color:#1f3d2b}.ups small{display:block;margin:6px 0 4px;color:#6b5e4b}
`
