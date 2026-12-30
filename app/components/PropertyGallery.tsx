"use client";
import { Estimate } from '@/app/components/RateCard'
import { img, imgSet } from '@/lib/img'
import { propertyPath } from '@/lib/urls'
import { photoAlt } from '@/lib/altText'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

// Cards sit side by side in one row that scrolls left ↔ right.
// Cards per screen: 4 on wide screens, 3 on laptops, 2 on tablets, 1 (+ a peek of the next) on phones.
const ROW_CSS = `
/* no scroll-behavior:smooth here: with scroll-snap it makes Chrome do a tiny scroll on load, which stops Google's
   LCP (page speed) measurement. The arrows still scroll smoothly (scrollBy behavior:'smooth'). */
.pg-wrap{position:relative;max-width:1400px;margin:0 auto}
.pg-row{--gap:1.5rem;--n:4;display:flex;gap:var(--gap);overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;padding:10px 4px 18px;scrollbar-width:thin;scrollbar-color:#c9bfae transparent}
.pg-row::-webkit-scrollbar{height:8px}
.pg-row::-webkit-scrollbar-thumb{background:#c9bfae;border-radius:999px}
.pg-row::-webkit-scrollbar-track{background:transparent}
.pg-card{flex:0 0 calc((100% - (var(--n) - 1) * var(--gap)) / var(--n));min-width:0;scroll-snap-align:start;box-sizing:border-box;display:flex;flex-direction:column}
.pg-card > div:last-child{flex:1 1 auto;display:flex;flex-direction:column}
.pg-card .pg-cta{margin-top:auto}
.pg-arrow{position:absolute;top:40%;z-index:5;width:44px;height:44px;border-radius:999px;border:1px solid #e7dfd2;background:#fff;color:#1f3d2b;font-size:28px;line-height:1;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.15);display:flex;align-items:center;justify-content:center;padding:0 0 4px}
.pg-arrow:hover{background:#1f3d2b;color:#fff}
.pg-left{left:-14px}.pg-right{right:-14px}
@media (max-width:1279px){.pg-row{--n:3}}
@media (max-width:1023px){.pg-row{--n:2;--gap:1.25rem}}
@media (max-width:639px){.pg-row{--n:1.15;--gap:0.9rem}}
@media (hover:none){.pg-arrow{display:none}}
`
import { useContent } from '@/lib/useContent'
import { usePrimaryContact } from '@/lib/contactInfo'
import { PlatformBadges } from '@/lib/platforms'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { useT } from '@/lib/texts'

export type { Property } from '@/app/data/properties'

/** Nights of a stay: check-in day up to (not including) check-out day, as YYYY-MM-DD */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const out: string[] = []
  const d = new Date(checkIn + 'T00:00:00'), end = new Date(checkOut + 'T00:00:00')
  if (isNaN(d.getTime()) || isNaN(end.getTime())) return out
  while (d < end && out.length < 366) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    d.setDate(d.getDate() + 1)
  }
  return out
}

/** Booked nights as a Set of YYYY-MM-DD; tolerates "2026-12-01T00:00:00Z", spaces, duplicates, junk */
export function bookedSet(dates?: unknown): Set<string> {
  const out = new Set<string>()
  if (Array.isArray(dates)) for (const d of dates) {
    const k = String(d ?? '').trim().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(k)) out.add(k)
  }
  return out
}

/** Nights of a stay on which this property is closed. Hotel: the guest needs one room category that is free all the time and big enough; when there is none, the nights of the best one */
export function closedNights(p: { bookedDates?: string[]; roomTypes?: { guests?: number; bookedDates?: string[] }[] }, nights: string[], people = 0): string[] {
  const whole = bookedSet(p.bookedDates), rooms = p.roomTypes ?? [], fits = rooms.filter(r => !r.guests || r.guests >= people)
  const each = (fits.length ? fits : rooms).map(r => { const own = bookedSet(r.bookedDates); return nights.filter(n => whole.has(n) || own.has(n)) })
  return each.length ? each.reduce((a, b) => (b.length < a.length ? b : a)) : nights.filter(n => whole.has(n))
}

/** Max guests a property takes, read from its "12-25 Guests" text (largest number). null = unknown */
export function capacityOf(guests?: string): number | null {
  const nums = (guests ?? '').match(/\d+/g)?.map(Number) ?? []
  return nums.length ? Math.max(...nums) : null
}


// Shown (whole, on a neutral background) when a property has no photo yet
export const NO_PHOTO = '/Images/no-photo.jpg' // Basera logo: shown until the admin adds the property's own photos

const showPlaceholder = (img: HTMLImageElement) => {
  if (img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = NO_PHOTO
  img.style.objectFit = 'contain'
}

// visually hidden but read by Google and screen readers
const SR_ONLY: React.CSSProperties = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0 }

export default function PropertyGallery({ stay, ids }: { stay?: { checkIn: string; checkOut: string; guestsMin?: number; guests?: string } | null; ids?: string[] }) {
  const router = useRouter()
  const content = useContent()
  const t = useT()
  const nights = stay ? stayNights(stay.checkIn, stay.checkOut) : []
  const SK = stayTypesOf(content?.stayTypes)
  const properties = (Array.isArray(content?.properties) ? content.properties : [])
    .filter(p => !ids || ids.includes(p.id))
    .map(p => {
      const clash = closedNights(p, nights, stay?.guestsMin)
      const cap = capacityOf(p.guests)
      const tooSmall = !!stay?.guestsMin && cap !== null && stay.guestsMin > cap
      return { tooSmall, cap, id: p.id, title: p.cardTitle || p.title, location: p.cardLocation || p.location, price: (p.cardPrice || p.price).trim().replace(/^(?=₹)/, 'Starting From ') /* a card shows only the starting price */, bedrooms: p.bedrooms, bathrooms: p.bathrooms, beds: p.beds ?? 0, image: p.coverImage || p.images?.[0] || NO_PHOTO, imageAlt: photoAlt(p, p.coverImage || p.images?.[0], 1, true), noPhoto: !(p.coverImage || p.images?.[0]), raw: p, unavailable: (nights.length > 0 && clash.length > 0) || tooSmall, clash }
    })
    // when searching, show available farmhouses first
    .sort((a, b) => Number(a.unavailable) - Number(b.unavailable))
  const fmt = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  // "11-15" → "11–15 guests", "70+" → "70+ guests"
  const groupText = stay?.guests ? `${stay.guests.replace('-', '–')} ${stay.guests === '1' ? t('gallery.wordGuest') : t('gallery.wordGuests')}` : `${stay?.guestsMin ?? ''} ${t('gallery.wordGuests')}`

  const contact = usePrimaryContact()

  // Horizontal row: show/hide the arrows depending on whether there is more to scroll
  const rowRef = useRef<HTMLDivElement>(null)
  const [canScroll, setCanScroll] = useState({ left: false, right: false })
  const updateArrows = useCallback(() => {
    const el = rowRef.current
    if (!el) return
    setCanScroll({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }, [])
  useEffect(() => {
    updateArrows()
    window.addEventListener('resize', updateArrows)
    return () => window.removeEventListener('resize', updateArrows)
  }, [updateArrows, properties.length])
  // one click = one screen of cards
  const scrollByPage = (dir: 1 | -1) => {
    const el = rowRef.current
    if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: 'smooth' })
  }

  const handleCheckAvailability = (propertyId: string) => {
    // carry the searched dates / group size so the property's enquiry form is pre-filled
    const q = new URLSearchParams()
    if (stay?.checkIn && stay.checkOut) { q.set('checkIn', stay.checkIn); q.set('checkOut', stay.checkOut) }
    if (stay?.guests) q.set('guests', stay.guests)
    router.push(`${propertyPath({ id: propertyId }, content?.properties ?? [])}${q.size ? `?${q}` : ''}`)
  }

  return (
    <section 
      className="pg-gallery"
      style={{
        padding: '2rem clamp(1rem, 4vw, 2rem)',
        background: 'transparent',
        position: 'relative',
        zIndex: 10,
        minHeight: 'auto',
        boxSizing: 'border-box'
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: ROW_CSS }} />
      {!ids && (() => { const h = t('gallery.listTitle').trim(); return (
        <h2 className={h ? undefined : 'sr-only'} style={h ? { textAlign: 'center', fontSize: 'clamp(1.4rem, 3vw, 2rem)', fontWeight: 600, color: '#1f3d2b', margin: '0 0 1.25rem' } : SR_ONLY}>
          {h || 'Our farmhouses'}
        </h2>) })()}
      <div className="pg-wrap">
      {/* arrows only when the row is wider than the screen (hidden on touch screens, where swiping is natural) */}
      {canScroll.left && <button type="button" className="pg-arrow pg-left" aria-label={t('gallery.ariaPrevProps')} onClick={() => scrollByPage(-1)}>‹</button>}
      {canScroll.right && <button type="button" className="pg-arrow pg-right" aria-label={t('gallery.ariaMoreProps')} onClick={() => scrollByPage(1)}>›</button>}
      <div ref={rowRef} className="pg-row" onScroll={updateArrows}>
        {/* content loaded but nothing to list: say so instead of leaving a blank gap */}
        {Array.isArray(content?.properties) && properties.length === 0 && (
          <div style={{ flex: '1 1 100%', textAlign: 'center', padding: '2.5rem 1rem', background: '#ffffff', border: '1px solid rgba(0, 0, 0, 0.08)', borderRadius: '16px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', color: '#374151' }}>
            <p style={{ margin: '0 0 0.4rem', fontSize: '1.125rem', fontWeight: 600, color: '#111827' }}>{t('gallery.emptyTitle')}</p>
            <p style={{ margin: 0, fontSize: '0.95rem', lineHeight: 1.6 }}>
              {t('gallery.emptyBefore')} <a href={`tel:${contact.tel}`} style={{ color: '#15803d', fontWeight: 600, whiteSpace: 'nowrap' }}>{contact.display}</a> / <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer" style={{ color: '#15803d', fontWeight: 600 }}>{t('gallery.emptyWhatsapp')}</a> {t('gallery.emptyAfter')}
            </p>
          </div>
        )}
        {properties.map((property) => (
          <div
            key={property.id}
            className="pg-card"
            onClick={() => handleCheckAvailability(property.id)}
            style={{
              opacity: property.unavailable ? 0.75 : 1,
              background: '#ffffff',
              borderRadius: '16px',
              overflow: 'hidden',
              boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
              border: '1px solid rgba(0, 0, 0, 0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.boxShadow = '0 20px 25px rgba(0, 0, 0, 0.15)';
              e.currentTarget.style.transform = 'translateY(-4px)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.boxShadow = '0 4px 6px rgba(0, 0, 0, 0.1)';
              e.currentTarget.style.transform = 'translateY(0)';
            }}
          >
            {/* Image Section */}
            <div 
              style={{
                position: 'relative',
                width: '100%',
                height: '250px',
                overflow: 'hidden',
                borderTopLeftRadius: '16px',
                borderTopRightRadius: '16px',
                background: '#ffffff'
              }}
            >
              <img
                src={img(property.image, 828)} srcSet={imgSet(property.image, 1080)} sizes="(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 300px"
                alt={property.imageAlt}
                loading="lazy"
                decoding="async"
                // a photo that fails to load is replaced by the same placeholder
                // (ref: catches a photo that already failed before the page became interactive)
                ref={(el) => { if (el && el.complete && el.naturalWidth === 0) showPlaceholder(el) }}
                onError={(e) => showPlaceholder(e.currentTarget)}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: property.noPhoto ? 'contain' : 'cover',
                  display: 'block',
                  filter: property.unavailable ? 'grayscale(1) brightness(0.55)' : 'none'
                }}
              />
              {nights.length > 0 && !property.unavailable && (
                <div style={{ position: 'absolute', top: 12, right: 12, background: '#15803d', color: 'white', padding: '5px 12px', borderRadius: 999, fontSize: '0.8rem', fontWeight: 600, fontFamily: 'sans-serif', zIndex: 2 }}>
                  {t('gallery.badgeAvailable')}
                </div>
              )}
              {property.unavailable && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, color: 'white', textAlign: 'center', padding: 16, fontFamily: 'sans-serif', zIndex: 2 }}>
                  <span style={{ background: 'rgba(185,28,28,0.95)', padding: '7px 16px', borderRadius: 999, fontWeight: 700, fontSize: '0.95rem', letterSpacing: '0.02em' }}>{property.tooSmall ? t('gallery.badgeTooSmall', { group: groupText }) : t('gallery.badgeUnavailable')}</span>
                  {!property.tooSmall && property.clash.length > 0 && <span style={{ fontSize: '0.8rem', opacity: 0.9 }}>{t('gallery.bookedPrefix')} {property.clash.slice(0, 4).map(fmt).join(', ')}{property.clash.length > 4 ? ' ' + t('gallery.bookedMore', { n: property.clash.length - 4 }) : ''}</span>}
                  {property.tooSmall && <>
                    <span style={{ fontSize: '0.85rem', lineHeight: 1.45, maxWidth: 280 }}>{t('gallery.tooSmallNote', { group: groupText })}</span>
                    <a href={`tel:${contact.tel}`} onClick={e => e.stopPropagation()} style={{ marginTop: 4, background: '#15803d', color: 'white', padding: '7px 18px', borderRadius: 999, fontWeight: 700, fontSize: '0.9rem', textDecoration: 'none' }}>{t('gallery.callUs')}</a>
                  </>}
                </div>
              )}
              {property.price.trim() && <div 
                style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '12px',
                  background: 'rgba(0, 0, 0, 0.8)',
                  color: 'white',
                  padding: '6px 12px',
                  borderRadius: '4px',
                  fontSize: '0.875rem',
                  fontWeight: '600',
                  letterSpacing: '0.01em',
                  textTransform: 'none',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}
              >
                {property.price}
              </div>}
            </div>

            {/* Details */}
            <div style={{ padding: '1.25rem' }}>
              <div style={{ marginBottom: '0.25rem', lineHeight: '1.4', fontSize: '1.125rem', fontFamily: 'sans-serif' }}>
              <h3 
                style={{
                  display: 'inline',
                  fontWeight: '600',
                  fontSize: 'inherit',
                  margin: 0,
                  color: '#111827',
                  lineHeight: 'inherit',
                  fontFamily: 'inherit'
                }}
              >
                {/* real link (Google follows it); a click anywhere else on the card still opens the property */}
                <Link href={propertyPath(property, content?.properties ?? [])} className="pg-card-title" onClick={e => { e.stopPropagation(); e.preventDefault(); handleCheckAvailability(property.id) }} style={{ color: 'inherit', textDecoration: 'none' }}>
                  {property.title}
                </Link>
              </h3>{(() => { const k = stayTypesOf(content?.stayTypes).get(stayKind(property.raw, content?.stayTypes ?? null)); return k.showTag && (k.icon || k.one) ? <span style={{ display: 'inline-block', marginLeft: '0.45em', padding: '0.12em 0.6em', fontSize: '0.72em', fontWeight: 600, lineHeight: 1.5, color: k.color, background: k.soft, border: `1px solid ${k.color}33`, borderRadius: 999, whiteSpace: 'nowrap', verticalAlign: '0.12em' }}>{k.icon}{k.icon && k.one ? ' ' : ''}{k.one}</span> : null })()}
              </div>
              <p 
                style={{
                  color: '#6B7280',
                  fontSize: '0.875rem',
                  marginBottom: '0.75rem',
                  fontFamily: 'sans-serif'
                }}
              >
                {property.location}
              </p>
              {/* searched with dates and guests: what this stay costs */}
              {stay?.guests && nights.length > 0 && !property.unavailable && <div style={{ marginBottom: '0.75rem' }}><Estimate p={property.raw} checkIn={stay.checkIn} checkOut={stay.checkOut} guests={stay.guests} /></div>}

              <div 
                style={{
                  display: 'flex',
                  gap: '0.75rem',
                  marginBottom: '1rem',
                  flexWrap: 'wrap'
                }}
              >
                <span 
                  style={{
                    padding: '4px 12px',
                    background: '#f3f4f6',
                    borderRadius: '4px',
                    fontSize: '0.875rem',
                    fontWeight: '500',
                    color: '#374151',
                    fontFamily: 'sans-serif'
                  }}
                >
                  {property.bedrooms} {t(property.bedrooms === 1 ? 'gallery.wordBedroom' : 'gallery.wordBedrooms')}
                </span>
                <span 
                  style={{
                    padding: '4px 12px',
                    background: '#f3f4f6',
                    borderRadius: '4px',
                    fontSize: '0.875rem',
                    fontWeight: '500',
                    color: '#374151',
                    fontFamily: 'sans-serif'
                  }}
                >
                  {property.bathrooms} {t(property.bathrooms === 1 ? 'gallery.wordBathroom' : 'gallery.wordBathrooms')}
                </span>
                {!!property.beds && property.beds > 0 && <span style={{ padding: '4px 12px', background: '#f3f4f6', borderRadius: '4px', fontSize: '0.875rem', fontWeight: '500', color: '#374151', fontFamily: 'sans-serif' }}>{property.beds} {t(property.beds === 1 ? 'gallery.wordBed' : 'gallery.wordBeds')}</span>}
              </div>

              <PlatformBadges compact property={property.raw} title={property.title} style={{ marginBottom: '0.9rem' }} />

            <button className="pg-cta" 
                onClick={(e) => {
                  e.stopPropagation();
                  if (property.tooSmall) { window.location.href = `tel:${contact.tel}`; return }
                  handleCheckAvailability(property.id);
                }}
                style={{
                  width: '100%',
                  border: '1px solid #D1D5DB',
                  borderRadius: '8px',
                  padding: '0.5rem',
                  fontSize: '0.875rem',
                  fontWeight: '500',
                color: '#111111',
                background: 'transparent',
                  cursor: 'pointer',
                  transition: 'all 0.3s ease',
                  fontFamily: 'sans-serif'
                }}
                onMouseOver={(e) => {
                e.currentTarget.style.background = '#111111';
                e.currentTarget.style.color = 'white';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = '#111111';
                }}
              >
                {property.tooSmall ? t('gallery.ctaTooSmall') : property.unavailable ? t('gallery.ctaUnavailable') : t('gallery.ctaCheck')}
              </button>
            </div>
          </div>
        ))}
      </div>
      </div>

      {/* Responsive Design */}
      <style jsx>{`
        /* Gallery page responsive styles */
        @media (max-width: 1024px) {
          .pg-gallery {
            padding: 1.5rem 1rem !important;
          }
          div[style*="gridTemplateColumns: repeat(auto-fit, minmax(280px, 1fr))"] {
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)) !important;
            gap: 2rem !important;
          }
        }
        
        @media (max-width: 768px) {
          .pg-gallery {
            padding: 1.5rem 0.75rem !important;
          }
          div[style*="gridTemplateColumns: repeat(auto-fit, minmax(280px, 1fr))"] {
            grid-template-columns: 1fr !important;
            gap: 1.5rem !important;
            max-width: 100% !important;
            width: 100% !important;
          }
          
          h2[style*="fontSize: clamp(2rem, 5vw, 3rem)"] {
            font-size: clamp(1.5rem, 4vw, 2.5rem) !important;
          }
          
          div[style*="height: 250px"] {
            height: 200px !important;
          }
          
          div[style*="padding: 1.25rem"] {
            padding: 1rem !important;
          }
        }
        
        @media (max-width: 480px) {
          .pg-gallery {
            padding: 1.25rem 0.75rem !important;
          }
          div[style*="gridTemplateColumns: repeat(auto-fit, minmax(280px, 1fr))"] {
            grid-template-columns: 1fr !important;
            gap: 1rem !important;
            max-width: 100% !important;
            width: 100% !important;
          }
          
          h2[style*="fontSize: clamp(2rem, 5vw, 3rem)"] {
            font-size: clamp(1.25rem, 3vw, 2rem) !important;
          }
          
          div[style*="height: 250px"] {
            height: 180px !important;
          }
          
          div[style*="padding: 1.25rem"] {
            padding: 0.75rem !important;
          }
          
          h3[style*="fontSize: 1.125rem"] {
            font-size: 1rem !important;
          }
          
          p[style*="fontSize: 0.875rem"] {
            font-size: 0.8rem !important;
          }
          
          span[style*="fontSize: 0.875rem"] {
            font-size: 0.75rem !important;
          }
          
          button[style*="fontSize: 0.875rem"] {
            font-size: 0.8rem !important;
          }
        }
        
        @media (max-width: 360px) {
          .pg-gallery {
            padding: 1rem 0.5rem !important;
          }
          div[style*="gridTemplateColumns: repeat(auto-fit, minmax(280px, 1fr))"] {
            grid-template-columns: 1fr !important;
            gap: 0.75rem !important;
            max-width: 100% !important;
            width: 100% !important;
          }
          
          h2[style*="fontSize: clamp(2rem, 5vw, 3rem)"] {
            font-size: clamp(1rem, 3vw, 1.5rem) !important;
          }
          
          div[style*="height: 250px"] {
            height: 160px !important;
          }
          
          div[style*="padding: 1.25rem"] {
            padding: 0.5rem !important;
          }
          
          h3[style*="fontSize: 1.125rem"] {
            font-size: 0.9rem !important;
            line-height: 1.3 !important;
          }
          
          p[style*="fontSize: 0.875rem"] {
            font-size: 0.75rem !important;
          }
          
          span[style*="fontSize: 0.875rem"] {
            font-size: 0.8rem !important;
            padding: 2px 8px !important;
          }
          
          button[style*="fontSize: 0.875rem"] {
            font-size: 0.75rem !important;
            padding: 0.4rem !important;
          }
          
          div[style*="padding: 6px 12px"] {
            padding: 4px 8px !important;
            font-size: 0.8rem !important;
          }
        }
      `}</style>
    </section>
  );
}
