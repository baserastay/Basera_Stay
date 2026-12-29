import React from 'react'
import type { Listing } from './types'

/** Ready-made booking platforms. "custom" = any other site, with your own name + logo */
export const PLATFORM_PRESETS: { key: string; name: string; bg: string }[] = [
  { key: 'airbnb', name: 'Airbnb', bg: '#FF385C' },
  { key: 'mmt', name: 'MMT', bg: '#E7322E' },
  { key: 'booking', name: 'Booking.com', bg: '#003B95' },
  { key: 'goibibo', name: 'Goibibo', bg: '#2276E3' },
  { key: 'agoda', name: 'Agoda', bg: '#5A2D82' },
  { key: 'google', name: 'Google', bg: '#ffffff' },
  { key: 'custom', name: 'Other', bg: '#374151' },
]
export const presetOf = (k: string) => PLATFORM_PRESETS.find(p => p.key === k) ?? PLATFORM_PRESETS[PLATFORM_PRESETS.length - 1]
export const isLink = (u: string) => /^https?:\/\//i.test((u ?? '').trim())
/** a link that can really be opened: "https://" alone, or one with a space in it, is not */
export const isFullLink = (u: string) => { const t = (u ?? '').trim(); try { return isLink(t) && !/\s/.test(t) && /^[^.]+(\.[^.]+)+$/.test(new URL(t).hostname) } catch { return false } }

/** Logo file for a review source typed in admin ("Google", "MMT", "Booking.com"…); '' when the site is not known. wide: the full name as a banner */
export function sourceLogo(source?: string, wide = false): string {
  const name = (source ?? '').toLowerCase().replace(/[^a-z]/g, '')
  const hit = ([['google', 'google'], ['makemytrip', 'makemytrip'], ['mmt', 'makemytrip'], ['booking', 'booking'], ['agoda', 'agoda'], ['airbnb', 'airbnb']] as const).find(([k]) => name.includes(k))
  return hit ? (wide ? `/Images/platforms/wide/${hit[1]}.webp` : `/Images/platforms/${hit[1]}.png`) : ''
}

/** Links to show on the website, in order. Falls back to the older airbnbUrl/mmtUrl/bookingUrl fields */
export function listingsOf(p: any): Listing[] {
  let list: Listing[] = Array.isArray(p?.listings) ? p.listings : []
  if (!Array.isArray(p?.listings)) {
    list = ([['airbnb', p?.airbnbUrl], ['mmt', p?.mmtUrl], ['booking', p?.bookingUrl]] as const)
      .filter(([, u]) => u).map(([k, u]) => ({ platform: k, name: '', url: String(u), logo: '', hidden: false }))
  }
  return list.filter(l => l && !l.hidden && isLink(l.url))
}
export const listingName = (l: Listing) => (l.name || '').trim() || presetOf(l.platform).name

export function PlatformLogo({ l, size = 20 }: { l: Listing; size?: number }) {
  const pr = presetOf(l.platform)
  const box: React.CSSProperties = { width: size, height: size, borderRadius: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: pr.bg, color: '#fff', fontWeight: 800, overflow: 'hidden', fontFamily: 'sans-serif' }
  if (l.logo) return <img src={l.logo} alt="" style={{ ...box, background: '#fff', objectFit: 'contain' }} />
  const s = size / 20
  switch (pr.key) {
    case 'airbnb': return (
      <span style={box}><svg width={13 * s} height={13 * s} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 16.5c-1.6-2-3-4-3-5.6a3 3 0 0 1 6 0c0 1.6-1.4 3.6-3 5.6Zm0 0c2.6 3.2 5.6 4.6 7 2.8 1.2-1.6 0-4.2-1.6-7.6L14.4 5a2.6 2.6 0 0 0-4.8 0L6.6 11.7C5 15.1 3.8 17.7 5 19.3c1.4 1.8 4.4.4 7-2.8Z" /></svg></span>)
    case 'mmt': return <span style={{ ...box, fontSize: 8.5 * s, letterSpacing: '-0.02em' }}>my</span>
    case 'booking': return <span style={{ ...box, fontSize: 12 * s }}>B<span style={{ color: '#5BBAFF' }}>.</span></span>
    case 'goibibo': return <span style={{ ...box, fontSize: 11 * s }}>go</span>
    case 'agoda': return <span style={{ ...box, fontSize: 12 * s }}>a</span>
    case 'google': return <span style={{ ...box, border: '1px solid #E5E7EB', boxSizing: 'border-box', color: '#4285F4', fontSize: 12 * s }}>G</span>
    default: return <span style={{ ...box, fontSize: 11 * s }}>{listingName(l).charAt(0).toUpperCase() || '↗'}</span>
  }
}

// compact (property cards): when the card is too narrow for the names, only the logos show, so every platform fits on one line
const COMPACT_CSS = '.pb-wrap{container-type:inline-size}@container (max-width:340px){.pb-compact{flex-wrap:nowrap!important;gap:6px!important}.pb-compact .pb-name{display:none}.pb-compact .pb-chip{padding:4px!important;min-height:34px!important;min-width:34px;justify-content:center}}'

/** "Also on [Airbnb] [MMT] …" row. Renders nothing when there is no valid link */
export function PlatformBadges({ property, title, style, compact }: { property: any; title?: string; style?: React.CSSProperties; compact?: boolean }) {
  const list = listingsOf(property)
  if (!list.length) return null
  const { marginBottom, ...rest } = style ?? {}
  const row = (
    <div className={compact ? 'pb-compact' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontFamily: 'sans-serif', minWidth: 0, ...(compact ? rest : style) }}>
      <span style={{ fontSize: '0.75rem', color: '#6B7280', whiteSpace: 'nowrap' }}>Also on</span>
      {list.map((l, i) => {
        const name = listingName(l)
        return (
          <a key={i} className="pb-chip" href={l.url} target="_blank" rel="noopener noreferrer nofollow" onClick={e => e.stopPropagation()}
            title={`View on ${name}`} aria-label={`View ${title ?? 'this property'} on ${name}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px 5px 6px', minHeight: 32, maxWidth: '100%', boxSizing: 'border-box', border: '1px solid #E5E7EB', borderRadius: 999, background: '#fff', textDecoration: 'none', color: '#111827', fontSize: '0.78rem', fontWeight: 600 }}>
            <PlatformLogo l={l} />
            <span className="pb-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140 }}>{name}</span>
          </a>
        )
      })}
    </div>
  )
  if (!compact) return row
  return <div className="pb-wrap" style={{ marginBottom }}><style dangerouslySetInnerHTML={{ __html: COMPACT_CSS }} />{row}</div>
}
