/** @type {import('next').NextConfig} */

// When BACKEND_URL is set (e.g. http://localhost:5000), every /api/* and /uploads/* request is
// forwarded to the Express + PostgreSQL backend in /server. The browser still talks only to this
// website, so login cookies work without any CORS setup.
// When it is NOT set, the built-in Next.js API routes (JSON file storage) keep working as before.
// NOTE: rewrites are fixed at BUILD time — BACKEND_URL must be set when running `next build`, not only at start.
const BACKEND_URL = process.env.BACKEND_URL?.replace(/\/$/, '')
// Local development only: MEDIA_URL=https://baserastay.in shows the live photos (/media/…) by reading them from the
// live website. Read-only — the local backend never touches the S3 bucket. Never set on the server.
const MEDIA_URL = process.env.MEDIA_URL?.replace(/\/$/, '')
// AI chat (ai-agent folder), e.g. http://127.0.0.1:8100. Not set = no chat button (app/layout.tsx). Needed at build time, like BACKEND_URL.
const AI_URL = process.env.AI_URL?.replace(/\/$/, '')

// Sent with every page (the API adds its own through helmet)
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' }, // the site (and /admin) cannot be embedded in another site
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }, // only honoured over https
]
// Photos, videos and fonts shipped with the site: let browsers keep them for a week
const staticMedia = [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }]

const nextConfig = {
  // Photos go through /_next/image (lib/img.ts): resized + WebP, cached for 30 days
  images: { formats: ['image/webp'], minimumCacheTTL: 2_592_000 },
  poweredByHeader: false,
  devIndicators: false, // no round "N" in the corner while developing: the WhatsApp button is there
  experimental: {
    // Uploads pass through this website to the API. Next.js keeps only the first 10 MB of a request unless told otherwise
    // (the rest is dropped and the upload fails after 30 s). Same limits as nginx: 210 MB, 5 minutes.
    middlewareClientMaxBodySize: '210mb',
    proxyTimeout: 300_000,
  },
  // lets a second dev server run side by side (e.g. for testing) without clashing
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/Images/:path*', headers: staticMedia },
      { source: '/Videos/:path*', headers: staticMedia },
      { source: '/fonts/:path*', headers: staticMedia },
      { source: '/admin', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ]
  },
  // pages removed in Dec 2026: old links and Google results go to the list of all farmhouses
  async redirects() {
    return ['/amenities', '/farmhouse-for-party-in-gurgaon'].map(source => ({ source, destination: '/farmhouses-in-gurgaon', permanent: true }))
  },
  async rewrites() {
    // widget.js has its own route (app/ai/widget.js): no error on the page when the agent is off
    const chat = AI_URL ? [{ source: '/ai/:path((?!widget\\.js$).*)', destination: `${AI_URL}/:path*` }] : []
    if (!BACKEND_URL) return chat
    return {
      beforeFiles: [
        ...chat,
        { source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` },
        { source: '/uploads/:path*', destination: `${BACKEND_URL}/uploads/:path*` },
        // property photos stored on AWS S3 (one bucket per property), streamed by the API
        { source: '/media/:path*', destination: `${MEDIA_URL || BACKEND_URL}/media/:path*` },
      ],
    }
  },
}

module.exports = nextConfig
