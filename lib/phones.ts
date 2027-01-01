// Phone boxes of the admin panel. Same rules as server/src/utils/people.js.
/** Only what a phone number can hold; several numbers may be written with "/" or "," between them */
export const phoneChars = (v: string) => v.replace(/[^\d\s+(),./-]/g, '')
export const isPhoneText = (v: string) => /^[\d\s+(),./-]*$/.test(v) && v.replace(/\D/g, '').length >= 10
export const CARETAKER_WRONG = 'Enter a number with at least 10 digits'
/** One mobile number: 10 to 15 digits, not one digit repeated */
export const isMobile = (v: string) => { const d = v.replace(/\D/g, ''); return /^\+?[0-9\s-]{10,20}$/.test(v.trim()) && d.length >= 10 && d.length <= 15 && !/^(\d)\1+$/.test(d) }
/** Opens the chat with this number, the text already written; a number without country code is Indian.
 *  Not wa.me: its redirect turns every emoji of the text into "\uFFFD" (seen Jan 2027) */
export const waLink = (phone: string, text: string) => `https://api.whatsapp.com/send?${phone ? `phone=${phone.replace(/\D/g, '').replace(/^0?(\d{10})$/, '91$1')}&` : ''}text=${encodeURIComponent(text)}`
/** The numbers of a booking, each once (the same number may be written in two ways) */
export const eachPhone = (l: (string | undefined)[]) => { const seen = new Set<string>(); return l.filter((n): n is string => { const d = (n ?? '').replace(/\D/g, '').slice(-10); return !!d && !seen.has(d) && !!seen.add(d) }) }
export const MOBILE_WRONG = 'Enter a valid mobile number with at least 10 digits'
/** A name has at least one letter: not only spaces, numbers or signs */
export const isName = (v: string) => v.trim().length >= 2 && new RegExp('\\p{L}', 'u').test(v)
export const NAME_WRONG = 'Enter the guest name in letters'
