export interface Slide { image: string; alt: string }
export interface Reel { id: number; title: string; subtitle: string; videoUrl: string; image?: string /* set = this item is a photo, not a video */ }
export interface Review { id: number; source: string; reviewer: string; reviewText: string; image: string; rating: number; photos: string[]; photoAlts?: Record<string, string> /* photo link → alt text */ }
export interface Faq { question: string; answer: string }
export interface PropertyItem {
  id: string; title: string; location: string; price: string; bedrooms: number; bathrooms: number; beds?: number
  images: string[]; description: string; amenities: string[]; faqs: Faq[]
  imageAlts?: Record<string, string> // photo link → alt text (what the photo shows, for Google / screen readers)
  cardTitle: string; cardLocation: string; cardPrice: string; coverImage: string
  bookedDates: string[] // YYYY-MM-DD dates that are NOT available
  propertyType?: string // e.g. Farmhouse
  guests?: string // e.g. 12-25 Guests
  showPool?: boolean
  poolLabel?: string
  houseRules?: string[]
  wifiName?: string // admin only
  wifiPassword?: string // admin only
  caretakerName?: string // admin only
  caretakerPhone?: string // admin only (one or more numbers)
  upiId?: string // admin only: where guests pay (UPI ID or number)
  upiName?: string // admin only: name on that account
  paidExtras?: PaidExtra[] // admin only: extra amenities guests pay for
  strictRules?: string[] // admin only: this property's own strict rules, never sent to visitors
  roomTypes?: RoomType[] // hotel room categories (Standard, Deluxe, …)
  hidden?: boolean // kept in admin but not shown on the website
  deletedAt?: string
  mapQuery?: string // address / place shown on Google map
  slug?: string // web address: /farmhouse/<slug> (empty = made from the name + town)
  code?: string // own property code (e.g. RES-01); empty = automatic BAS + id
  directionsUrl?: string // made by the server: Google Maps directions to the property
  mapUrl?: string // exact Google Maps link (share link) — used for "Open in Google Maps"
  airbnbUrl?: string // same property on Airbnb
  mmtUrl?: string // on MakeMyTrip
  bookingUrl?: string // on Booking.com
  listings?: Listing[] // "Also on" links (Airbnb, MMT, …) — replaces the 3 fields above
}
/** A hotel room category: price per night, how many rooms of it, guests per room, short features line */
export interface RoomType { name: string; price: number; count: number; guests: number; features?: string; images?: string[]; amenities?: string[]; bookedDates?: string[] }
/** Admin only: strict rules shared by all farms (FM), Airbnbs (AB) and hotels (HL) */
export interface StrictRules { FM: string[]; AB: string[]; HL: string[] }
/** Extra amenity with its charge, e.g. Bonfire · ₹1,500 per night */
export interface PaidExtra { name: string; price: string; time?: string /* e.g. 7 PM to 12 AM */ }
export interface Listing { platform: string; name: string; url: string; logo: string; hidden: boolean }
export interface Phone { number: string; whatsapp: string }
export interface ContactSettings { formTitle: string; formSubtitle: string; buttonText: string; successTitle: string; successMessage: string; phones: Phone[]; email?: string; instagram?: string; footerBrand?: string; copyright?: string; aboutTitle?: string; aboutText?: string; propertiesHeading?: string; propertiesList?: string; unitSuffix?: string; cancelTitle?: string; cancelText?: string; cancelHeading?: string; notesTitle?: string; notesText?: string; codePrefix?: string; codeLabel?: string }
export interface StayKindSettings { label: string; one: string; icon: string; points: string; color: string; soft: string; showTag: boolean }
/** A tag/section the admin added (besides Farmhouse and Airbnb). id looks like "tag:villa"; a property joins it by propertyType = id */
export interface StayExtra extends StayKindSettings { id: string }
export interface StayTypes { farm: StayKindSettings; hotel: StayKindSettings; splitSections: boolean; extra?: StayExtra[]; trash?: TrashedTag[] }
/** A deleted tag (Admin → Recovery): restoring it also restores its properties */
export interface TrashedTag extends StayExtra { deletedAt?: string }
export interface SiteContent {
  version?: string // set by the backend; sent back on save to detect conflicting edits
  nextPropertyId?: string // admin only (backend): id the next new property must use, so ids are never reused
  contact: ContactSettings
  stayTypes?: StayTypes
  strictRules?: Partial<StrictRules> // admin only, never sent to visitors
  texts?: Record<string, string> // Admin → Website Texts
  hero: { title: string; buttonText: string; buttonLink: string; slides: Slide[]; scrollText?: string; galleryTitle?: string; tagline?: string; taglineNote?: string }
  trustedBy: { title: string; hidden?: boolean /* section switched off */; reels: Reel[] }
  reviews: { title: string; hidden?: boolean; items: Review[] }
  properties: PropertyItem[]
  trash?: PropertyItem[] // deleted properties, recoverable from admin
}
