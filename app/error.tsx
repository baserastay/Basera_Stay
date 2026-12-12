'use client'
// Shown instead of a blank page when something on a page fails unexpectedly.
import { useEffect } from 'react'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error) }, [error])
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f1eb', padding: 24, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif', textTransform: 'none' }}>
      <div role="alert" style={{ textAlign: 'center', maxWidth: 460 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/Images/basera-stays-logo-white-v2.png" alt="Basera Stay's" style={{ width: 150, height: 'auto', marginBottom: 24, background: '#1f3d2b', padding: '14px 20px', borderRadius: 12, boxSizing: 'border-box' }} />
        <h1 style={{ fontSize: '1.6rem', color: '#1f3d2b', margin: '0 0 10px' }}>Something went wrong</h1>
        <p style={{ color: '#5a5a5a', lineHeight: 1.6, margin: '0 0 24px' }}>
          This page could not be shown right now. Please try again in a moment.
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => reset()} style={{ background: '#1f3d2b', color: '#fff', padding: '12px 22px', borderRadius: 999, border: 'none', fontWeight: 600, cursor: 'pointer', fontSize: '1rem' }}>Try again</button>
          <a href="/" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>Home</a>
          <a href="/contact" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>Contact us</a>
        </div>
      </div>
    </main>
  )
}
