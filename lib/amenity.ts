// Splits an amenity typed in the admin panel ("🛋️ Living Area: Sofa, TV") into icon, title and text for display.
const PIC = '\\p{Extended_Pictographic}'
const EMOJI = `${PIC}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}]|\\u200D${PIC})*`
const LEADING = new RegExp(`^(?:${EMOJI}\\s*)+`, 'u')
const FIRST = new RegExp(EMOJI, 'u')

export function parseAmenity(raw: string): { icon: string; title: string; text: string } {
  const lead = raw.trim().match(LEADING)?.[0] ?? ''
  const icon = lead.match(FIRST)?.[0] ?? ''
  const body = raw.trim().slice(lead.length).trim()
  const tidy = (s: string) => s
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(').replace(/ \)/g, ')')
    .replace(/ ([,.])(?=\s|$)/g, '$1')
    .trim()

  // "**Title:** - a - b" or "Title: text"
  const m = body.match(/^\*\*(.+?):?\*\*\s*[:\-–]?\s*(.+)$/) ?? body.match(/^([^:*]{2,32}):\s+(.+)$/)
  if (!m) return { icon, title: '', text: tidy(body) }
  return { icon, title: tidy(m[1]), text: tidy(m[2]).replace(/ - /g, ' · ') }
}
