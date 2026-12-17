import type { TextGroup } from './registry'

// "Explore" link rows inside the pages (property pages). Empty text = that link/heading hidden.
export const exploreTexts: TextGroup = {
  id: 'explore',
  title: 'Links between pages',
  items: [
    { key: 'explore.propertyTitle', label: 'Property pages: heading above the links', default: 'Explore More Basera Farmhouses' },
    { key: 'explore.toAll', label: 'Link to all farmhouses', default: 'All farmhouses on rent in Gurgaon', hint: 'Leave empty to hide this link' },
  ],
}
