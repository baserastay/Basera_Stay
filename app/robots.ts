import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'
import { CATEGORIES } from '@/lib/categories'

// /robots.txt — who may read the site.
// Search engines and AI search / answer engines may read every public page (SEO + GEO: being cited in ChatGPT,
// Perplexity, Gemini, Claude, Copilot, Siri…). The admin panel and the private API stay closed.

// Named on purpose (they are allowed by "*" anyway): it shows we invite them, and a bot that only obeys its own
// group still gets the same rules.
const SEARCH_AND_AI_BOTS = [
  // search engines (+ their image crawlers, so property photos show in image search)
  'Googlebot', 'Googlebot-Image', 'Bingbot', 'Applebot', 'DuckDuckBot', 'YandexBot',
  // OpenAI (ChatGPT search, browsing, training)
  'OAI-SearchBot', 'ChatGPT-User', 'GPTBot',
  // Anthropic (Claude)
  'Claude-SearchBot', 'Claude-User', 'ClaudeBot',
  // Perplexity
  'PerplexityBot', 'Perplexity-User',
  // Google Gemini / AI Overviews / Vertex AI, Apple Intelligence: control tokens, not separate crawlers
  'Google-Extended', 'Google-CloudVertexBot', 'Applebot-Extended',
  // other AI assistants
  'DuckAssistBot', 'meta-externalagent', 'Meta-ExternalFetcher', 'Amazonbot', 'MistralAI-User', 'YouBot', 'CCBot',
]

// Closed: /admin (admin panel) and /api/ (login, uploads, enquiries…).
// Open on purpose:
//  - every page, incl. the stay pages (/farmhouses-in-gurgaon, /hotels-in-gurgaon, /airbnb-in-gurgaon and
//    /farmhouse/…, /hotel/…, /airbnb/…)
//  - /api/content: the public site content pages load in the browser; Google must fetch what a page needs to render
//  - photos (/media/ on S3, /_next/image resized copies, /og/ share images) so they appear in image search and AI answers
//  - /llms.txt: the plain-text summary written for AI answer engines
const disallow = ['/admin', '/api/']
const allow = [
  '/',
  ...CATEGORIES.map(c => c.path),
  '/farmhouse/', '/hotel/', '/airbnb/',
  '/api/content',
  '/media/', '/_next/image', '/_next/static/', '/og/',
  '/llms.txt',
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow, disallow },
      { userAgent: SEARCH_AND_AI_BOTS, allow, disallow },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}
