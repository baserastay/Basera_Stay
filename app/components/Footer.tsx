'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { usePrimaryContact, useSiteDetails, useSiteText } from '@/lib/contactInfo'
import { useT } from '@/lib/texts'

const Footer = () => {
  // "Go to Admin" only on the Contact page
  const showAdmin = usePathname()?.toLowerCase() === '/contact'
  // phone / WhatsApp come from Admin → "Send Us a Message" (first phone)
  const contact = usePrimaryContact()
  const text = useSiteText()
  const t = useT()
  const site = useSiteDetails() // brand, email, Instagram, copyright: editable in Admin → Send Us a Message
  return (
    <>
      <style jsx>{`
        @media (max-width: 768px) {
          .footer-grid {
            grid-template-columns: 1fr !important;
            gap: 2rem !important;
            padding: 2rem 1rem !important;
            text-align: center !important;
          }
          .footer-logo img {
            margin: 0 auto;
          }
          .footer-links,
          .footer-actions {
            align-items: center !important;
          }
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
            maxWidth: '960px',
            margin: '0 auto',
            padding: '2.5rem 1.5rem',
            display: 'grid',
            gridTemplateColumns: '1fr auto auto',
            gap: '2.5rem',
            alignItems: 'start',
          }}
        >
          {/* Brand */}
 <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
  <h2 className="footer-logo" style={{ margin: 0 }}>
    <Link href="/" style={{ display: 'inline-block' }}>
      <img
        src="/Images/basera-stays-logo-dark.png"
        alt={site.footerBrand || "Basera Stay's"}
        style={{ width: '110px', height: 'auto', display: 'block' }}
      />
    </Link>
  </h2>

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
            <Link className="ft-link" href="/Gallery" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerFarmhouse')}
            </Link>
            <Link className="ft-link" href="/contact" style={{ fontSize: '0.9rem', color: '#333', textDecoration: 'none' }}>
              {t('site.footerContact')}
            </Link>
          </div>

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
