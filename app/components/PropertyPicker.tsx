'use client'
// Property dropdown drawn by the website (the browser's own <select> list is grey/dark on Mac and cannot be styled):
// grouped by type with the type's colour + icon, each option shows name, place and price. Works with mouse, touch and keyboard.
import { useEffect, useId, useRef, useState } from 'react'

export type PickerOption = { id: string; title: string; location?: string; price?: string; image?: string; kind: string }
export type PickerGroup = { key: string; label: string; icon?: string; color?: string; soft?: string }

const FONT = "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
const GREEN = '#5a7d5a'

export default function PropertyPicker({ id, value, onChange, options, groups, placeholder, invalid }: {
  id: string; value: string; onChange: (id: string) => void; options: PickerOption[]; groups?: PickerGroup[]; placeholder: string; invalid?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  // options in the order they are shown (by group when there are groups)
  const ordered = groups?.length ? groups.flatMap(g => options.filter(o => o.kind === g.key)) : options
  const chosen = options.find(o => o.id === value)
  const groupOf = (k: string) => groups?.find(g => g.key === k)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }) }, [active, open])

  const pick = (i: number) => { const o = ordered[i]; if (o) onChange(o.id); setOpen(false) }
  const show = () => { setActive(Math.max(0, ordered.findIndex(o => o.id === value))); setOpen(true) }
  const onKey = (e: React.KeyboardEvent) => {
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); return }
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(ordered.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(ordered.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active) }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false)
  }

  const row = (o: PickerOption) => {
    const i = ordered.indexOf(o), on = o.id === value, g = groupOf(o.kind)
    return (
      <li key={o.id} id={`${listId}-${i}`} data-i={i} role="option" aria-selected={on} className={'pp-opt' + (i === active ? ' act' : '') + (on ? ' on' : '')}
        onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(i)}>
        {o.image ? <img src={o.image} alt="" loading="lazy" decoding="async" /> : <span className="pp-ph" style={{ background: g?.soft ?? '#eef2ee' }}>{g?.icon ?? '🏠'}</span>}
        <span className="pp-txt">
          <b>{o.title}</b>
          {(o.location || o.price) && <small>{[o.location, o.price].filter(Boolean).join(' · ')}</small>}
        </span>
        {on && <span className="pp-tick" aria-hidden="true">✓</span>}
      </li>
    )
  }

  return (
    <div ref={box} className="pp" style={{ fontFamily: FONT }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <button type="button" id={id} className={'pp-btn' + (open ? ' open' : '') + (invalid ? ' bad' : '')} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}>
        {chosen
          ? <span className="pp-val">{groupOf(chosen.kind)?.icon && <span aria-hidden="true">{groupOf(chosen.kind)?.icon}</span>}<span>{chosen.title}</span></span>
          : <span className="pp-ph-text">{placeholder}</span>}
        <svg className="pp-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <ul ref={list} id={listId} role="listbox" className="pp-list" aria-label={placeholder}>
          {groups?.length
            ? groups.map(g => {
                const items = options.filter(o => o.kind === g.key)
                if (!items.length) return null
                return (
                  <li key={g.key} role="presentation">
                    <div className="pp-grp" style={{ color: g.color ?? GREEN, background: g.soft ?? '#f3f6f3' }}>{g.icon} {g.label}<span>{items.length}</span></div>
                    <ul role="group" aria-label={g.label} className="pp-sub">{items.map(row)}</ul>
                  </li>
                )
              })
            : options.map(row)}
          {!options.length && <li className="pp-empty">No properties yet</li>}
        </ul>
      )}
    </div>
  )
}

const CSS = `
.pp{position:relative}
.pp-btn{width:100%;display:flex;align-items:center;gap:10px;padding:1rem;border:2px solid #e5e7eb;border-radius:8px;background:#fff;font:inherit;font-size:1rem;color:#1f2937;cursor:pointer;text-align:left;transition:border-color .2s,box-shadow .2s}
.pp-btn:hover{border-color:#c7d3c7}
.pp-btn:focus-visible,.pp-btn.open{outline:none;border-color:${GREEN};box-shadow:0 0 0 3px rgba(90,125,90,.15)}
.pp-btn.bad{border-color:#ef4444}
.pp-val{display:flex;align-items:center;gap:8px;flex:1;min-width:0}
.pp-val span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.pp-ph-text{flex:1;color:#9ca3af}
.pp-chev{flex-shrink:0;color:#6b7280;transition:transform .2s}
.pp-btn.open .pp-chev{transform:rotate(180deg);color:${GREEN}}
.pp-list{position:absolute;z-index:50;left:0;right:0;top:calc(100% + 6px);max-height:360px;overflow-y:auto;margin:0;padding:6px;list-style:none;background:#fff;border:1px solid #e5e7eb;border-radius:12px;box-shadow:0 16px 40px rgba(0,0,0,.14)}
.pp-sub{list-style:none;margin:0 0 4px;padding:0}
.pp-grp{display:flex;align-items:center;gap:6px;font-size:.75rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:7px 10px;margin:4px 0;border-radius:8px}
.pp-grp span{margin-left:auto;font-weight:600;opacity:.75}
.pp-opt{display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:8px;cursor:pointer;color:#1f2937}
.pp-opt.act{background:#f3f6f3}
.pp-opt.on{background:#e8f0e8}
.pp-opt img,.pp-ph{width:52px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0;display:grid;place-items:center;font-size:18px}
.pp-txt{display:flex;flex-direction:column;min-width:0;flex:1}
.pp-txt b{font-size:.95rem;font-weight:600;line-height:1.35}
.pp-txt small{font-size:.8rem;color:#6b7280;margin-top:2px}
.pp-tick{color:${GREEN};font-weight:700}
.pp-empty{padding:12px;color:#6b7280;font-size:.9rem}
`
