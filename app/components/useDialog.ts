'use client'
import { useEffect, useRef, type RefObject } from 'react'

// Shared behaviour for the site's overlays (mobile menu, photo viewers, success modals):
//  - the page behind cannot scroll (html AND body are locked, because mobile.css sets
//    `html, body { overflow-x: clip }`, which makes a body-only lock ineffective)
//  - focus moves into the dialog on open and returns to where it was on close
//  - Tab stays inside the dialog, Escape closes it

let locks = 0
let saved: { html: string; body: string } | null = null

function lockScroll() {
  if (locks++ === 0) {
    saved = { html: document.documentElement.style.overflow, body: document.body.style.overflow }
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
  }
  let released = false
  return () => {
    if (released) return
    released = true
    if (--locks === 0 && saved) {
      document.documentElement.style.overflow = saved.html
      document.body.style.overflow = saved.body
      saved = null
    }
  }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useDialog(open: boolean, onClose: () => void, ref: RefObject<HTMLElement | null>) {
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    const unlock = lockScroll()
    const before = document.activeElement as HTMLElement | null
    const box = ref.current
    box?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close.current(); return }
      if (e.key !== 'Tab' || !box) return
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.getClientRects().length > 0)
      if (!items.length) { e.preventDefault(); return }
      const first = items[0], last = items[items.length - 1]
      const active = document.activeElement
      if (!box.contains(active)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && (active === first || active === box)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      unlock()
      if (before && document.contains(before)) before.focus({ preventScroll: true })
    }
  }, [open, ref])
}
