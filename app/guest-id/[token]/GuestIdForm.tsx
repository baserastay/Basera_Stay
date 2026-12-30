'use client'
import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '../../components/Placeholder'
import { cleanEmail } from '@/lib/email'
import { validPhone } from '@/lib/saveEnquiry'

const ID_TYPES = ['Aadhaar', 'Driving licence', 'Passport', 'Voter ID', 'Other government ID']
type Info = { property: string; checkIn: string; checkOut: string; expected: number; received: number }
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

/** Phone photos are 5–10 MB: made smaller on the phone first, so the upload is quick on mobile data. Falls back to the original. */
async function smaller(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, 1800 / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.85))
    return out && out.size < file.size ? out : file
  } catch { return file }
}

function Photo({ label, file, onFile, required }: { label: string; file: File | null; onFile: (f: File | null) => void; required?: boolean }) {
  const [url, setUrl] = useState('')
  useEffect(() => { if (!file) { setUrl(''); return } const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  return (
    <label className="gi-photo">
      <span>{label}{required ? ' *' : ' (optional)'}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={`${label} preview`} /> : <span className="gi-empty">Take or choose a photo</span>}
      <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} onChange={e => onFile(e.target.files?.[0] ?? null)} />
    </label>
  )
}

export default function GuestIdForm({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [dead, setDead] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [idType, setIdType] = useState(ID_TYPES[0])
  const [front, setFront] = useState<File | null>(null)
  const [back, setBack] = useState<File | null>(null)
  const [consent, setConsent] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const url = `/api/v1/bookings/ids/${encodeURIComponent(token)}`
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: 'no-store' }); const d = await r.json().catch(() => ({}))
      if (r.ok) { setInfo(d.data); setDead('') } else setDead(d.error || 'This page is not available right now. Please try again.')
    } catch { setDead('No internet connection. Please try again.') }
  }, [url])
  useEffect(() => { load() }, [load])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!validPhone(phone)) return setErr('Please enter a valid mobile number.') // before the photos are sent
    if (!front) return setErr('Please add a photo of the front of your ID.')
    setBusy(true); setErr('')
    try {
      const body = new FormData()
      body.set('name', name.trim()); body.set('phone', phone.trim()); body.set('email', email.trim()); body.set('idType', idType); body.set('consent', consent ? 'yes' : 'no')
      body.set('front', await smaller(front), 'front.jpg'); if (back) body.set('back', await smaller(back), 'back.jpg')
      const r = await fetch(url, { method: 'POST', body }); const d = await r.json().catch(() => ({}))
      if (!r.ok) setErr(d.error || 'The upload did not work. Please try again.')
      else { setDone(name.trim()); setName(''); setPhone(''); setEmail(''); setFront(null); setBack(null); setConsent(false); load() }
    } catch { setErr('No internet connection. Please try again.') }
    setBusy(false)
  }

  return (
    <main className="gi">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="gi-box">
        <p className="gi-brand">Basera Stay&apos;s</p>
        <h1>Guest ID verification</h1>
        {!info ? (dead ? <p role="alert">{dead}</p> : <Skeleton kind="lines" count={2} />) : <>
          <p><b>{info.property}</b><br />{day(info.checkIn)} to {day(info.checkOut)}</p>
          <p className="gi-count">{info.received}{info.expected ? ` of ${info.expected}` : ''} IDs received</p>
          {done ? (
            <div role="status">
              <p className="gi-ok">Thank you, {done}. Your ID has been received.</p>
              <button type="button" onClick={() => setDone('')}>Add another guest</button>
            </div>
          ) : (
            <form onSubmit={submit}>
              <p>Every guest uploads their own ID once.</p>
              <label className="gi-f">Full name (as on the ID) *<input value={name} onChange={e => setName(e.target.value)} required minLength={2} maxLength={100} autoComplete="name" /></label>
              <label className="gi-f">Mobile number *<input type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} required maxLength={20} autoComplete="tel" placeholder="10-digit number" /></label>
              <label className="gi-f">Email (optional)<input type="email" value={email} onChange={e => setEmail(cleanEmail(e.target.value))} maxLength={254} autoComplete="email" placeholder="name@example.com" /></label>
              <label className="gi-f">ID type *<select value={idType} onChange={e => setIdType(e.target.value)}>{ID_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
              <div className="gi-photos"><Photo label="Front of ID" file={front} onFile={setFront} required /><Photo label="Back of ID" file={back} onFile={setBack} /></div>
              <label className="gi-c"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required /><span>I agree that Basera Stay&apos;s may store this ID and my contact details to verify guests for this stay.</span></label>
              <p className="gi-note">🔒 Only the Basera team can see these details; other guests cannot. The ID photos are deleted 30 days after check-out.</p>
              {err && <p role="alert" className="gi-err">{err}</p>}
              <button disabled={busy}>{busy ? 'Uploading…' : 'Submit ID'}</button>
            </form>
          )}
        </>}
      </div>
    </main>
  )
}

const CSS = `
.gi{min-height:100vh;background:#f5f1eb;padding:24px 16px;box-sizing:border-box;color:#2b2b2b;font-size:16px;line-height:1.5}
/* plain letters, not the site's decorative capitals: names must be easy to check against the ID */
.gi,.gi *{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif !important}
.gi-box{max-width:520px;margin:0 auto;background:#fff;border:1px solid #ece4d6;border-radius:16px;padding:24px 20px}
.gi h1{margin:0 0 12px;font-size:24px;color:#1f3d2b;line-height:1.3}
.gi p{margin:0 0 14px}
.gi-brand{font-weight:700;color:#8a6a1f}
.gi-count{display:inline-block;background:#e8f3ec;color:#1f5f35;border-radius:8px;padding:4px 10px;font-size:14px;font-weight:600}
.gi-f{display:block;font-weight:600;font-size:15px;margin-bottom:16px}
.gi-f input,.gi-f select{display:block;width:100%;margin-top:6px;padding:12px;font:inherit;font-weight:400;font-size:16px;border:1px solid #cfc4b0;border-radius:10px;background:#fff;color:inherit}
.gi-photos{display:grid;align-items:end;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
.gi-photo{position:relative;font-size:15px;font-weight:600;cursor:pointer;min-width:0}
.gi-photo img,.gi-empty{display:flex;align-items:center;justify-content:center;text-align:center;width:100%;height:120px;margin-top:6px;border:2px dashed #cfc4b0;border-radius:10px;object-fit:cover;font-weight:400;font-size:14px;color:#6b5e4b;padding:8px}
.gi-photo img{border-style:solid;padding:0}
.gi-photo input{position:absolute;inset:0;opacity:0;cursor:pointer}
.gi-photo:focus-within img,.gi-photo:focus-within .gi-empty{outline:3px solid #1f3d2b;outline-offset:2px}
.gi-c{display:flex;gap:10px;align-items:flex-start;margin-bottom:12px;font-size:15px}
.gi-c input{width:20px;height:20px;flex-shrink:0;margin:2px 0 0}
.gi-note{font-size:14px;color:#6b5e4b}
.gi-err{color:#a3352a;font-weight:600}
.gi-ok{background:#d9f2e0;color:#1f5f35;border-radius:10px;padding:12px;font-weight:600}
.gi button{width:100%;min-height:48px;border:none;border-radius:10px;background:#1f3d2b;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.gi button:disabled{opacity:.6}
.gi button:focus-visible,.gi input:focus-visible,.gi select:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
`
