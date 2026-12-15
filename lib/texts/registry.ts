// Every fixed text on the website, editable in Admin → Website Texts.
// Each page has its own file in lib/texts/ that lists its texts (key, admin label, built-in default).
// Pages read them with useT(): t('contact.heroTitle'). A text left empty in admin shows the default.

export type TextDef = {
  key: string      // unique, "<group>.<name>" e.g. "contact.heroTitle"
  label: string    // what the admin sees, e.g. "Top banner title"
  default: string  // current wording on the website
  long?: boolean   // show a multi-line box in admin
  hint?: string    // e.g. "{email} is replaced by your email"
}
export type TextGroup = { id: string; title: string; items: TextDef[] }

/** fills {name} placeholders: fill('Hi {name}', { name: 'Raj' }) */
export const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
