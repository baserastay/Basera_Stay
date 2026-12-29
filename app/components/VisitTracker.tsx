'use client'
// Tells our own server which property pages one visit saw and whether call / WhatsApp / contact was clicked (Admin → Leads → Website Visitors).
// No name, number or IP address: only a random id that lives in this browser tab (sessionStorage) and is gone when it is closed.
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { visitId } from '@/lib/visit'
import { isViewer } from '@/lib/viewer'

const STAFF = /^\/(admin|pay|guest-id)(\/|$)/
const send = (body: Record<string, string>) => {
  const visit = visitId()
  if (visit && !isViewer()) fetch('/api/v1/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visit, ...body }), keepalive: true }).catch(() => {})
}
export default function VisitTracker() {
  const path = usePathname()
  useEffect(() => {
    if (STAFF.test(path)) return
    const q = new URLSearchParams(location.search), from = q.get('utm_source') || (q.has('gclid') || q.has('gbraid') || q.has('wbraid') ? 'google' : ''), campaign = q.get('utm_campaign') || (from === 'google' && !q.has('utm_source') ? 'Google Ads' : '')
    send({ ...(/^\/(farmhouse|hotel|airbnb)\/[a-z0-9-]+$/.test(path) && path.length <= 120 && { page: path }), ...(path === '/contact' && { clicked: 'contact' }), ...(from && { from: from.slice(0, 60) }), ...(campaign && { campaign: campaign.slice(0, 120) }) })
  }, [path])
  useEffect(() => {
    if (STAFF.test(path)) return
    const click = (e: MouseEvent) => {
      const href = (e.target as Element | null)?.closest?.('a[href]')?.getAttribute('href') ?? ''
      if (/^tel:/i.test(href)) send({ clicked: 'call' }); else if (/^(https?:\/\/(wa\.me|(api|web)\.whatsapp\.com)\/|whatsapp:)/i.test(href)) send({ clicked: 'whatsapp' })
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [path])
  return null
}
