'use client'
// Guest dropdown wording + choices, editable in Admin → Website Texts → "Guest dropdown (all forms)"
import { useT } from './texts'
import { GUEST_OPTIONS, guestLabel, guestOptionsFor, guestLimitError, guestsLow } from './guestOptions'

/** "1, 2, 5-10, 70+" → ['1','2','5-10','70+']; anything unreadable is dropped; empty → built-in list */
export function parseGuestChoices(s: string): string[] {
  const list = s.split(',').map(x => x.trim().replace(/\s+/g, '')).filter(x => /^\d+(-\d+|\+)?$/.test(x) && guestsLow(x))
  return list.length ? Array.from(new Set(list)) : [...GUEST_OPTIONS]
}

export function useGuestText() {
  const t = useT()
  const options = parseGuestChoices(t('guests.choices'))
  const one = t('guests.one'), many = t('guests.many')
  return {
    options,
    label: (v: string) => guestLabel(v, one, many),
    optionsFor: (cap: number | null) => guestOptionsFor(cap, options),
    limitError: (choice: string | undefined, cap: number | null) => guestLimitError(choice, cap, t('guests.limitError')),
  }
}
