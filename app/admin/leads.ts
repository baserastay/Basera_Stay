// Admin → Leads: types, small helpers and reading a CSV file. The sections and categories come from the server (lead.catalog.js).
import { addDays, localToday } from '@/lib/stayDates'

export type Source = 'whatsapp' | 'instagram' | 'google' | 'scraping'
export type Priority = 'hot' | 'warm' | 'cold'
export type Step = { key: string; label: string; stage: string; reason?: boolean; hot?: boolean }
export type Tag = { key: string; label: string; group: string; one?: string }
export type Section = { label: string; steps: Step[]; tags: Tag[]; mixes: { key: string; label: string; group: string }[] }
export type Options = { stages: Record<string, string>; closed: string[]; sections: Record<Source, Section>; visitors: { key: string; label: string }[]; executives: string[]; campaigns: string[]; oldEnquiries: number }
export type Lead = {
  id: string; source: Source; category: string; stage: string; tags: string[]; name: string; phone: string; whatsapp: string; email: string; campaign: string; property: string; budget: string; location: string; requirements: string
  priority: Priority; assignedTo: string; leadDate: string; lastFollowUp: string; nextFollowUp: string; waitingFor: '' | 'customer' | 'decision'; visitDate: string; convertedAt: string | null; lostReason: string; createdBy: string; createdAt: string; lastNote?: string | null
}
export type LeadEvent = { id: string; kind: 'created' | 'follow_up' | 'change' | 'assigned' | 'enquiry'; channel: string; note: string; from: string; to: string; by: string; at: string }
export type Queues = Record<'today' | 'overdue' | 'upcoming' | 'none' | 'hot' | 'waiting' | 'visit' | 'negotiation' | 'decision', number>

export const BASE = '/api/v1/admin/leads'
export const SOURCES: Source[] = ['whatsapp', 'instagram', 'google', 'scraping']
export const PRIORITIES: [Priority, string][] = [['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold']]
export const PRIORITY_TONE = { hot: 'red', warm: 'amber', cold: 'blue' } as const
export const CHANNELS = [['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['email', 'Email'], ['visit', 'Site visit'], ['other', 'Other']] as const
export const WAITING = [['', 'Nobody, we act next'], ['customer', "The customer's reply"], ['decision', "The customer's final decision"]] as const
export const QUEUES: [keyof Queues, string, string][] = [
  ['overdue', 'Overdue Follow-Ups', 'The date has passed'], ['today', "Today's Follow-Ups", 'Due today'], ['hot', 'Hot Leads Requiring Immediate Attention', 'Hot, and due or without a date'], ['none', 'Leads Without Follow-Up', 'Nobody has set a date'],
  ['upcoming', 'Upcoming Follow-Ups', 'Tomorrow and later'], ['waiting', 'Waiting for Customer Response', 'No response, or we wait for a reply'], ['visit', 'Ready for Site Visits', 'Visit agreed or scheduled'], ['negotiation', 'Leads in Negotiation', 'Price or terms are being discussed'], ['decision', 'Pending Final Decision', 'The customer is deciding'],
]
/** "Converted", "Lost" or "Open": worked out from the lead status, so the two can never disagree */
export const conversionOf = (l: Pick<Lead, 'stage'>) => (l.stage === 'converted' ? 'Converted' : l.stage === 'lost' ? 'Lost' : l.stage === 'not_interested' ? 'Closed, not interested' : 'Open')
export const stageTone = (stage: string) => (stage === 'converted' ? 'green' : stage === 'lost' || stage === 'not_interested' ? 'gray' : stage === 'new' ? 'blue' : stage === 'no_response' || stage === 'follow_up' ? 'amber' : 'green') as 'green' | 'gray' | 'blue' | 'amber'
export const waLink = (l: Pick<Lead, 'phone' | 'whatsapp'>) => { const d = (l.whatsapp || l.phone).replace(/\D/g, ''); return d ? `https://wa.me/${(l.whatsapp || l.phone).startsWith('+') || d.length !== 10 ? d : '91' + d}` : '' }
export const dueWord = (d: string) => { const t = localToday(); return d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : d === addDays(t, -1) ? 'Yesterday' : '' }

// ---- CSV ----
export const FIELDS = { name: 'Lead name', phone: 'Contact number', whatsapp: 'WhatsApp number', email: 'Email', campaign: 'Campaign', property: 'Property', budget: 'Budget', location: 'Location', requirements: 'Requirements', priority: 'Priority', assignedTo: 'Sales executive', leadDate: 'Lead date', nextFollowUp: 'Next follow-up' } as const
export type Field = keyof typeof FIELDS
export type Row = Record<Field, string>
const WORDS: [Field, RegExp][] = [ // first match wins
  ['whatsapp', /whats\s?app|^wa( number| no)?$/], ['campaign', /^campaign( name)?$/], ['email', /e-?mail/], ['phone', /phone|mobile|contact (number|no)|^contact$|^number$|^tel/], ['nextFollowUp', /next follow/], ['leadDate', /^(created( time| at)?|date|lead date|date of lead.*|submitted( at)?|timestamp)$/],
  ['assignedTo', /assigned|executive|sales ?person/], ['priority', /priority/], ['budget', /budget/], ['location', /location|city|area|address/], ['property', /property|farm ?house/], ['requirements', /requirement|message|notes?$|comment|remark/], ['name', /^(full |lead |customer |owner |contact )?name$/],
]
const JUNK = /( id|^id|^is |(^|\s)(ad|adset|form|campaign) (id|name)|^platform|^lead status|^retailer)/
export const headOf = (h: string) => h.replace(/^\uFEFF/, '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[?:]+$/, '').trim()
/** Excel, Google Sheets and Meta (which saves UTF-16 with tabs) */
export function decode(b: ArrayBuffer): string {
  const u = new Uint8Array(b)
  if (u[0] === 0x50 && u[1] === 0x4b) throw new Error('This is an Excel file. In Excel or Google Sheets choose “Save as / Download → CSV” and use that file.')
  return new TextDecoder(u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : u[0] === 0xfe && u[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b)
}
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ''), first = t.slice(0, t.search(/\r|\n|$/)), sep = [',', '\t', ';'].sort((a, b) => first.split(b).length - first.split(a).length)[0]
  const out: string[][] = []; let row: string[] = [], cell = '', quoted = false
  const end = () => { row.push(cell); cell = ''; if (row.some(c => c.trim())) out.push(row); row = [] }
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && !cell) quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; end() }
    else cell += c
  }
  end()
  return out
}
/** 05/01/2026 (day first, as in India), 2026-01-05T10:00… → 2026-01-05; '' = not a date */
export function dateOf(v: string): string {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v), ind = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(v), p = iso ? [iso[1], iso[2], iso[3]] : ind ? [ind[3], ind[2], ind[1]] : null
  return p ? `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}` : ''
}
/** the file as leads. Columns we have no field for go into the requirements ("Question: answer"), so nothing a customer wrote is lost */
export function readLeads(text: string): { rows: Row[]; used: [string, string][]; ignored: string[] } {
  const [head = [], ...lines] = parseCsv(text), taken = new Set<Field>()
  const cols = head.map(h => { const w = headOf(h), f = WORDS.find(([k, re]) => !taken.has(k) && re.test(w))?.[0]; if (f && !(JUNK.test(w) && f !== 'campaign')) { taken.add(f); return f } return !w || JUNK.test(w) ? null : 'extra' })
  const first = head.findIndex(h => headOf(h) === 'first name'), last = head.findIndex(h => headOf(h) === 'last name')
  if (first >= 0 && !taken.has('name')) { cols[first] = 'name'; if (last >= 0) cols[last] = null }
  const rows = lines.map(l => {
    const r = Object.fromEntries(Object.keys(FIELDS).map(k => [k, ''])) as Row, extra: string[] = []
    cols.forEach((c, i) => { const v = (l[i] ?? '').trim().slice(0, 3000); if (!v || !c) return; if (c === 'extra') extra.push(`${head[i].replace(/_/g, ' ').trim()}: ${v}`); else r[c] = c === 'leadDate' || c === 'nextFollowUp' ? dateOf(v) : v })
    if (first >= 0 && last >= 0 && cols[first] === 'name') r.name = `${r.name} ${(l[last] ?? '').trim()}`.trim()
    r.requirements = [r.requirements, ...extra].filter(Boolean).join('\n').slice(0, 3000)
    return r
  })
  return { rows, used: cols.flatMap((c, i) => (c ? [[head[i], c === 'extra' ? 'Requirements' : FIELDS[c as Field]] as [string, string]] : [])), ignored: head.filter((h, i) => !cols[i] && h.trim() && !(i === last && first >= 0)) }
}
