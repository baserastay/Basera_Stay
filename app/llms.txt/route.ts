// /llms.txt — a plain-text summary of the website for AI search and answer engines (ChatGPT, Claude, Perplexity…).
// Built from the live admin content, so it lists exactly the stays shown on the website.
import { ratesText } from '@/lib/pricing'
import { getInitialContent } from '@/lib/serverContent'
import { propertyPath } from '@/lib/urls'
import { textOf } from '@/lib/texts/groups'
import { SITE_URL, SITE_NAME, DEFAULT_EMAIL } from '@/lib/site'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { CATEGORIES, propertiesOf, categoryFaqs, categoryText } from '@/lib/categories'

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
    `${SITE_NAME} (also "Basera") is one brand with several private stays in Gurugram (Gurgaon) and Manesar, Haryana, India, of three kinds: private farmhouses with pools (whole property for one group), hotels (rooms by the night) and Airbnb apartments (whole private apartments). Every property is managed by the Basera team. Bookings are made directly through the website, by phone or on WhatsApp.`,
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
  // one section per kind of stay, each with its landing page, its stays and the questions people ask about it
  // stays under a tag of the admin's own (not farmhouse / hotel / Airbnb) go in a last section
  const grouped = new Set(CATEGORIES.flatMap(cat => propertiesOf(cat, c)).map(p => p.id))
  for (const cat of [...CATEGORIES, null]) {
    const list = cat ? propertiesOf(cat, c) : props.filter(p => !grouped.has(p.id))
    if (!list.length) continue
    if (cat) lines.push('', `### ${cat.many[0].toUpperCase()}${cat.many.slice(1)} in Gurgaon`, `Landing page: ${SITE_URL}${cat.path}`, clean(categoryText(cat, c, 'intro')), '')
    else lines.push('', '### Other stays', '')
    for (const p of list) {
      const kind = kinds.get(stayKind(p, c?.stayTypes ?? null))
      const facts = [
        kind?.one, clean(p.location), p.bedrooms ? `${p.bedrooms} bedrooms` : '', p.bathrooms ? `${p.bathrooms} bathrooms` : '',
        clean(p.guests) ? `guests: ${clean(p.guests)}` : '', p.showPool ? clean(p.poolLabel) || 'swimming pool' : '', ratesText(p) || clean(p.price || p.cardPrice), (p.roomTypes ?? []).length ? `rooms: ${(p.roomTypes ?? []).map(r => `${clean(r.name)} ${r.price > 0 ? `₹${r.price}` : '(price on request)'}`).join(', ')}` : '',
      ].filter(Boolean).join(' · ')
      lines.push(`- [${clean(p.title || p.cardTitle)}](${SITE_URL}${propertyPath(p, c?.properties ?? [])}): ${facts}`)
      if (p.amenities?.length) lines.push(`  Amenities: ${p.amenities.map(clean).filter(Boolean).join(', ')}`)
    }
    const faqs = cat ? categoryFaqs(cat, c) : []
    if (faqs.length) { lines.push('', 'FAQ:'); for (const f of faqs) lines.push(`- Q: ${f.question}`, `  A: ${f.answer}`) }
  }
  lines.push('', '## Pages',
    `- [Farmhouses in Gurgaon](${SITE_URL}/farmhouses-in-gurgaon): every stay, with photos, prices and availability`,
    `- [Hotels in Gurgaon](${SITE_URL}/hotels-in-gurgaon)`,
    `- [Airbnb apartments in Gurgaon](${SITE_URL}/airbnb-in-gurgaon)`,
    `- [Contact and booking](${SITE_URL}/contact)`,
    '')
  return new Response(lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}
