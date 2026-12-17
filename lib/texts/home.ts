import type { TextGroup } from './registry'

// Home page "About Basera" + FAQs. Written answer-first, so Google (featured snippets) and AI assistants
// (ChatGPT, Perplexity, Gemini…) can quote a clear answer. Only facts that are true for the whole brand;
// a question or answer left empty in admin is hidden (and left out of the FAQ schema).
const faq = (n: number, q: string, a: string) => [
  { key: `home.faq${n}Q`, label: `FAQ: question ${n}`, default: q },
  { key: `home.faq${n}A`, label: `FAQ: answer ${n}`, default: a, long: true, hint: '{phone} is replaced by your main phone number' },
]

export const HOME_FAQ_COUNT = 6

export const homeTexts: TextGroup = {
  id: 'home',
  title: 'Home page: About & FAQs',
  items: [
    { key: 'home.aboutTitle', label: 'About: heading', default: 'Private Farmhouses with Pools in Gurgaon & Delhi NCR' },
    { key: 'home.about1', label: 'About: paragraph 1', long: true,
      default: "Basera Stay's (Basera) is a collection of private farmhouses and stays in Gurugram (Gurgaon) and Delhi NCR. Every farmhouse has its own private swimming pool, so the pool, the lawn and the house are only for your group — for a birthday, a pool party, a family get-together or a quiet weekend away from the city." },
    { key: 'home.about2', label: 'About: paragraph 2', long: true,
      default: 'Our farmhouses near Manesar in Gurgaon and in Sector 135, Noida come with air-conditioned bedrooms, a fully equipped kitchen, high-speed Wi-Fi, party speakers by the pool, bonfire and barbecue, private parking and a caretaker on site. Prices start from ₹10,000 per night, and each property page shows its photos, guest limit, amenities and open dates.' },
    { key: 'home.about3', label: 'About: paragraph 3', long: true, hint: '{phone} is replaced by your main phone number',
      default: 'Book directly with the Basera team: call or WhatsApp {phone}, or send an enquiry from any property page. Birthday and celebration decoration can be arranged, with packages from ₹3,000.' },
    { key: 'home.linksLabel', label: 'About: name of the link row (screen readers)', default: 'Explore Basera' },
    { key: 'home.linkAll', label: 'About: link to all farmhouses', default: 'All farmhouses on rent in Gurgaon', hint: 'Leave empty to hide this link' },
    { key: 'home.linkParty', label: 'About: link to the party page', default: 'Farmhouse for party in Gurgaon', hint: 'Leave empty to hide this link' },
    { key: 'home.linkAmenities', label: 'About: link to amenities', default: 'Farmhouse amenities', hint: 'Leave empty to hide this link' },
    { key: 'home.linkContact', label: 'About: link to contact', default: 'Book a farmhouse', hint: 'Leave empty to hide this link' },
    { key: 'home.faqTitle', label: 'FAQ: heading', default: 'Frequently Asked Questions' },
    ...faq(1, 'Where are Basera farmhouses located?',
      'Basera farmhouses are in Gurugram (Gurgaon), near Manesar, and in Sector 135, Noida — both in Delhi NCR. Each property page shows its exact area and a Google Maps link.'),
    ...faq(2, 'Do Basera farmhouses have a private swimming pool?',
      'Yes. Every Basera farmhouse has its own private swimming pool, used only by your group during your booking.'),
    ...faq(3, 'How much does it cost to rent a farmhouse in Gurgaon?',
      'Basera farmhouses start from ₹10,000 per night. The final price depends on the property, the date and the number of guests — call or WhatsApp {phone} for an exact quote.'),
    ...faq(4, 'Can I book a farmhouse for a birthday or pool party?',
      "Yes. Basera farmhouses are booked for birthdays, pool parties, anniversaries, family gatherings and friends' get-togethers. A music system, bonfire and barbecue are available, and decoration packages start at ₹3,000."),
    ...faq(5, 'How many guests can a Basera farmhouse hold?',
      'It depends on the property: our Gurgaon farmhouse takes 20–30 guests for a day event with sleeping space for up to 15, and our Noida farmhouse takes up to 10 guests. The exact guest limit is shown on each property page.'),
    ...faq(6, 'How do I book a farmhouse with Basera?',
      'Pick a farmhouse on this website, check its open dates, then send an enquiry or call/WhatsApp {phone}. The Basera team confirms availability and price with you directly.'),
  ],
}
