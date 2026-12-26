'use client'
// Soft fade when the visitor goes to another page of the site (next/link). Not on the first view (it must appear at once),
// and not for people who turned animations off on their device. Nothing waits for it: the page can be used at once.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect
export default function PageFade() {
  const path = usePathname(), last = useRef(path)
  useBeforePaint(() => {
    if (last.current === path) return
    last.current = path
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    document.body.animate?.([{ opacity: 0.4 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' })
  }, [path])
  return null
}
