import type { TextGroup } from './registry'

export const seoTexts: TextGroup = {
  id: 'seo',
  title: 'Search engine titles & descriptions (SEO)',
  items: [
    { key: "seo.gurgaonTitle", label: "Party farmhouse page: title", default: "Farmhouse for Party in Gurgaon | Birthday & Pool Party | Basera" },
    { key: "seo.gurgaonDescription", label: "Party farmhouse page: description", default: "Plan a birthday, pool party or get-together at a private farmhouse in Gurgaon. Private pool, music system, bonfire & BBQ, decor from ₹3,000. Book now.", long: true },
    { key: "seo.gurgaonKeywords", label: "Party farmhouse page: keywords", default: "farmhouse for party in gurgaon, farmhouse in gurgaon, farmhouse in delhi ncr, farmhouse for rent in gurgaon, farmhouse for wedding in gurgaon, farmhouse for birthday party in gurgaon, farmhouse with pool in gurgaon, farmhouse near delhi for weekend stay, private farmhouse near delhi ncr, farmhouse for corporate party in gurgaon, pool party farmhouse near delhi, farmhouse with music system, farmhouse booking in gurgaon, best farmhouse near gurgaon", long: true },
    { key: "seo.gurgaonOgTitle", label: "Party farmhouse page: social share title", default: "Farmhouse for Party in Gurgaon | Birthday & Pool Party" },
    { key: "seo.gurgaonOgDescription", label: "Party farmhouse page: social share description", default: "Birthday, pool party or get-together at a private pool farmhouse in Gurgaon. Music, bonfire & BBQ, decor from ₹3,000.", long: true },
    { key: "seo.amenitiesTitle", label: "Amenities page: title", default: "Farmhouse Amenities in Gurgaon – Pool, BBQ & Music | Basera" },
    { key: "seo.amenitiesDescription", label: "Amenities page: description", default: "Basera farmhouses in Gurgaon come with a private pool, AC bedrooms, kitchen, Wi-Fi, party speakers, bonfire & BBQ, parking and a caretaker. See all.", long: true },
    { key: "seo.amenitiesKeywords", label: "Amenities page: keywords", default: "farmhouse amenities in gurgaon, farmhouse with pool in gurgaon, farmhouse with bbq setup, farmhouse with music system, farmhouse with indoor games, private pool farmhouse in delhi ncr, farmhouse facilities gurgaon, farmhouse for party amenities", long: true },
    { key: "seo.amenitiesOgTitle", label: "Amenities page: social share title", default: "Farmhouse Amenities in Gurgaon – Pool, BBQ & Music" },
    { key: "seo.amenitiesOgDescription", label: "Amenities page: social share description", default: "Private pool, AC bedrooms, kitchen, Wi-Fi, party speakers, bonfire & BBQ, parking and a caretaker at every Basera farmhouse.", long: true },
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
