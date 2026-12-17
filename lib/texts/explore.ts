import type { TextGroup } from './registry'

// "Explore" link rows inside the pages (party page, amenities, property pages). Empty text = that link/heading hidden.
export const exploreTexts: TextGroup = {
  id: 'explore',
  title: 'Links between pages',
  items: [
    { key: 'explore.partyTitle', label: 'Party page: heading above the links', default: 'Plan Your Party' },
    { key: 'explore.amenitiesTitle', label: 'Amenities page: heading above the links', default: 'Find These Amenities at Our Farmhouses' },
    { key: 'explore.propertyTitle', label: 'Property pages: heading above the links', default: 'Explore More Basera Farmhouses' },
    { key: 'explore.toParty', label: 'Link to the party page', default: 'Farmhouse for party in Gurgaon', hint: 'Leave empty to hide this link' },
    { key: 'explore.toAmenities', label: 'Link to amenities', default: 'All farmhouse amenities', hint: 'Leave empty to hide this link' },
    { key: 'explore.toAll', label: 'Link to all farmhouses', default: 'All farmhouses on rent in Gurgaon', hint: 'Leave empty to hide this link' },
    { key: 'explore.toContact', label: 'Link to contact / booking', default: 'Book a farmhouse', hint: 'Leave empty to hide this link' },
  ],
}
