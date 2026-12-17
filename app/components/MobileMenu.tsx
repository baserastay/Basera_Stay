'use client'
// Full-width mobile menu: big, easy-to-tap links + Call / WhatsApp buttons.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { useDialog } from '@/app/components/useDialog'
import { usePrimaryContact } from '@/lib/contactInfo'
import { useT } from '@/lib/texts'
import { HOTEL_TAG } from '@/lib/propertyTypes'

const LINKS = [
  { key: 'site.menuHome', href: '/', icon: '🏠' },
  { key: 'site.menuFarmhouses', href: '/farmhouses-in-gurgaon', icon: '🏡' },
  { key: 'site.navAirbnb', href: '/farmhouses-in-gurgaon?type=hotel', icon: '🏠' },
  { key: 'site.navHotel', href: `/farmhouses-in-gurgaon?type=${HOTEL_TAG}`, icon: '🏨' },
  { key: 'site.menuContact', href: '/contact', icon: '✉️' },
]

export default function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = usePathname()
  const contact = usePrimaryContact()
  const t = useT()

  // lock page scroll (html + body), keep focus inside, close with Escape, restore focus on close
  const rootRef = useRef<HTMLDivElement>(null)
  useDialog(open, onClose, rootRef)

  if (!open || typeof document === 'undefined') return null
  // Rendered on <body>: the nav gets a backdrop-filter once the page is scrolled, which would
  // otherwise turn it into the containing block and let this fixed menu scroll away with it.
  return createPortal(
    <div ref={rootRef} tabIndex={-1} className="mm-root" role="dialog" aria-modal="true" aria-label={t('site.menuTitle')} style={{ outline: 'none' }}>
      <div className="mm-backdrop" onClick={onClose} />
      <nav className="mm-panel">
        <div className="mm-head">
          <span>{t('site.menuTitle')}</span>
          <button type="button" className="mm-close" onClick={onClose} aria-label={t('site.closeMenu')}>✕</button>
        </div>
        <ul>
          {LINKS.map(l => (
            <li key={l.href}>
              <Link href={l.href} onClick={onClose} className={'mm-link' + (path === l.href ? ' on' : '')} aria-current={path === l.href ? 'page' : undefined}>
                <span aria-hidden="true">{l.icon}</span>{t(l.key)}<span className="mm-arrow" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mm-cta">
          <a href={`tel:${contact.tel}`} className="mm-btn call">{t('site.menuCall')}</a>
          <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer" className="mm-btn wa">{t('site.menuWhatsapp')}</a>
        </div>
        <p className="mm-phone">{contact.display}</p>
      </nav>
    </div>,
    document.body
  )
}
