// The four lead sections and their categories. The only place they are written down: the admin panel gets them from GET /admin/leads/options.
//   steps  how far the lead is. A lead is in exactly one step; its `stage` is the same thing in words all sections share (reports, follow-ups)
//   tags   what kind of lead it is. A lead can have several; of tags with the same `one` only one (a call is missed or connected, not both)
//   mixes  a tag and a stage together ("Interested Callers"): only for looking at, never set by hand
export const STAGES = {
  new: 'New', contacted: 'Contacted', follow_up: 'Follow-Up Pending', no_response: 'No Response', interested: 'Interested', site_visit: 'Site Visit Scheduled',
  negotiation: 'Negotiation', future: 'Future Follow-Up', converted: 'Converted', not_interested: 'Not Interested', lost: 'Lost',
}
/** nothing more to do: such a lead is in no follow-up list */
export const CLOSED = ['converted', 'not_interested', 'lost']
export const PRIORITIES = ['hot', 'warm', 'cold']
export const CHANNELS = ['call', 'whatsapp', 'instagram', 'email', 'visit', 'other']

const s = (key, label, stage, more) => ({ key, label, stage, ...more })
const why = { reason: true } // the category already says why the lead was lost

export const SECTIONS = {
  whatsapp: {
    label: 'WhatsApp Ads', steps: [
      s('new', 'New Leads', 'new'), s('follow_up', 'Follow-Up Pending', 'follow_up'), s('contacted', 'Contacted Leads', 'contacted'),
      s('interested', 'Interested Leads', 'interested'), s('highly_interested', 'Highly Interested Leads', 'interested', { hot: true }),
      s('not_interested', 'Not Interested Leads', 'not_interested'), s('no_response', 'No Response', 'no_response'),
      s('conversation', 'Conversation Started', 'contacted'), s('requirement', 'Requirement Received', 'interested'),
      s('site_visit', 'Site Visit / Property Visit Scheduled', 'site_visit'), s('negotiation', 'Negotiation in Progress', 'negotiation'),
      s('booking', 'Booking Confirmed', 'converted'), s('converted', 'Converted Leads', 'converted'), s('lost', 'Lost Leads', 'lost'), s('future', 'Future Follow-Up', 'future'),
    ], tags: [], mixes: [],
  },
  instagram: {
    label: 'Instagram Ads', steps: [
      s('new', 'New Instagram Leads', 'new'), s('interested', 'Interested Leads', 'interested'), s('highly_interested', 'Highly Interested Leads', 'interested', { hot: true }),
      s('not_interested', 'Not Interested Leads', 'not_interested'), s('clicked_silent', "Only Clicked on Ad but Didn't Respond", 'no_response'),
      s('clicked_no_form', "Clicked on Ad but Didn't Fill the Form", 'no_response'), s('dm_stopped', "Sent DM but Didn't Continue the Conversation", 'no_response'),
      s('replied', 'Replied to Initial Message', 'contacted'), s('no_response', 'No Response After Follow-Up', 'no_response'),
      s('invalid', 'Invalid or Fake Leads', 'lost', why), s('budget', 'Budget Not Suitable', 'lost', why), s('mismatch', 'Requirement Not Matching', 'lost', why),
      s('follow_up', 'Follow-Up Required', 'follow_up'), s('site_visit', 'Ready for Site Visit', 'site_visit'), s('negotiation', 'Negotiation in Progress', 'negotiation'),
      s('converted', 'Converted Leads', 'converted'), s('lost', 'Lost Leads', 'lost'), s('future', 'Future Prospects', 'future'),
    ], tags: [], mixes: [],
  },
  google: {
    label: 'Google Ads & Website', steps: [
      s('new', 'New', 'new'), s('contacted', 'Contacted', 'contacted'), s('interested', 'Interested', 'interested'), s('not_interested', 'Not Interested', 'not_interested'),
      s('follow_up', 'Follow-Up Pending', 'follow_up'), s('site_visit', 'Site Visit Scheduled', 'site_visit'), s('negotiation', 'Negotiation', 'negotiation'),
      s('converted', 'Converted', 'converted'), s('lost', 'Lost', 'lost'),
    ],
    tags: [
      { key: 'form_enquiry', label: 'Filled out an enquiry form', group: 'Website Form Leads' }, { key: 'form_property', label: 'Property-related enquiry', group: 'Website Form Leads' },
      { key: 'form_callback', label: 'Requested a callback', group: 'Website Form Leads' }, { key: 'form_specific', label: 'Interested in a specific farmhouse', group: 'Website Form Leads' },
      { key: 'call_missed', label: 'Missed Calls', group: 'Website Call Leads', one: 'call' }, { key: 'call_connected', label: 'Connected Calls', group: 'Website Call Leads', one: 'call' },
    ],
    mixes: [
      { key: 'call_all', label: 'Called from our website', group: 'Website Call Leads', tags: ['call_missed', 'call_connected'] },
      { key: 'call_interested', label: 'Interested Callers', group: 'Website Call Leads', tags: ['call_missed', 'call_connected'], stages: ['interested', 'site_visit', 'negotiation'] },
      { key: 'call_follow_up', label: 'Follow-Up Pending', group: 'Website Call Leads', tags: ['call_missed', 'call_connected'], stages: ['follow_up'] },
      { key: 'call_converted', label: 'Converted Call Leads', group: 'Website Call Leads', tags: ['call_missed', 'call_connected'], stages: ['converted'] },
    ],
  },
  scraping: {
    label: 'Farmhouse Data Scraping', steps: [
      s('new', 'New Scraped Data', 'new'), s('follow_up', 'Follow-Up Pending', 'follow_up'), s('contacted', 'Contacted Leads', 'contacted'), s('no_response', 'No Response', 'no_response'),
      s('not_interested', 'Not Interested', 'not_interested'), s('invalid', 'Invalid Contact Details', 'lost', why), s('converted', 'Converted Leads', 'converted'),
      // not in the first list of the owner, but a prospect passes through them like every other lead
      s('interested', 'Interested', 'interested'), s('site_visit', 'Site Visit Scheduled', 'site_visit'), s('negotiation', 'Negotiation', 'negotiation'), s('lost', 'Lost', 'lost'),
    ],
    tags: [
      { key: 'verified', label: 'Verified Contact Details', group: 'Contact details', one: 'details' }, { key: 'unverified', label: 'Unverified Contact Details', group: 'Contact details', one: 'details' },
      { key: 'buyer', label: 'Potential Buyers', group: 'Who they are' }, { key: 'investor', label: 'Potential Investors', group: 'Who they are' },
      { key: 'owner', label: 'Farmhouse Owners', group: 'Who they are' }, { key: 'high_budget', label: 'High-Budget Customers', group: 'Who they are' },
      { key: 'buying', label: 'Interested in Buying', group: 'What they want' }, { key: 'selling', label: 'Interested in Selling', group: 'What they want' }, { key: 'renting', label: 'Interested in Renting', group: 'What they want' },
    ], mixes: [],
  },
}
export const SOURCES = Object.keys(SECTIONS)
export const stepOf = (source, key) => SECTIONS[source]?.steps.find(x => x.key === key)
/** the step of a section that stands for a stage: "contacted" → WhatsApp's "Contacted Leads" */
export const stepFor = (source, stage) => SECTIONS[source].steps.find(x => x.stage === stage) ?? SECTIONS[source].steps[0]
/** what is wrong with a list of tags, or '' */
export function tagProblem(source, tags) {
  const known = tags.map(t => SECTIONS[source].tags.find(x => x.key === t))
  if (known.some(x => !x)) return `This category does not belong to ${SECTIONS[source].label}`
  const ones = known.flatMap(x => x.one ?? [])
  return new Set(ones).size === ones.length ? '' : `Choose only one: ${known.filter(x => x.one).map(x => x.label).join(' or ')}`
}

// Website visitors without a name or number (table lead_visits). They are not leads: nobody can call them, so they are never in the totals.
export const VISITORS = [
  { key: 'visited', label: "Visited but didn't fill out a form" },
  { key: 'one_property', label: 'Viewed a property page' },
  { key: 'many_properties', label: 'Viewed multiple property pages' },
  { key: 'clicked', label: "Clicked contact or WhatsApp but didn't connect" },
  { key: 'retarget', label: 'Potential Retargeting Leads' },
]
