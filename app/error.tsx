'use client'
// Shown instead of a blank page when something on a page fails unexpectedly.
import { useEffect } from 'react'
import { useT } from '@/lib/texts'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT()
  useEffect(() => { console.error(error) }, [error])
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f1eb', padding: 24, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif', textTransform: 'none' }}>
      <div role="alert" style={{ textAlign: 'center', maxWidth: 460 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/Images/basera-stays-logo-white-v2.png" alt={t('site.errorLogoAlt')} style={{ width: 150, height: 'auto', marginBottom: 24, background: '#1f3d2b', padding: '14px 20px', borderRadius: 12, boxSizing: 'border-box' }} />
        <h1 style={{ fontSize: '1.6rem', color: '#1f3d2b', margin: '0 0 10px' }}>{t('site.errorTitle')}</h1>
        <p style={{ color: '#5a5a5a', lineHeight: 1.6, margin: '0 0 24px' }}>
          {t('site.errorText')}
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => reset()} style={{ background: '#1f3d2b', color: '#fff', padding: '12px 22px', borderRadius: 999, border: 'none', fontWeight: 600, cursor: 'pointer', fontSize: '1rem' }}>{t('site.errorRetry')}</button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load also clears whatever broke this page */}
          <a href="/" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>{t('site.errorHome')}</a>
          <a href="/contact" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>{t('site.errorContact')}</a>
        </div>
      </div>
    </main>
  )
}
