// The chat button's script, from the AI agent (ai-agent folder). When the agent is off the page gets an empty script instead of an error.
export const dynamic = 'force-dynamic'

export async function GET() {
  const base = process.env.AI_URL?.replace(/\/$/, '')
  const js = (body: string, cache: string) => new Response(body, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': cache } })
  try {
    const r = base ? await fetch(`${base}/widget.js`, { cache: 'no-store', signal: AbortSignal.timeout(3000) }) : null
    if (r?.ok) return js(await r.text(), r.headers.get('cache-control') || 'no-cache')
  } catch {} // not running or too slow
  return js('/* The chat is off right now */', 'no-store')
}
