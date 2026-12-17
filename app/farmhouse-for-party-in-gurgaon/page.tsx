'use client'
import { img, imgSet } from '@/lib/img'

import Navigation from '@/app/components/Navigation'
import Footer from '@/app/components/Footer'
import ScrollToTopButton from '@/app/components/ScrollToTopButton'
import Link from 'next/link'
import { useT } from '@/lib/texts'
import PropertyGallery from '@/app/components/PropertyGallery'
import ExploreLinks from '@/app/components/ExploreLinks'

export default function PartyPage() {
  const t = useT()
  return (
    <div style={{ 
      minHeight: '100vh', 
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    }}>
      <Navigation />
      
      {/* Hero Section */}
      <section style={{
        padding: '6rem 2rem 4rem',
        textAlign: 'center',
        color: 'white',
        position: 'relative',
        overflow: 'hidden',
        minHeight: '500px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        {/* Image Background */}
        <img 
          src={img("/Images/real/aravali-farm-pool-day.jpg", 1920)} srcSet={imgSet("/Images/real/aravali-farm-pool-day.jpg", 1920)} sizes="100vw"
          alt={t('gurgaon.heroImageAlt')}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            zIndex: 0
          }}
        />
        {/* Dark overlay for better text visibility */}
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          zIndex: 1
        }}></div>

        {/* Content */}
        <div style={{
          position: 'relative',
          zIndex: 2,
          maxWidth: '1200px',
          padding: '0 1rem'
        }}>
          <h1 style={{
            fontSize: 'clamp(2rem, 5vw, 3.5rem)',
            fontWeight: '700',
            marginBottom: '1rem',
            textShadow: '0 2px 10px rgba(0, 0, 0, 0.3)'
          }}>
            {t('gurgaon.heroTitle')}
          </h1>
          <p style={{
            fontSize: 'clamp(1rem, 2.5vw, 1.5rem)',
            maxWidth: '800px',
            margin: '0 auto',
            opacity: 0.95,
            textShadow: '0 1px 5px rgba(0, 0, 0, 0.3)'
          }}>
            {t('gurgaon.heroSubtitle')}
          </p>
        </div>
      </section>

      {/* Why Choose Aravali Farm Section */}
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
            {t('gurgaon.whyTitle')}
          </h2>
        
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '2rem',
          marginBottom: '4rem'
        }}>
          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
            textAlign: 'center'
          }}>
            <div style={{
              width: '80px',
              height: '80px',
              margin: '0 auto 1.5rem',
              background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2.5rem'
            }}>
              🎉
            </div>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1rem',
              color: '#1a202c'
            }}>
              {t('gurgaon.why1Title')}
            </h3>
            <p style={{
              color: '#4a5568',
              lineHeight: '1.7',
              fontSize: '1rem'
            }}>
              {t('gurgaon.why1Text')}
            </p>
          </div>

          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
            textAlign: 'center'
          }}>
            <div style={{
              width: '80px',
              height: '80px',
              margin: '0 auto 1.5rem',
              background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2.5rem'
            }}>
              🏊
            </div>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1rem',
              color: '#1a202c'
            }}>
              {t('gurgaon.why2Title')}
            </h3>
            <p style={{
              color: '#4a5568',
              lineHeight: '1.7',
              fontSize: '1rem'
            }}>
              {t('gurgaon.why2Text')}
            </p>
          </div>

          <div style={{
            background: 'white',
            padding: '2rem',
            borderRadius: '12px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
            textAlign: 'center'
          }}>
            <div style={{
              width: '80px',
              height: '80px',
              margin: '0 auto 1.5rem',
              background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2.5rem'
            }}>
              🎵
            </div>
            <h3 style={{
              fontSize: '1.5rem',
              fontWeight: '600',
              marginBottom: '1rem',
              color: '#1a202c'
            }}>
              {t('gurgaon.why3Title')}
            </h3>
            <p style={{
              color: '#4a5568',
              lineHeight: '1.7',
              fontSize: '1rem'
            }}>
              {t('gurgaon.why3Text')}
            </p>
          </div>
        </div>
      </section>

      {/* Perfect For Section */}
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
            marginBottom: '3rem',
            color: '#1a202c'
          }}>
            {t('gurgaon.occasionsTitle')}
          </h2>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '2rem'
          }}>
            {[
              { icon: '🎂', title: t('gurgaon.occasion1Title'), desc: t('gurgaon.occasion1Text') },
              { icon: '🏢', title: t('gurgaon.occasion2Title'), desc: t('gurgaon.occasion2Text') },
              { icon: '💝', title: t('gurgaon.occasion3Title'), desc: t('gurgaon.occasion3Text') },
              { icon: '🎊', title: t('gurgaon.occasion4Title'), desc: t('gurgaon.occasion4Text') },
              { icon: '🍾', title: t('gurgaon.occasion5Title'), desc: t('gurgaon.occasion5Text') },
              { icon: '👨‍👩‍👧‍👦', title: t('gurgaon.occasion6Title'), desc: t('gurgaon.occasion6Text') }
            ].map((item, index) => (
              <div key={index} style={{
                background: 'white',
                padding: '2rem',
                borderRadius: '12px',
                boxShadow: '0 2px 15px rgba(0, 0, 0, 0.08)',
                transition: 'transform 0.3s ease',
                cursor: 'default'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.transform = 'translateY(-5px)';
                e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.15)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 2px 15px rgba(0, 0, 0, 0.08)';
              }}>
                <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>{item.icon}</div>
                <h3 style={{
                  fontSize: '1.3rem',
                  fontWeight: '600',
                  marginBottom: '0.75rem',
                  color: '#1a202c'
                }}>
                  {item.title}
                </h3>
                <p style={{
                  color: '#4a5568',
                  lineHeight: '1.6',
                  fontSize: '0.95rem'
                }}>
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section style={{
        padding: '4rem 1rem',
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
          {t('gurgaon.featuresTitle')}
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
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '1.5rem'
        }}>
          {[
            t('gurgaon.feature1'),
            t('gurgaon.feature2'),
            t('gurgaon.feature3'),
            t('gurgaon.feature4'),
            t('gurgaon.feature5'),
            t('gurgaon.feature6'),
            t('gurgaon.feature7'),
            t('gurgaon.feature8'),
            t('gurgaon.feature9'),
            t('gurgaon.feature10'),
            t('gurgaon.feature11'),
            t('gurgaon.feature12')
          ].map((feature, index) => (
            <div key={index} style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
              padding: '1rem',
              background: '#f8fafc',
              borderRadius: '8px',
              transition: 'all 0.3s ease'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = '#edf2f7';
              e.currentTarget.style.transform = 'translateX(5px)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = '#f8fafc';
              e.currentTarget.style.transform = 'translateX(0)';
            }}>
              <div style={{
                color: '#10b981',
                fontSize: '1.5rem',
                fontWeight: 'bold'
              }}>✓</div>
              <span style={{ fontSize: '1rem', color: '#2d3748' }}>{feature}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Our farmhouses for parties: real links to each property page */}
      <div style={{ background: '#f5f1eb', paddingTop: '1.5rem' }}>
        <PropertyGallery />
        <ExploreLinks titleKey="explore.partyTitle" pages={[['/amenities', 'explore.toAmenities'], ['/farmhouses-in-gurgaon', 'explore.toAll'], ['/contact', 'explore.toContact']]} />
      </div>

      {/* FAQ Section */}
      <section style={{
        background: '#f8fafc',
        padding: '4rem 1rem'
      }}>
        <div style={{
          maxWidth: '900px',
          margin: '0 auto'
        }}>
          <h2 style={{
            fontSize: '2.5rem',
            fontWeight: '700',
            textAlign: 'center',
            marginBottom: '3rem',
            color: '#1a202c'
          }}>
            {t('gurgaon.faqTitle')}
          </h2>

          <div style={{
            display: 'grid',
            gap: '1.5rem'
          }}>
            {[
              {
                q: t('gurgaon.faq1Q'),
                a: t('gurgaon.faq1A')
              },
              {
                q: t('gurgaon.faq2Q'),
                a: t('gurgaon.faq2A')
              },
              {
                q: t('gurgaon.faq3Q'),
                a: t('gurgaon.faq3A')
              },
              {
                q: t('gurgaon.faq4Q'),
                a: t('gurgaon.faq4A')
              },
              {
                q: t('gurgaon.faq5Q'),
                a: t('gurgaon.faq5A')
              },
              {
                q: t('gurgaon.faq6Q'),
                a: t('gurgaon.faq6A')
              }
            ].map((faq, index) => (
              <div key={index} style={{
                background: 'white',
                padding: '2rem',
                borderRadius: '12px',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)'
              }}>
                <h3 style={{
                  fontSize: '1.2rem',
                  fontWeight: '600',
                  marginBottom: '0.75rem',
                  color: '#1a202c'
                }}>
                  {faq.q}
                </h3>
                <p style={{
                  color: '#4a5568',
                  lineHeight: '1.7',
                  fontSize: '1rem',
                  margin: 0
                }}>
                  {faq.a}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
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
          {t('gurgaon.ctaTitle')}
        </h2>
        <p style={{
          fontSize: 'clamp(1rem, 2vw, 1.3rem)',
          marginBottom: '2.5rem',
          maxWidth: '700px',
          margin: '0 auto 2.5rem'
        }}>
          {t('gurgaon.ctaText')}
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
              {t('gurgaon.ctaBook')}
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
              {t('gurgaon.ctaGallery')}
            </button>
          </Link>
        </div>
      </section>

      <Footer />
      <ScrollToTopButton />
    </div>
  )
}

