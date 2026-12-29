'use client'
// Admin → Draft Properties: properties that were started with "Add New Property" and not created yet.
import { useState } from 'react'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { img as small } from '@/lib/img'
import { kindOptions } from '@/lib/propertyTypes'
import type { StayTypes } from '@/lib/types'
import { ask, tell } from './askDialog'
import { STEPS } from './AddPropertyWizard'
import type { PropertyDraft } from './drafts'

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const draftName = (p: PropertyDraft) => str(p.data.d.title) || str(p.data.d.cardTitle) || 'Property without a name'
const photosOf = (p: PropertyDraft) => [...arr(p.data.d.images), ...arr(p.data.d.rooms).flatMap(r => arr((r as { images?: unknown } | null)?.images))].filter((x, i, a): x is string => typeof x === 'string' && a.indexOf(x) === i)
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function DraftsPanel({ list, err, stayTypes, onOpen, onNew, onRetry, onDelete }: {
  list: PropertyDraft[] | null; err: string; stayTypes?: StayTypes
  onOpen: (id: string) => Promise<void>; onNew: () => void; onRetry: () => void
  /** '' or what went wrong */
  onDelete: (id: string) => Promise<string>
}) {
  const [busy, setBusy] = useState('')
  const run = async (id: string, fn: () => Promise<void>) => { if (busy) return; setBusy(id); try { await fn() } finally { setBusy('') } }
  const remove = async (p: PropertyDraft) => {
    if (!(await ask({ title: 'Delete this draft?', rows: [['Draft', draftName(p).slice(0, 80)]], text: 'Everything filled in so far is deleted. This cannot be undone.', yes: 'Delete draft', no: 'Keep', danger: true }))) return
    await run(p.id, async () => { const e = await onDelete(p.id); if (e) await tell('The draft was not deleted', e) })
  }
  return (
    <div className="drf">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="pg-head"><h1>Draft Properties</h1><p>Properties you started to add and did not finish. They are saved by themselves and are not on the website. Continue where you stopped.</p></div>
      {err && <p className="drf-err" role="alert">The drafts could not be loaded from the server: {err} <button type="button" className="ab" onClick={onRetry}>Try again</button></p>}
      {!list ? <Skeleton label="Loading the drafts…" /> : !list.length ? (!err && <EmptyState icon="📝" title="No drafts."><p style={{ margin: '0 0 12px' }}>If you leave “Add New Property” before you finish, what you entered is kept here.</p><button type="button" className="ab ab-primary" onClick={onNew}>+ Add New Property</button></EmptyState>) : (
        <ul>
          {list.map(p => {
            const photos = photosOf(p), kind = kindOptions(stayTypes).find(o => o.value === p.data.d.propertyType), step = Math.min(Math.max(Number(p.data.step) || 0, 0), STEPS.length - 1), name = draftName(p)
            return (
              <li key={p.id}>
                <div className="drf-pic">{photos[0] ? <img src={small(photos[0], 640)} alt="" loading="lazy" /> : <span>No photo yet</span>}</div>
                <div className="drf-in">
                  <h2>{name}</h2>
                  <p>{[kind && `${kind.icon} ${kind.label}`, str(p.data.d.location) && `📍 ${str(p.data.d.location)}`, photos.length > 0 && `📷 ${photos.length} photo${photos.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</p>
                  <p className="drf-step"><progress max={STEPS.length} value={step + 1} aria-hidden="true" />Stopped at step {step + 1} of {STEPS.length}: <b>{STEPS[step]}</b></p>
                  <p>Last saved {when(p.updatedAt)}{p.updatedBy && ` by ${p.updatedBy}`}{p.local && ' · in this browser only, not on the server yet'}</p>
                  <div className="drf-b">
                    <button type="button" className="ab ab-primary" disabled={!!busy} aria-label={`Continue ${name}`} onClick={() => void run(p.id, () => onOpen(p.id))}>{busy === p.id ? 'One moment…' : 'Continue'}</button>
                    <button type="button" className="ab ab-del" disabled={!!busy} aria-label={`Delete draft ${name}`} onClick={() => void remove(p)}>Delete draft</button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const CSS = `
.drf ul{list-style:none;margin:0;padding:0;display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))}
.drf li{display:flex;flex-direction:column;min-width:0;background:#fff;border:1px solid #ece4d6;border-radius:16px;overflow:hidden;box-shadow:0 4px 14px rgba(60,45,20,.07)}
.drf-pic{height:160px;background:#eee6d8;display:grid;place-items:center;color:#6b5e4b;font-size:14px}
.drf-pic img{width:100%;height:160px;object-fit:cover;display:block}
.drf-in{display:flex;flex-direction:column;flex:1;gap:8px;padding:18px}
.drf-in h2{margin:0;padding:0;border:0;font-size:17px;line-height:1.35;color:#1f3d2b;overflow-wrap:anywhere}
.drf-in p{margin:0;font-size:13.5px;line-height:1.5;color:#6b5e4b;overflow-wrap:anywhere}
.drf-in .drf-step{color:#3b3328}
.drf-step progress{display:block;width:100%;height:6px;margin-bottom:6px;accent-color:#1f3d2b}
.drf-b{display:flex;gap:8px;margin-top:auto;padding-top:8px}
.drf-b .ab-primary{flex:1}
.drf-err{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 16px;padding:12px 14px;border-radius:12px;background:#fde2df;color:#8f2a20;font-size:14px}
`
