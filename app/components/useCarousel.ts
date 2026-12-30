'use client'
import { useEffect, useRef, useState, type RefObject, type TouchEvent } from 'react'

/** true while the element is on the screen or less than 400px away from it */
export function useNear(ref: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    if (!('IntersectionObserver' in window)) { setNear(true); return }
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '400px 0px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [ref])
  return near
}

/** Swipe left = next, right = previous. Moving mostly up or down stays normal scrolling */
export function useSwipe(next: () => void, prev: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (e: TouchEvent) => { from.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null },
    onTouchEnd: (e: TouchEvent) => {
      const a = from.current, b = e.changedTouches[0]
      from.current = null
      if (!a || !b) return
      const dx = b.clientX - a.x, dy = b.clientY - a.y
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)()
    },
  }
}
