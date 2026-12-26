'use client'
import { useEffect, useRef, useState } from 'react'

function reorder<T>(arr: T[], from: number, to: number): T[] {
  const a = [...arr]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a
}

/** One line of text that is always readable in full: the box grows instead of cutting long words off on a phone */
export function LineBox({ onText, ...p }: { onText: (v: string) => void } & Omit<React.ComponentProps<'textarea'>, 'onChange' | 'rows'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const e = ref.current; if (!e) return
    let width = 0
    const fit = () => { width = e.clientWidth; e.style.height = 'auto'; e.style.height = `${e.scrollHeight + e.offsetHeight - e.clientHeight}px` }
    fit(); const o = new ResizeObserver(() => { if (e.clientWidth !== width) fit() }); o.observe(e)
    return () => o.disconnect()
  }, [p.value])
  return <textarea ref={ref} rows={1} {...p} style={{ ...p.style, display: 'block', resize: 'none', overflow: 'hidden', lineHeight: 1.4 }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault() }} onChange={e => onText(e.target.value.replace(/\s*\n\s*/g, ' '))} />
}

/**
 * Drag & drop for lists whose rows contain text boxes (house rules, amenities, FAQs, slides…).
 * A row is dragged by its ⠿ handle (the handle is the drag source), so selecting text in its boxes still works.
 * The handle also moves the row with the ↑ / ↓ keys (keyboard users).
 */
export default function SortableRows<T>({ items, onChange, name, keyOf, children }: {
  items: T[]; onChange: (v: T[]) => void; name: string; keyOf?: (x: T, i: number) => React.Key
  children: (item: T, i: number, handle: React.ReactNode) => React.ReactNode
}) {
  // stable keys: a row keeps its DOM node when it moves, so keyboard focus stays on the moved row
  const ids = useRef<number[]>([]); const seq = useRef(0)
  if (ids.current.length < items.length) while (ids.current.length < items.length) ids.current.push(seq.current++) // rows added at the end
  else if (ids.current.length > items.length) ids.current = items.map(() => seq.current++) // a row was removed: fresh keys
  const move = (from: number, to: number) => { ids.current = reorder(ids.current, from, to); onChange(reorder(items, from, to)) }
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const end = () => { setDrag(null); setOver(null) }
  // fingers: phones have no reliable drag & drop of their own, so the row follows the touch
  const touch = useRef<number | null>(null)
  const rowAt = (e: React.PointerEvent) => {
    const list = Array.from(e.currentTarget.closest('[data-sort-row]')!.parentElement!.children).filter(x => x.hasAttribute('data-sort-row'))
    const n = list.findIndex(x => e.clientY < x.getBoundingClientRect().bottom)
    return n < 0 ? list.length - 1 : n
  }
  const finger = (i: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { if (e.pointerType === 'mouse') return; e.currentTarget.draggable = false; e.currentTarget.setPointerCapture(e.pointerId); touch.current = i; setDrag(i) },
    onPointerMove: (e: React.PointerEvent) => {
      if (touch.current === null) return
      setOver(rowAt(e))
      const box = (e.currentTarget as HTMLElement).closest('.wz-body') ?? document.scrollingElement! // near the edge of the screen: scroll on
      if (e.clientY < 170) box.scrollTop -= 10; else if (e.clientY > innerHeight - 110) box.scrollTop += 10
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => { if (touch.current === null) return; const from = touch.current, to = rowAt(e); touch.current = null; e.currentTarget.draggable = true; end(); if (from !== to) move(from, to) },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => { touch.current = null; e.currentTarget.draggable = true; end() },
    onContextMenu: (e: React.MouseEvent) => { if (touch.current !== null) e.preventDefault() },
  })
  const handle = (i: number) => (
    <button type="button" className="drag-h"
      title="Drag to reorder (or press ↑ / ↓)" aria-label={`Reorder ${name} ${i + 1} of ${items.length}: drag, or press the up / down arrow key`}
      draggable {...finger(i)}
      onDragStart={e => {
        setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-admin-row', String(i))
        const row = (e.currentTarget as HTMLElement).closest('[data-sort-row]') as HTMLElement | null
        if (row) { const b = row.getBoundingClientRect(); e.dataTransfer.setDragImage(row, e.clientX - b.left, e.clientY - b.top) } // drag shows the whole row
      }}
      onDragEnd={end}
      onKeyDown={e => {
        const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        if (!d) return
        e.preventDefault()
        const j = i + d
        if (j < 0 || j >= items.length) return
        move(i, j)
      }}
      style={{ cursor: drag === i ? 'grabbing' : 'grab', border: '1px solid #e2d8c6', background: '#faf7f1', color: '#6b5e4b', borderRadius: 8, padding: '0 8px', minWidth: 34, minHeight: 34, fontSize: 18, lineHeight: 1, flexShrink: 0, touchAction: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}>⠿</button>
  )
  return (
    <>
      {items.map((it, i) => (
        <div key={keyOf ? keyOf(it, i) : ids.current[i]} data-sort-row
          onDragOver={e => { if (drag === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== i) setOver(i) }}
          onDrop={e => { if (drag === null) return; e.preventDefault(); if (drag !== i) move(drag, i); end() }}
          style={{ opacity: drag === i ? 0.45 : 1, outline: drag !== null && over === i && drag !== i ? '3px dashed #1f3d2b' : 'none', outlineOffset: 3, borderRadius: 10, transition: 'opacity .15s' }}>
          {children(it, i, handle(i))}
        </div>
      ))}
    </>
  )
}
