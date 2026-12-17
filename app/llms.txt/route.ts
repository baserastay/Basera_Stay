// /llms.txt — a plain-text summary of the website for AI search and answer engines (ChatGPT, Claude, Perplexity…).
// Built from the live admin content, so it lists exactly the stays shown on the website.
import { getInitialContent } from '@/lib/serverContent'
import { propertyPath } from '@/lib/urls'
import { textOf } from '@/lib/texts/groups'
import { SITE_URL, SITE_NAME, DEFAULT_EMAIL } from '@/lib/site'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'

export const dynamic = 'force-dynamic'

const clean = (s?: string) => (s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()

export async function GET() {
  const c = await getInitialContent()
  const props = (c?.properties ?? []).filter(p => !p.hidden)
  const kinds = stayTypesOf(c?.stayTypes)
  const phone = c?.contact?.phones?.find(p => p?.number || p?.whatsapp)
  const lines: string[] = [
    `# ${SITE_NAME}`,
    '',
    `> ${clean(textOf(c, 'site.seoDescription'))}`,
    '',
    `${SITE_NAME} (also "Basera") is one brand with several private stays — farmhouses with private pools and hotel rooms — in Gurugram (Gurgaon), Noida and Delhi NCR, India. Every property is managed by the Basera team. Bookings are made directly through the website, by phone or on WhatsApp.`,
    '',
    '## Contact',
    `- Website: ${SITE_URL}`,
    phone?.number ? `- Phone: ${clean(phone.number)}` : '',
    phone?.whatsapp ? `- WhatsApp: https://wa.me/${phone.whatsapp.replace(/\D/g, '')}` : '',
    `- Email: ${clean(c?.contact?.email) || DEFAULT_EMAIL}`,
    `- Enquiry / booking form: ${SITE_URL}/contact`,
    '',
    '## Stays',
  ]
  for (const p of props) {
    const kind = kinds.get(stayKind(p, c?.stayTypes ?? null))
    const facts = [
      kind?.one, clean(p.location), p.bedrooms ? `${p.bedrooms} bedrooms` : '', p.bathrooms ? `${p.bathrooms} bathrooms` : '',
      clean(p.guests) ? `guests: ${clean(p.guests)}` : '', p.showPool ? clean(p.poolLabel) || 'swimming pool' : '', clean(p.price || p.cardPrice),
    ].filter(Boolean).join(' · ')
    lines.push(`- [${clean(p.title || p.cardTitle)}](${SITE_URL}${propertyPath(p, c?.properties ?? [])}): ${facts}`)
    if (p.amenities?.length) lines.push(`  Amenities: ${p.amenities.map(clean).filter(Boolean).join(', ')}`)
  }
  lines.push('', '## Pages',
    `- [All stays](${SITE_URL}/farmhouses-in-gurgaon): every farmhouse and hotel, with photos, prices and availability`,
    `- [Farmhouse for party in Gurgaon](${SITE_URL}/farmhouse-for-party-in-gurgaon): birthdays, pool parties, get-togethers and corporate outings`,
    `- [Amenities](${SITE_URL}/amenities)`,
    `- [Contact and booking](${SITE_URL}/contact)`,
    '')
  return new Response(lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}
