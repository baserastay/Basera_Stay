import { notFound, permanentRedirect } from 'next/navigation'
import { getInitialContent } from '@/lib/serverContent'
import { propertyPath } from '@/lib/urls'

// Old address /property/<id> → permanent redirect to the property's own web address /farmhouse/<slug>.
// The query (dates / guests the visitor searched) is kept, so the enquiry form is still pre-filled.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function OldPropertyAddress({ params, searchParams }: Props) {
  let { id } = await params
  try { id = decodeURIComponent(id) } catch { /* keep as is */ }
  const content = await getInitialContent()
  if (!content) throw new Error('Website content is not available right now') // 5xx, not a 404
  const p = content.properties.find(x => x.id === id)
  if (!p) notFound() // unknown, hidden or deleted
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(await searchParams)) for (const x of [v].flat()) if (x != null) q.append(k, x)
  permanentRedirect(propertyPath(p, content!.properties) + (q.size ? `?${q}` : ''))
}
