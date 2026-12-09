'use client'
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import type { SiteContent } from './types'

// Content rendered by the server is handed to every component through this context,
// so the first paint already has the real data. If it is missing, the browser fetches it.
const ContentContext = createContext<SiteContent | null>(null)
let cache: SiteContent | null = null
let pending: Promise<SiteContent> | null = null

/** true only for a real content object (an API error body like { error } must never be used as content) */
export const isSiteContent = (d: any): d is SiteContent =>
  !!d && typeof d === 'object' && Array.isArray(d.properties) && !!d.hero && typeof d.hero === 'object'

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

// Loads /api/content in the browser. Retries a few times (server restarting, short network drop, 429/503).
async function load(): Promise<SiteContent> {
  let last: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await wait(1500 * attempt)
    try {
      const r = await fetch('/api/content', { cache: 'no-store' })
      if (!r.ok) throw new Error(`content request failed (${r.status})`)
      const d = await r.json()
      if (!isSiteContent(d)) throw new Error('content response has an unexpected shape')
      return d
    } catch (e) { last = e }
  }
  throw last
}

export function ContentProvider({ initial, children }: { initial: SiteContent | null; children: ReactNode }) {
  // browser only: on the server this module is shared by all visitors, so nothing may be remembered there
  if (initial && typeof window !== 'undefined') cache = initial
  return createElement(ContentContext.Provider, { value: initial }, children)
}

export function useContent() {
  const fromServer = useContext(ContentContext)
  const [c, setC] = useState<SiteContent | null>(fromServer ?? (typeof window !== 'undefined' ? cache : null))
  useEffect(() => {
    if (c) return
    let alive = true
    pending = pending || load()
    pending.then(d => { cache = d; if (alive) setC(d) }).catch(() => { pending = null })
    return () => { alive = false }
  }, [c])
  return c
}
