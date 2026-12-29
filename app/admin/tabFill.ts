'use client'
// Tab in an empty box of the property forms fills in its grey example. The text is selected: typing replaces it, Tab again goes on.
// Only inside [data-tabfill]: never in searches, phone numbers, logins, payments or notes, where an example would be saved as if it were true.
import { useEffect } from 'react'

type Box = HTMLInputElement | HTMLTextAreaElement
/** "Amenity, e.g. Bonfire" → "Bonfire", "Optional: King bed" → "King bed", "10000" → "10000"; '' = an instruction, nothing to fill in */
export function exampleOf(placeholder: string): string {
  const p = placeholder.trim()
  return (p.match(/(?:^|\s)e\.g\.\s+(.+)$/i) ?? p.match(/^(?:Features \()?optional\)?:\s+(.+)$/i))?.[1].trim() ?? (/^\d+$/.test(p) && Number(p) > 0 ? p : '')
}

export function useTabFill() {
  useEffect(() => {
    let filled: Box | null = null // filled since it got the focus: emptied again, Tab simply goes on
    const key = (e: KeyboardEvent) => {
      const el = e.target as Box
      if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.defaultPrevented) return
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el === filled || el.value || el.readOnly || el.disabled || !el.closest('[data-tabfill]')) return
      const text = exampleOf(el.placeholder)
      if (!text || (el.maxLength > 0 && text.length > el.maxLength)) return
      e.preventDefault(); filled = el
      // the way React notices a change that was not typed
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, text)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      requestAnimationFrame(() => { if (document.activeElement === el) el.select() })
    }
    const left = () => { filled = null }
    document.addEventListener('keydown', key); document.addEventListener('focusout', left)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('focusout', left) }
  }, [])
}
/** said once per form, only where there is a keyboard */
export const TAB_HINT = 'Tip: press Tab in an empty box to use its grey example.'
export const TAB_HINT_CSS = '.tab-hint{margin:0 0 12px;font-size:13px;color:#6b5e4b}@media (hover:none){.tab-hint{display:none}}'
