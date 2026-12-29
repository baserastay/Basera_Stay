'use client'
// Drafts of "Add New Property": everything typed is saved by itself, so a refresh, a closed browser or a lost connection loses nothing.
//   In this browser at once (localStorage), with every change: also the last letter before a crash is there.
//   On the server a moment later (/api/v1/admin/property-drafts): every admin sees it on every device, and its photos are kept.
// The copy in this browser is only a safety net. It is removed as soon as the server has the same.
import { useCallback, useEffect, useRef, useState } from 'react'
import { isViewer } from '@/lib/viewer'
import { api } from './BackendPanels'

const URL = '/api/v1/admin/property-drafts', KEY = 'fs_draft_'
const WAIT = 1500, RETRY = 8000 // ms after the last change; after a failed save
const LEFT_BEHIND = 60_000 // a copy this old was not sent by the window that made it

/** The form as the wizard keeps it (AddPropertyWizard). d = the fields */
export type DraftData = { d: Record<string, unknown>; step: number; cat: number; seen: number[]; custom: string }
export type PropertyDraft = { id: string; rev: number /* 0 = not on the server yet */; data: DraftData; createdBy: string; updatedBy: string; createdAt: string; updatedAt: string; /** newer than what the server has */ local?: boolean }
type Copy = { rev: number; data: DraftData; at: number }

// ---- the copy in this browser ----
const keep = (id: string, c: Copy) => { try { localStorage.setItem(KEY + id, JSON.stringify(c)); return true } catch { return false } } // full or switched off
const forget = (id: string) => { try { localStorage.removeItem(KEY + id) } catch {} }
function copies(): [string, Copy][] {
  try {
    return Object.keys(localStorage).filter(k => k.startsWith(KEY)).flatMap(k => {
      try { const c = JSON.parse(localStorage.getItem(k) ?? '') as Copy; return c?.data?.d && typeof c.data.d === 'object' ? [[k.slice(KEY.length), c] as [string, Copy]] : [] } catch { return [] }
    })
  } catch { return [] }
}

// ---- the draft that is open ----
/** Lives outside React's state, so a save that is under way always sees the newest text, also after the window is closed */
export type OpenDraft = {
  id: string; rev: number; data?: DraftData; text: string
  dirty: boolean; kept: boolean /* what is not sent yet is at least in this browser */; clash: boolean /* somebody saved a newer one */; gone: boolean
  error: string; busy: Promise<void> | null; timer?: ReturnType<typeof setTimeout>
  saved?: (d: PropertyDraft) => void; redraw?: () => void
}
const open = new Map<string, OpenDraft>()

/** The open draft with this id, or a new one from what was saved */
export function openDraft(id: string, from?: PropertyDraft): OpenDraft {
  const now = open.get(id)
  if (now) return now
  const o: OpenDraft = { id, rev: from?.rev ?? 0, data: from?.data, text: '', dirty: false, kept: true, clash: false, gone: false, error: '', busy: null }
  open.set(id, o)
  return o
}

/** Saves until nothing is left to save. One request at a time, so an older text can never land after a newer one */
export function saveDraft(o: OpenDraft, force = false): Promise<void> {
  clearTimeout(o.timer)
  if (o.busy) return o.busy
  if (!o.dirty || o.gone || isViewer() || (o.clash && !force)) return Promise.resolve()
  o.clash = false
  o.busy = (async () => {
    while (o.dirty && !o.gone) {
      o.dirty = false
      const body = JSON.stringify({ rev: o.rev, data: o.data, ...(force && { force }) })
      // keepalive: still sent when the page is closed (browsers allow this up to 64 KB)
      const r = await api<PropertyDraft>(`${URL}/${o.id}`, { method: 'PUT', body, keepalive: body.length < 15_000 })
      if (r.ok) { o.rev = r.data.rev; o.error = ''; if (!o.dirty) forget(o.id); if (!o.gone) o.saved?.(r.data); continue }
      o.dirty = true
      if (r.status === 404 && o.rev) { o.rev = 0; continue } // deleted somewhere else, but still being filled in here
      if (r.status === 409) { o.clash = true; break }
      o.error = r.error
      if (!o.gone) o.timer = setTimeout(() => void saveDraft(o), RETRY)
      break
    }
  })().finally(() => { o.busy = null; o.redraw?.() })
  o.redraw?.()
  return o.busy
}

/** The form as it is now. The first call of a saved draft changes nothing: that is how it was opened */
export function draftChanged(o: OpenDraft, data: DraftData, local = false) {
  const text = JSON.stringify(data)
  if (text === o.text || isViewer()) return
  const first = !o.text && o.rev > 0 && !local
  o.text = text; o.data = data
  if (first) return
  o.dirty = true
  o.kept = keep(o.id, { rev: o.rev, data, at: Date.now() })
  clearTimeout(o.timer); o.timer = setTimeout(() => void saveDraft(o), WAIT)
  o.redraw?.()
}

/** Closed without the last changes (somebody else's newer version stays) */
export function dropDraftChanges(o: OpenDraft) { clearTimeout(o.timer); o.dirty = false; o.gone = true; forget(o.id); open.delete(o.id) }

// ---- the list ----
/** What the server has, with what only this browser has */
async function merge(rows: PropertyDraft[]): Promise<PropertyDraft[]> {
  if (isViewer()) return rows
  const list = new Map(rows.map(r => [r.id, r]))
  for (const [id, c] of copies()) {
    const row = list.get(id), newer = !row || row.rev === c.rev || c.at > Date.parse(row.updatedAt)
    if ((!row && c.rev) || !newer) { if (!open.get(id)?.dirty) forget(id); continue } // deleted meanwhile, or a newer one is saved
    if (Date.now() - c.at > LEFT_BEHIND && !open.get(id)?.dirty) {
      const r = await api<PropertyDraft>(`${URL}/${id}`, { method: 'PUT', body: JSON.stringify({ rev: row?.rev ?? 0, data: c.data }) })
      if (r.ok) { forget(id); list.set(id, r.data); continue }
    }
    const at = new Date(c.at).toISOString()
    list.set(id, { id, createdBy: '', updatedBy: '', createdAt: at, ...row, rev: row?.rev ?? 0, data: c.data, updatedAt: at, local: true })
  }
  return Array.from(list.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function useDrafts(on: boolean) {
  const [list, setList] = useState<PropertyDraft[] | null>(null), [err, setErr] = useState('')
  const now = useRef(list); now.current = list
  const set = useCallback((l: PropertyDraft[] | null) => { now.current = l; setList(l) }, [])
  const load = useCallback(async () => {
    const r = await api<PropertyDraft[]>(URL)
    setErr(r.ok ? '' : r.error)
    const l = await merge(r.ok ? r.data : (now.current ?? []).filter(d => !d.local))
    set(l)
    return l
  }, [set])
  useEffect(() => { if (on) void load(); else set(null) }, [on, load, set])
  /** saved just now */
  const put = useCallback((d: PropertyDraft) => set([d, ...(now.current ?? []).filter(x => x.id !== d.id)]), [set])
  /** '' or what went wrong */
  const remove = useCallback(async (id: string): Promise<string> => {
    const o = open.get(id)
    if (o) { o.gone = true; clearTimeout(o.timer); await o.busy } // nothing may be saved after it is deleted
    const r = await api<void>(`${URL}/${id}`, { method: 'DELETE' })
    if (!r.ok) { if (o) o.gone = false; return r.error }
    open.delete(id); forget(id); set((now.current ?? []).filter(x => x.id !== id))
    return ''
  }, [set])
  return { list, err, load, put, remove }
}

/** The newest version of a draft, to go on with it. What this window has not sent yet comes first */
export function forgetOpen(id: string) { const o = open.get(id); if (o && !o.dirty && !o.busy) open.delete(id) }
/** Resolves when nothing of this draft is being sent any more */
export const draftSent = (id: string) => open.get(id)?.busy ?? Promise.resolve()
/** An id for a new property that no other admin gets */
export const reserveId = () => api<{ id: string }>(`${URL}/id`, { method: 'POST', body: '{}' })
