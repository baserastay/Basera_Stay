'use client'

import React from 'react'
import { propertyPath } from '@/lib/urls'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { usePrimaryContact, useSiteDetails, useSiteText } from '@/lib/contactInfo'
import { useT } from '@/lib/texts'
import { useContent } from '@/lib/useContent'

const Footer = () => {
  // "Go to Admin" only on the Contact page
  const showAdmin = usePathname()?.toLowerCase() === '/contact'
  // phone / WhatsApp come from Admin → "Send Us a Message" (first phone)
  const contact = usePrimaryContact()
  const text = useSiteText()
  const t = useT()
  const site = useSiteDetails() // brand, email, Instagram, copyright: editable in Admin → Send Us a Message
  // every visible property, linked by its card title — real links Google follows to each property page
  const content = useContent()
  const farms = (content?.properties ?? []).filter(p => !p.hidden && p.id)
  return (
    <>
      <style jsx>{`
        @media (max-width: 768px) {
          /* phone: logo on top, Quick Links (left) and Get in Touch (right) side by side, email full width below */
          .footer-grid {
            grid-template-columns: auto auto !important;
            justify-content: space-evenly; /* the two columns sit with equal space on both sides */
            gap: 1.75rem 1rem !important;
            padding: 2rem 1.25rem !important;
          }
          /* farmhouse list: full width, below Quick Links + Get in Touch (which stay side by side) */
          .footer-grid > .footer-farms {
            grid-column: 1 / -1;
            order: 5;
          }
          .footer-grid > :first-child {
            grid-column: 1 / -1;
            text-align: center;
          }
          .footer-logo img {
            margin: 0 auto;
          }
          .footer-links,
          .footer-actions {
            align-items: flex-start !important;
            gap: 0.15rem !important;
          }
          .footer-links :global(.ft-link),
          .footer-actions :global(.ft-link) {
            min-height: 40px;
            display: inline-flex !important;
            align-items: center;
            justify-content: flex-start !important;
            padding: 0 !important; /* line up with the column heading */
          }
          .footer-actions :global(.ft-mail-col) {
            display: none !important;
          }
          .ft-mail-row {
            display: flex !important;
            margin-top: -1rem; /* email sits just below the links */
          }
        }
        .ft-mail-row {
          display: none;
          grid-column: 1 / -1;
          justify-content: center;

        }
      `}</style>

      <footer
        style={{
          backgroundColor: '#efe9e1',
          borderTop: '1px solid rgba(0,0,0,0.1)',
          marginTop: '3rem',
          fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          color: '#333',
        }}
      >
        <div
          className="footer-grid"
          style={{
            maxWidth: farms.length ? '1120px' : '960px',
            margin: '0 auto',
            padding: '2.5rem 1.5rem',
            display: 'grid',
            gridTemplateColumns: farms.length ? 'minmax(200px, 1fr) auto auto auto' : '1fr auto auto',
            gap: '2.5rem',
            alignItems: 'start',
          }}
        >
          {/* Brand */}
 <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
  <div className="footer-logo" style={{ margin: 0 }}>
    <Link href="/" style={{ display: 'inline-block' }}>
      <img
        src="/Images/basera-stays-logo-dark-240.png" width={110} height={89} loading="lazy" decoding="async"
        alt={site.footerBrand || "Basera Stay's"}
        style={{ width: '110px', height: 'auto', display: 'block' }}
      />
    </Link>
  </div>

  <p
    style={{
      fontSize: '1.3rem',        // smaller text
      fontWeight: '300',         // thinner font
      letterSpacing: '0.09em',
      color: '#5a5a5a',
      lineHeight: 1.5,
      margin: 0,
    }}
  >
    {text.tagline}
    {text.taglineNote && <><br />( {text.taglineNote} )</>}
  </p>
</div>


          {/* Quick Links */}
          <div
            className="footer-links"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
              alignItems: 'flex-start',
            }}
          >
            <span
              style={{
                fontSize: '0.85rem',
                fontWeight: '700',
                color: '#000000',
                letterSpacing: '0.09em',
                textTransform: 'uppercase',
                marginBottom: '0.25rem',
              }}
            >
              {t('site.footerQuickLinks')}
            </span>
            <Link className="ft-link" href="/" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerHome')}
            </Link>
            <Link className="ft-link" href="/farmhouses-in-gurgaon" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerFarmhouse')}
            </Link>
            <Link className="ft-link" href="/farmhouse-for-party-in-gurgaon" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerParty')}
            </Link>
            <Link className="ft-link" href="/amenities" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerAmenities')}
            </Link>
            <Link className="ft-link" href="/contact" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerContact')}
            </Link>
          </div>

          {/* Our farmhouses: one link per property */}
          {farms.length > 0 && (
            <div className="footer-links footer-farms" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start', maxWidth: 260 }}>
              <span style={{ fontSize: '0.85rem', fontWeight: '700', color: '#000000', letterSpacing: '0.09em', textTransform: 'uppercase', marginBottom: '0.25rem' }}>{t('site.footerFarms')}</span>
              {farms.map(p => (
                <Link key={p.id} className="ft-link" href={propertyPath(p, content?.properties ?? [])} style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
                  {(p.cardTitle || p.title).trim()}
                </Link>
              ))}
            </div>
          )}

          {/* Contact */}
          <div
            className="footer-actions"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
              alignItems: 'flex-start',
            }}
          >
            <span
              style={{
                fontSize: '0.85rem',
                fontWeight: '700',
                color: '#000000',
                letterSpacing: '0.09em',
                textTransform: 'uppercase',
                marginBottom: '0.25rem',
              }}
            >
              {t('site.footerGetInTouch')}
            </span>
            <a className="ft-link"
              href={contact.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: '0.9rem',
                color: '#333',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              {t('site.footerWhatsapp')}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="#25D366" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3Z"/></svg>
            </a>
            <a className="ft-link"
              href={`tel:${contact.tel}`}
              style={{
                fontSize: '0.9rem',
                color: '#333',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              {t('site.footerCall')}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>
            </a>
            <a className="ft-link"
              href={site.instagram}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: '0.9rem',
                color: '#333',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              {t('site.footerInstagram')}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E1306C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="#E1306C"/></svg>
            </a>
            <a className="ft-link ft-mail-col"
              href={`mailto:${site.email}`}
              style={{
                fontSize: '0.9rem',
                color: '#333',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              {site.email}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#EA4335" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/></svg>
            </a>
          </div>

          {/* phone only: email on its own full-width row */}
          <div className="ft-mail-row">
            <a className="ft-link"
              href={`mailto:${site.email}`}
              style={{
                fontSize: '0.9rem',
                color: '#333',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              {site.email}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#EA4335" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/></svg>
            </a>
          </div>
        </div>

        {/* Bottom */}
        <div
          style={{
            borderTop: '1px solid rgba(0,0,0,0.06)',
            padding: '1rem 1.5rem',
            textAlign: 'center',
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: '0.8rem',
              color: '#666',
              letterSpacing: '0.02em',
            }}
          >
            {site.copyright}
          </p>
          {showAdmin && (
          <a
            href="/admin"
            style={{
              display: 'inline-block',
              marginTop: '0.75rem',
              padding: '0.5rem 1.25rem',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: 'white',
              background: '#15803d',
              borderRadius: '8px',
              textDecoration: 'none',
            }}
          >
            {t('site.footerAdmin')}
          </a>
          )}
        </div>
      </footer>
    </>
  )
}

export default Footer
