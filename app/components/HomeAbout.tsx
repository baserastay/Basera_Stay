'use client'
// Home page "About Basera" + FAQs (Admin → Website Texts → Home page: About & FAQs).
// Plain text in the page HTML (not loaded later), so Google and AI assistants can read and quote it.
// FAQs are <details>: closed by default for visitors, but the answers are still in the HTML.
import { useT } from '@/lib/texts'
import { usePrimaryContact } from '@/lib/contactInfo'
import { faqSchema } from '@/lib/schema'
import { HOME_FAQ_COUNT } from '@/lib/texts/home'
import Link from 'next/link'

// long text in the readable system font (like the property page); headings keep the brand font
const READ = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

export default function HomeAbout() {
  const t = useT()
  const phone = usePrimaryContact().display
  const v = { phone }
  const paras = ['home.about1', 'home.about2', 'home.about3'].map(k => t(k, v).trim()).filter(Boolean)
  const faqs = Array.from({ length: HOME_FAQ_COUNT }, (_, i) => ({ question: t(`home.faq${i + 1}Q`, v).trim(), answer: t(`home.faq${i + 1}A`, v).trim() }))
    .filter(f => f.question && f.answer)
  const schema = faqSchema(faqs)

  return (
    <section aria-labelledby="home-about-title" style={{ maxWidth: 960, margin: '0 auto', padding: '3.5rem 1.25rem 2.5rem', color: '#2d2a26' }}>
      <h2 id="home-about-title" style={{ fontSize: 'clamp(1.5rem, 3vw, 2.1rem)', fontWeight: 600, textAlign: 'center', margin: '0 0 1.25rem', color: '#1f3d2b' }}>
        {t('home.aboutTitle')}
      </h2>
      {paras.map((p, i) => (
        <p key={i} style={{ fontFamily: READ, fontSize: '1.05rem', lineHeight: 1.75, margin: '0 0 1rem', color: '#4a4540' }}>{p}</p>
      ))}

      <nav aria-label={t('home.linksLabel')} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center', margin: '1.5rem 0 0' }}>
        {[['/farmhouses-in-gurgaon', 'home.linkAll'], ['/farmhouse-for-party-in-gurgaon', 'home.linkParty'], ['/amenities', 'home.linkAmenities'], ['/contact', 'home.linkContact']]
          .filter(([, k]) => t(k).trim())
          .map(([href, k]) => (
            <Link key={href} href={href} style={{ fontFamily: READ, fontSize: '0.95rem', color: '#1f3d2b', border: '1px solid #1f3d2b55', borderRadius: 999, padding: '0.45rem 1rem', textDecoration: 'none', background: '#fff' }}>
              {t(k)} →
            </Link>
          ))}
      </nav>

      {faqs.length > 0 && (
        <>
          <h2 style={{ fontSize: 'clamp(1.35rem, 2.6vw, 1.8rem)', fontWeight: 600, textAlign: 'center', margin: '2.5rem 0 1.25rem', color: '#1f3d2b' }}>
            {t('home.faqTitle')}
          </h2>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {faqs.map((f, i) => (
              <details key={i} style={{ background: '#fff', borderRadius: 12, padding: '1rem 1.25rem', boxShadow: '0 2px 10px rgba(0,0,0,0.05)' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '1.05rem', color: '#1a202c', listStylePosition: 'outside' }}>
                  <h3 style={{ display: 'inline', font: 'inherit', margin: 0 }}>{f.question}</h3>
                </summary>
                <p style={{ fontFamily: READ, margin: '0.75rem 0 0', lineHeight: 1.7, color: '#4a5568' }}>{f.answer}</p>
              </details>
            ))}
          </div>
          {schema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', ...schema }).replace(/</g, '\\u003c') }} />}
        </>
      )}
    </section>
  )
}
