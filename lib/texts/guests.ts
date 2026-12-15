import type { TextGroup } from './registry'

export const guestsTexts: TextGroup = {
  id: 'guests',
  title: 'Guest dropdown (all forms)',
  items: [
    { key: 'guests.choices', label: 'Guest choices in the dropdown (comma separated)', default: '1, 2, 3, 4, 5-10, 11-15, 16-20, 21-25, 26-40, 41-70, 70+', hint: 'Use numbers, ranges like 5-10, or 70+ for "and more". Used on the Gallery search, property page and contact page.' },
    { key: 'guests.one', label: 'Wording for 1 guest', default: '{n} Guest', hint: '{n} is replaced by the number' },
    { key: 'guests.many', label: 'Wording for more guests', default: '{n} Guests', hint: '{n} is replaced by the number or range, e.g. 5-10' },
    { key: 'guests.limitError', label: 'Error when too many guests are chosen', default: 'This property allows maximum {max} guests', hint: "{max} is replaced by the property's guest limit" },
  ],
}
