import type { TextGroup } from './registry'

export const seoTexts: TextGroup = {
  id: 'seo',
  title: 'Search engine titles & descriptions (SEO)',
  items: [
    { key: "seo.galleryTitle", label: "Gallery page: title", default: "Farmhouse on Rent in Gurgaon | Prices & Photos | Basera" },
    { key: "seo.galleryDescription", label: "Gallery page: description", default: "See every Basera farmhouse on rent in Gurgaon & Noida with photos, prices and open dates. Every farmhouse has a private pool. Check dates and book.", long: true },
    { key: "seo.galleryKeywords", label: "Gallery page: keywords", default: "farmhouse photos gurgaon, farmhouse gallery gurgaon, farmhouse images delhi ncr, farmhouse with pool images, farmhouse for party photos, farmhouse for wedding images, farmhouse near delhi photos", long: true },
    { key: "seo.galleryOgTitle", label: "Gallery page: social share title", default: "Farmhouse on Rent in Gurgaon | All Basera Farmhouses" },
    { key: "seo.galleryOgDescription", label: "Gallery page: social share description", default: "Every Basera farmhouse in Gurgaon & Noida with photos, prices and open dates. Private pool in each one.", long: true },
    { key: "seo.contactTitle", label: "Contact page: title", default: "Farmhouse Booking in Gurgaon | Call or WhatsApp | Basera" },
    { key: "seo.contactOgTitle", label: "Contact page: social share title", default: "Farmhouse Booking in Gurgaon | Basera Stay's" },
    { key: "seo.contactDescription", label: "Contact page: description", long: true, default: "Book a farmhouse in Gurgaon or Noida with Basera. Call, WhatsApp or send an enquiry to check open dates, prices and guest limits." },
    { key: "seo.propertyDescription", label: "Property pages: description pattern", long: true, default: "{what} in {place}{guests}. {price}. Check open dates and book on call or WhatsApp.", hint: "{what} e.g. 3 BHK farmhouse with private pool, {place} its area, {guests} e.g. \" for 20-30 guests\", {price} e.g. From ₹10,000/night. Parts with no data are left out; kept under 160 characters." },
    { key: "seo.propertyTitle", label: "Property pages: title pattern", default: "{name} – {bhk} {type} in {place} | Basera", hint: "{name} property name, {bhk} e.g. 3 BHK, {type} e.g. Pool Farmhouse, {place} its area. Parts with no data are left out; a title over 60 characters drops {bhk}, then {place}." },
  ],
}
