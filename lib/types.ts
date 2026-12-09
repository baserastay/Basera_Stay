export interface Slide { image: string; alt: string }
export interface Reel { id: number; title: string; subtitle: string; videoUrl: string }
export interface Review { id: number; source: string; reviewer: string; reviewText: string; image: string; rating: number; photos: string[] }
export interface Faq { question: string; answer: string }
export interface PropertyItem {
  id: string; title: string; location: string; price: string; bedrooms: number; bathrooms: number
  images: string[]; description: string; amenities: string[]; faqs: Faq[]
  cardTitle: string; cardLocation: string; cardPrice: string; coverImage: string
  bookedDates: string[] // YYYY-MM-DD dates that are NOT available
  propertyType?: string // e.g. Farmhouse
  guests?: string // e.g. 12-25 Guests
  showPool?: boolean
  poolLabel?: string
  houseRules?: string[]
  hidden?: boolean // kept in admin but not shown on the website
  deletedAt?: string
  mapQuery?: string // address / place shown on Google map
  airbnbUrl?: string // same property on Airbnb
  mmtUrl?: string // on MakeMyTrip
  bookingUrl?: string // on Booking.com
  listings?: Listing[] // "Also on" links (Airbnb, MMT, …) — replaces the 3 fields above
}
export interface Listing { platform: string; name: string; url: string; logo: string; hidden: boolean }
export interface Phone { number: string; whatsapp: string }
export interface ContactSettings { formTitle: string; formSubtitle: string; buttonText: string; successTitle: string; successMessage: string; phones: Phone[]; email?: string; instagram?: string; footerBrand?: string; copyright?: string }
export interface StayKindSettings { label: string; one: string; icon: string; points: string; color: string; soft: string; showTag: boolean }
export interface StayTypes { farm: StayKindSettings; hotel: StayKindSettings; splitSections: boolean }
export interface SiteContent {
  version?: string // set by the backend; sent back on save to detect conflicting edits
  nextPropertyId?: string // admin only (backend): id the next new property must use, so ids are never reused
  contact: ContactSettings
  stayTypes?: StayTypes
  hero: { title: string; buttonText: string; buttonLink: string; slides: Slide[]; scrollText?: string; galleryTitle?: string; tagline?: string; taglineNote?: string }
  trustedBy: { title: string; reels: Reel[] }
  reviews: { title: string; items: Review[] }
  properties: PropertyItem[]
  trash?: PropertyItem[] // deleted properties, recoverable from admin
}
