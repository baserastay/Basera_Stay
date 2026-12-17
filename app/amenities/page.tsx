'use client'

import Navigation from '@/app/components/Navigation'
import Footer from '@/app/components/Footer'
import ScrollToTopButton from '@/app/components/ScrollToTopButton'
import Link from 'next/link'
import { useT } from '@/lib/texts'
import ExploreLinks from '@/app/components/ExploreLinks'

export default function AmenitiesPage() {
  const t = useT()
  return (
    <div style={{ 
      minHeight: '100vh', 
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    }}>
      <Navigation />
      
      {/* Hero Section */}
      <section style={{
        background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
        padding: '6rem 2rem 4rem',
        textAlign: 'center',
        color: 'white'
      }}>
        <h1 style={{
          fontSize: 'clamp(2rem, 5vw, 3.5rem)',
          fontWeight: '700',
          marginBottom: '1rem',
          textShadow: '0 2px 10px rgba(0, 0, 0, 0.2)'
        }}>
          {t('amenities.heroTitle')}
        </h1>
        <p style={{
          fontSize: 'clamp(1rem, 2.5vw, 1.5rem)',
          maxWidth: '800px',
          margin: '0 auto',
          opacity: 0.95
        }}>
          {t('amenities.heroSubtitle')}
        </p>
      </section>

      {/* Main Amenities Section */}
      <section style={{
        padding: '4rem 1rem',
        maxWidth: '1200px',
        margin: '0 auto'
      }}>
        {t('amenities.mainTitle').trim() && (
          <h2 style={{ textAlign: 'center', fontSize: 'clamp(1.75rem, 4vw, 2.5rem)', fontWeight: 700, color: '#1f3d2b', margin: '0 0 2.5rem' }}>
            {t('amenities.mainTitle')}
          </h2>
        )}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '2rem',
          marginBottom: '4rem'
        }}>
          {[
            {
              icon: '🏊',
              title: t('amenities.main1Title'),
              description: t('amenities.main1Text')
            },
            {
              icon: '🌳',
              title: t('amenities.main2Title'),
              description: t('amenities.main2Text')
            },
            {
              icon: '❄️',
              title: t('amenities.main3Title'),
              description: t('amenities.main3Text')
            },
            {
              icon: '🍖',
              title: t('amenities.main4Title'),
              description: t('amenities.main4Text')
            },
            {
              icon: '🍳',
              title: t('amenities.main5Title'),
              description: t('amenities.main5Text')
            },
            {
              icon: '📡',
              title: t('amenities.main6Title'),
              description: t('amenities.main6Text')
            }
          ].map((amenity, index) => (
            <div key={index} style={{
              background: 'white',
              padding: '2.5rem',
              borderRadius: '16px',
              boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
              transition: 'all 0.3s ease'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-8px)';
              e.currentTarget.style.boxShadow = '0 12px 35px rgba(0, 0, 0, 0.15)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 20px rgba(0, 0, 0, 0.1)';
            }}>
              <div style={{
                fontSize: '4rem',
                marginBottom: '1.5rem',
                textAlign: 'center'
              }}>
                {amenity.icon}
              </div>
              <h3 style={{
                fontSize: '1.5rem',
                fontWeight: '600',
                marginBottom: '1rem',
                color: '#1a202c',
                textAlign: 'center'
              }}>
                {amenity.title}
              </h3>
              <p style={{
                color: '#4a5568',
                lineHeight: '1.7',
                fontSize: '1rem',
                textAlign: 'center'
              }}>
                {amenity.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Additional Features Section */}
      <section style={{
        background: '#f8fafc',
        padding: '4rem 1rem'
      }}>
        <div style={{
          maxWidth: '1200px',
          margin: '0 auto'
        }}>
          <h2 style={{
            fontSize: '2.5rem',
            fontWeight: '700',
            textAlign: 'center',
            marginBottom: '1rem',
            color: '#1a202c'
          }}>
            {t('amenities.extraTitle')}
          </h2>
          <div style={{
            width: '100px',
            height: '4px',
            background: 'linear-gradient(90deg, #2a5139 0%, #1f3d2b 100%)',
            margin: '0 auto 3rem',
            borderRadius: '2px'
          }}></div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
            gap: '1.5rem'
          }}>
            {[
              t('amenities.extra1'),
              t('amenities.extra2'),
              t('amenities.extra3'),
              t('amenities.extra4'),
              t('amenities.extra5'),
              t('amenities.extra6'),
              t('amenities.extra7'),
              t('amenities.extra8'),
              t('amenities.extra9'),
              t('amenities.extra10'),
              t('amenities.extra11'),
              t('amenities.extra12')
            ].map((feature, index) => (
              <div key={index} style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                padding: '1.25rem 1.5rem',
                background: 'white',
                borderRadius: '10px',
                transition: 'all 0.3s ease',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.transform = 'translateX(5px)';
                e.currentTarget.style.boxShadow = '0 4px 15px rgba(0, 0, 0, 0.1)';
                e.currentTarget.style.background = '#f0f4f8';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.transform = 'translateX(0)';
                e.currentTarget.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.05)';
                e.currentTarget.style.background = 'white';
              }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}>
                  <span style={{ color: 'white', fontSize: '1.2rem' }}>✓</span>
                </div>
                <span style={{ fontSize: '1rem', color: '#2d3748', fontWeight: '500' }}>{feature}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features by Category */}
      <section style={{
        padding: '4rem 1rem',
        maxWidth: '1200px',
        margin: '0 auto'
      }}>
        <h2 style={{
          fontSize: '2.5rem',
          fontWeight: '700',
          textAlign: 'center',
          marginBottom: '3rem',
          color: '#1a202c'
        }}>
          {t('amenities.categoryTitle')}
        </h2>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '2rem'
        }}>
          {/* Comfort & Privacy */}
          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1.5rem',
              color: '#2a5139'
            }}>
              {t('amenities.luxuryTitle')}
            </h3>
            <ul style={{
              listStyle: 'none',
              padding: 0,
              margin: 0
            }}>
              {[t('amenities.luxury1'), t('amenities.luxury2'), t('amenities.luxury3'), t('amenities.luxury4'), t('amenities.luxury5')].map((item, i) => (
                <li key={i} style={{
                  padding: '0.75rem 0',
                  borderBottom: i < 4 ? '1px solid #e5e7eb' : 'none',
                  color: '#4a5568',
                  fontSize: '1rem'
                }}>
                  ✓ {item}
                </li>
              ))}
            </ul>
          </div>

          {/* Entertainment */}
          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1.5rem',
              color: '#2a5139'
            }}>
              {t('amenities.funTitle')}
            </h3>
            <ul style={{
              listStyle: 'none',
              padding: 0,
              margin: 0
            }}>
              {[t('amenities.fun1'), t('amenities.fun2'), t('amenities.fun3'), t('amenities.fun4'), t('amenities.fun5')].map((item, i) => (
                <li key={i} style={{
                  padding: '0.75rem 0',
                  borderBottom: i < 4 ? '1px solid #e5e7eb' : 'none',
                  color: '#4a5568',
                  fontSize: '1rem'
                }}>
                  ✓ {item}
                </li>
              ))}
            </ul>
          </div>

          {/* Outdoor Activities */}
          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1.5rem',
              color: '#2a5139'
            }}>
              {t('amenities.outdoorTitle')}
            </h3>
            <ul style={{
              listStyle: 'none',
              padding: 0,
              margin: 0
            }}>
              {[t('amenities.outdoor1'), t('amenities.outdoor2'), t('amenities.outdoor3'), t('amenities.outdoor4'), t('amenities.outdoor5')].map((item, i) => (
                <li key={i} style={{
                  padding: '0.75rem 0',
                  borderBottom: i < 4 ? '1px solid #e5e7eb' : 'none',
                  color: '#4a5568',
                  fontSize: '1rem'
                }}>
                  ✓ {item}
                </li>
              ))}
            </ul>
          </div>

          {/* Safety & Security */}
          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1.5rem',
              color: '#2a5139'
            }}>
              {t('amenities.safetyTitle')}
            </h3>
            <ul style={{
              listStyle: 'none',
              padding: 0,
              margin: 0
            }}>
              {[t('amenities.safety1'), t('amenities.safety2'), t('amenities.safety3'), t('amenities.safety4'), t('amenities.safety5')].map((item, i) => (
                <li key={i} style={{
                  padding: '0.75rem 0',
                  borderBottom: i < 4 ? '1px solid #e5e7eb' : 'none',
                  color: '#4a5568',
                  fontSize: '1rem'
                }}>
                  ✓ {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      {/* Where these amenities are: links to each farmhouse and the party page */}
      <ExploreLinks titleKey="explore.amenitiesTitle" farms pages={[['/farmhouse-for-party-in-gurgaon', 'explore.toParty'], ['/contact', 'explore.toContact']]} />

      <section style={{
        background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
        padding: '5rem 1rem',
        textAlign: 'center',
        color: 'white'
      }}>
        <h2 style={{
          fontSize: 'clamp(2rem, 4vw, 3rem)',
          fontWeight: '700',
          marginBottom: '1.5rem'
        }}>
          {t('amenities.ctaTitle')}
        </h2>
        <p style={{
          fontSize: 'clamp(1rem, 2vw, 1.3rem)',
          marginBottom: '2.5rem',
          maxWidth: '700px',
          margin: '0 auto 2.5rem'
        }}>
          {t('amenities.ctaText')}
        </p>
        <div style={{
          display: 'flex',
          gap: '1.5rem',
          justifyContent: 'center',
          flexWrap: 'wrap'
        }}>
          <Link href="/farmhouses-in-gurgaon">
            <button style={{
              background: 'white',
              color: '#2a5139',
              padding: '1rem 2.5rem',
              borderRadius: '8px',
              fontSize: '1.1rem',
              fontWeight: '600',
              border: 'none',
              cursor: 'pointer',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 15px rgba(0, 0, 0, 0.2)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.3)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 15px rgba(0, 0, 0, 0.2)';
            }}>
              {t('amenities.ctaBook')}
            </button>
          </Link>
          <Link href="/farmhouses-in-gurgaon">
            <button style={{
              background: 'transparent',
              color: 'white',
              padding: '1rem 2.5rem',
              borderRadius: '8px',
              fontSize: '1.1rem',
              fontWeight: '600',
              border: '2px solid white',
              cursor: 'pointer',
              transition: 'all 0.3s ease'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = 'white';
              e.currentTarget.style.color = '#2a5139';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'white';
            }}>
              {t('amenities.ctaPhotos')}
            </button>
          </Link>
        </div>
      </section>

      <Footer />
      <ScrollToTopButton />
    </div>
  )
}

