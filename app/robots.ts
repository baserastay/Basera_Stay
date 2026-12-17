import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'

// /robots.txt — who may read the site.
// Search engines and AI search / answer engines may read every public page (SEO + GEO: being cited in ChatGPT,
// Perplexity, Gemini, Claude, Copilot, Siri…). The admin panel and the private API stay closed.

// Named on purpose (they are allowed by "*" anyway): it shows we invite them, and a bot that only obeys its own
// group still gets the same rules.
const SEARCH_AND_AI_BOTS = [
  // search engines
  'Googlebot', 'Bingbot', 'Applebot', 'DuckDuckBot',
  // OpenAI (ChatGPT search, browsing, training)
  'OAI-SearchBot', 'ChatGPT-User', 'GPTBot',
  // Anthropic (Claude)
  'Claude-SearchBot', 'Claude-User', 'ClaudeBot',
  // Perplexity
  'PerplexityBot', 'Perplexity-User',
  // Google Gemini / AI Overviews, Apple Intelligence: control tokens, not separate crawlers
  'Google-Extended', 'Applebot-Extended',
  // other AI assistants
  'DuckAssistBot', 'meta-externalagent', 'Amazonbot', 'MistralAI-User', 'CCBot',
]

// /admin: the admin panel. /api/: private endpoints (login, uploads, enquiries…).
// /api/content stays open: it is the public site content the pages load in the browser, and Google must be able to
// fetch what a page needs to render it.
const disallow = ['/admin', '/api/']
const allow = ['/', '/api/content']

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow, disallow },
      { userAgent: SEARCH_AND_AI_BOTS, allow, disallow },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
