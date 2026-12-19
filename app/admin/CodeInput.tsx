'use client'
// Property code box: the letters are fixed by the property's type (FM farm · HL hotel · AB Airbnb),
// only the number is typed. A number already in use says which property has it and suggests a free code.
import { useId } from 'react'

const KIND: Record<string, string> = { FM: 'Farm', HL: 'Hotel', AB: 'Airbnb' }
const G = '#1f3d2b'
/** "7" → "007" (codes have at least 3 digits) */
export const padDigits = (d: string) => (d ? d.padStart(3, '0') : '')
/** digits of a code with these letters ("HL012" → "012"), '' when the code has other letters */
export const digitsOf = (code: string | undefined, letters: string) => {
  const c = (code ?? '').trim().toUpperCase()
  return c.startsWith(letters) ? c.slice(letters.length).replace(/\D/g, '') : ''
}

export default function CodeInput({ label, letters, digits, onDigits, takenBy, suggested, variant }: {
  label: string
  variant?: 'wizard' // label styled like the Add-property wizard's labels
  letters: string // FM / HL / AB
  digits: string // what is typed after the letters
  onDigits: (d: string) => void
  takenBy?: string // name of the property already using this code
  suggested: string // next free code, e.g. HL003
}) {
  const id = useId()
  const full = letters + padDigits(digits)
  const err = !digits ? `Enter the number, e.g. ${suggested}` : takenBy ? `${full} is already used by “${takenBy}”.` : ''
  const use = (
    <button type="button" onClick={() => onDigits(suggested.slice(letters.length))}
      style={{ border: `1px dashed ${G}`, background: '#fff', color: G, borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
      Use {suggested}
    </button>
  )
  return (
    <div>
      <label htmlFor={id} style={variant === 'wizard' ? { display: 'block', fontSize: 13, fontWeight: 600, color: '#4a4136', margin: '0 0 6px' } : { display: 'block', fontSize: 12, fontWeight: 600, color: '#6b5e4b', margin: '14px 0 6px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</label>
      <div style={{ display: 'flex', alignItems: 'stretch', maxWidth: 320, border: `1px solid ${err ? '#fca5a5' : '#e4dccf'}`, borderRadius: 10, background: '#fffdf9', overflow: 'hidden' }}>
        <span title={`${KIND[letters]} properties always start with ${letters}`} style={{ display: 'flex', alignItems: 'center', padding: '0 12px', background: '#f3ede3', color: G, fontWeight: 700, fontSize: 15, letterSpacing: '0.04em', borderRight: '1px solid #e4dccf' }}>{letters}</span>
        <input id={id} className="code-in" inputMode="numeric" autoComplete="off" maxLength={4} placeholder={suggested.slice(letters.length)} value={digits} aria-invalid={!!err}
          onChange={e => onDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
          onBlur={() => { if (digits && digits.length < 3) onDigits(padDigits(digits)) }}
          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', padding: '10px 12px', fontSize: 15, fontFamily: 'inherit', letterSpacing: '0.06em' }} />
      </div>
      <div role={err ? 'alert' : undefined} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}>
        {err
          ? <><span style={{ color: '#b91c1c' }}>⚠ {err}</span>{full !== suggested && <>Suggested: {use}</>}</>
          : <>
            <span style={{ color: '#6b5e4b' }}>Shown as:</span>
            <code style={{ background: '#eef5f0', color: G, borderRadius: 6, padding: '3px 8px', fontSize: 12.5, fontWeight: 600 }}>{full}</code>
            <span style={{ fontSize: 11, fontWeight: 600, color: G, background: '#e8f3ec', borderRadius: 999, padding: '2px 8px' }}>{KIND[letters]} · {letters}</span>
            <span style={{ fontSize: 12, color: '#8a7d6a' }}>Only numbers. Next free: {suggested}</span>
          </>}
      </div>
    </div>
  )
}
