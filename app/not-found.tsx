import Link from 'next/link'

export const metadata = { title: 'Page not found | Basera', robots: { index: false } }

export default function NotFound() {
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f1eb', padding: 24, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif', textTransform: 'none' }}>
      <div style={{ textAlign: 'center', maxWidth: 460 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/Images/basera-stays-logo-white-v2.png" alt="Basera Stay's" style={{ width: 150, height: 'auto', marginBottom: 24, background: '#1f3d2b', padding: '14px 20px', borderRadius: 12, boxSizing: 'border-box' }} />
        <h1 style={{ fontSize: '1.6rem', color: '#1f3d2b', margin: '0 0 10px' }}>We couldn&apos;t find that page</h1>
        <p style={{ color: '#5a5a5a', lineHeight: 1.6, margin: '0 0 24px' }}>
          The page or stay you are looking for may have been moved or is no longer available.
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link href="/Gallery" style={{ background: '#1f3d2b', color: '#fff', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>See all stays</Link>
          <Link href="/" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>Home</Link>
          <Link href="/contact" style={{ border: '1px solid #1f3d2b', color: '#1f3d2b', padding: '12px 22px', borderRadius: 999, textDecoration: 'none', fontWeight: 600 }}>Contact us</Link>
        </div>
      </div>
    </main>
  )
}
