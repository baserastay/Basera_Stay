'use client'

import MobileMenu from '@/app/components/MobileMenu'
import { useState } from 'react'
import Link from 'next/link'
import { usePrimaryContact } from '@/lib/contactInfo'
import { useT } from '@/lib/texts'

interface NavigationProps {
  // No location props needed anymore
}

const Navigationforgallery = ({}: NavigationProps) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  const contact = usePrimaryContact()
  const t = useT()

  const navItems = [
    // { name: 'Blogs', href: '#blogs' },
    // number comes from Admin → "Send Us a Message" (first phone); tapping it starts a call
    { name: t('site.navCall', { phone: contact.display }), href: '/contact' },
    ]

  const navLinkStyle = (): React.CSSProperties => ({
    fontSize: '0.875rem',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    fontWeight: '500',
    color: 'white',
    textDecoration: 'none',
    padding: '0.5rem 0',
    transition: 'all 0.3s ease',
  })

  return (
    <nav
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        background: 'transparent',
        backdropFilter: 'none',
        boxShadow: 'none',
        borderBottom: 'none',
        transition: 'all 0.3s ease',
      }}
    >
      <div
        style={{
          maxWidth: '1400px',
          margin: '0 auto',
          padding: '0 1rem 0 1rem',
        }}
      >
        <div
          className="nav-inner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            height: '80px',
          }}
        >
          {/* Logo - nav-logo for mobile pill styling (matches homepage) */}
          <div className="nav-logo" style={{
            position: 'relative',
            left: 0,
            paddingLeft: '1rem',
          }}>
            <Link href="/" style={{ display: 'flex', alignItems: 'center' }}>
              <img
                src="/Images/basera-stays-logo-white-v2-240.png" width={110} height={89}
                alt={t('site.logoAlt')}
                style={{
                  width: '110px',
                  height: 'auto',
                  objectFit: 'contain',
                  marginTop: '22px',
                  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.35))',
                  transition: 'transform 0.3s ease',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.1)')}
                onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
              />
            </Link>
          </div>

          {/* Right side - nav links */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '2rem',
            }}
            className="hidden-mobile"
          >
            {/* Nav Links */}
            {navItems.map((item) => {
              // phone numbers are plain links (tel:), pages go through next/link
              const NavLink: React.ElementType = item.href.startsWith('tel:') ? 'a' : Link
              return (
              <NavLink
                key={item.href}
                href={item.href}
                style={{
                  fontSize: '0.875rem',
                  fontFamily:
                    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                  fontWeight: '500',
                  color: 'white',
                  textDecoration: 'none',
                  padding: '0.5rem 1.5rem',
                  borderRadius: '9999px',
                  border: '1px solid white',
                  background: 'transparent',
                  transition: 'all 0.3s ease',
                  display: 'inline-block',
                  textAlign: 'center',
                  minWidth: '100px'
                }}
                onMouseOver={(e) => {
                  const target = e.target as HTMLAnchorElement
                  target.style.background = 'white'
                  target.style.border = '1px solid white'
                  target.style.color = '#111111'
                  target.style.transform = 'translateY(-1px)'
                }}
                onMouseOut={(e) => {
                  const target = e.target as HTMLAnchorElement
                  target.style.background = 'transparent'
                  target.style.border = '1px solid white'
                  target.style.color = 'white'
                  target.style.transform = 'translateY(0)'
                }}
              >
                {item.name}
              </NavLink>
              )
            })}
          </div>

          {/* Mobile Menu Button */}
          <div className="mobile-menu-button" style={{ display: 'none' }}>
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              type="button"
              aria-label={t('site.openMenu')}
              aria-haspopup="dialog"
              aria-expanded={isMobileMenuOpen}
              style={{
                color: 'white',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '0.5rem',
                minWidth: '44px',
                minHeight: '44px',
                transition: 'all 0.3s ease',
                borderRadius: '6px',
              }}
              onMouseOver={(e) => {
                const target = e.target as HTMLButtonElement
                target.style.background = 'rgba(255, 255, 255, 0.1)'
              }}
              onMouseOut={(e) => {
                const target = e.target as HTMLButtonElement
                target.style.background = 'none'
              }}
            >
              <svg
                aria-hidden="true"
                style={{ height: '24px', width: '24px', pointerEvents: 'none' }}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        <MobileMenu open={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />
      </div>
    </nav>
  )
}

export default Navigationforgallery
