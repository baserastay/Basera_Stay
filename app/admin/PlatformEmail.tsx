'use client'
// Booking from another site → "Send email": a window with the rules to tick, room for own words and the email as the guest gets it; then it goes out at once.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, Badge, fmt } from './BackendPanels'

const API = '/api/v1/admin/platform-bookings', MAX = 2000
type Sent = { sent: boolean; reason?: string; to?: string; refused?: string[] }
type Rule = { text: string; on: boolean }

export default function PlatformEmail({ id, email, sentAt, label = 'Send email', onSent }: { id: string; email: string; sentAt?: string | null; label?: string; onSent?: () => void }) {
  const [open, setOpen] = useState(false), [news, setNews] = useState(''), [at, setAt] = useState('')
  const last = at || sentAt
  return <>
    <button type="button" className="ab" onClick={() => { setNews(''); setOpen(true) }}>{last ? `${label} again` : label}</button>
    {last && <Badge text={`Emailed ${fmt(last)}`} tone="green" />}
    {news && <span role="status" style={{ flexBasis: '100%', fontSize: 14, overflowWrap: 'anywhere', color: '#1f5f35' }}>{news}</span>}
    {open && createPortal(<EmailWindow id={id} email={email} onClose={() => setOpen(false)} onDone={to => { setOpen(false); setAt(new Date().toISOString()); setNews(`Email sent to ${to}.`); onSent?.() }} />, document.body)}
  </>
}

function EmailWindow({ id, email, onClose, onDone }: { id: string; email: string; onClose: () => void; onDone: (to: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), uid = useId()
  const [rules, setRules] = useState<Rule[] | null>(null), [note, setNote] = useState(''), [html, setHtml] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal() }, [])
  useEffect(() => { let on = true; api<{ rules: Rule[] }>(`${API}/${id}/email`).then(r => { if (!on) return; if (r.ok) setRules(r.data.rules); else setErr(r.error) }); return () => { on = false } }, [id])
  const body = rules && JSON.stringify({ rules: rules.filter(r => r.on).map(r => r.text), note: note.trim() })
  useEffect(() => {
    if (!body) return
    let on = true
    const t = setTimeout(() => api<{ html: string }>(`${API}/${id}/email/preview`, { method: 'POST', body }).then(r => { if (!on) return; if (r.ok) { setHtml(r.data.html); setErr('') } else setErr(r.error) }), html ? 400 : 0)
    return () => { on = false; clearTimeout(t) }
  }, [id, body]) // eslint-disable-line react-hooks/exhaustive-deps -- html only decides whether to wait
  const send = async () => {
    if (!body) return
    setBusy(true); setErr('')
    const r = await api<Sent>(`${API}/${id}/email`, { method: 'POST', body })
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    if (!r.data.sent) return setErr(`Not emailed: ${r.data.reason}`)
    if (r.data.refused?.length) return setErr(`The mail server did not accept ${r.data.refused.join(', ')}. Check the address.`)
    onDone(r.data.to ?? email)
  }
  return (
    <dialog ref={box} className="pe" aria-labelledby={uid} onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!busy) onClose() }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <header><h2 id={uid}>Email to the guest</h2><p>Goes to {email}</p></header>
      <div className="pe-body">
        <div>
          {rules && rules.length > 0 && <fieldset><legend>Rules in this email</legend>
            {rules.map((r, i) => <label key={i} className="pe-rule"><input type="checkbox" disabled={busy} checked={r.on} onChange={e => setRules(rules.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} /><span>{r.text}</span></label>)}
          </fieldset>}
          <label className="pe-note">Anything else to add<textarea rows={5} maxLength={MAX} disabled={busy} value={note} placeholder={'For example: Check-in from 1 PM, check-out by 11 AM.'} onChange={e => setNote(e.target.value)} /></label>
          <p className="pe-hint">What you tick and write here is only for this email. Something for every guest of this property: Bookings → Details → Property details → Extra note.</p>
        </div>
        <div><h3>What the guest gets</h3>{html ? <iframe title="Email as the guest gets it" sandbox="allow-popups" srcDoc={html} /> : !err && <p className="pe-hint" role="status">Loading…</p>}</div>
      </div>
      <footer>{err && <p role="alert">{err}</p>}<button type="button" className="ab" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="ab ab-primary" disabled={busy || !html} onClick={send}>{busy ? 'Sending…' : 'Send now'}</button></footer>
    </dialog>
  )
}

const CSS = `
.pe{border:none;padding:0;margin:auto;width:min(980px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);border-radius:18px;background:#fff;color:#2b2b2b;box-shadow:0 25px 60px rgba(0,0,0,.3);overflow:hidden}
.pe[open]{display:flex;flex-direction:column}
.pe::backdrop{background:rgba(20,20,20,.55)}
.pe,.pe *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;text-transform:none;letter-spacing:normal}
.pe header{padding:16px 22px;border-bottom:1px solid #ece4d6}.pe header h2{margin:0;padding:0;border:none;font-size:19px;color:#1f3d2b}.pe header h2::before,.pe header h2::after{content:none}
.pe header p{margin:3px 0 0;font-size:14px;color:#5b4f3e;overflow-wrap:anywhere}
.pe-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:22px;padding:18px 22px;overflow:auto;min-height:0}
.pe fieldset{border:none;margin:0 0 16px;padding:0}.pe legend,.pe h3{margin:0 0 8px;padding:0;font-size:15px;font-weight:700;color:#1f3d2b}
.pe-rule{display:flex;align-items:flex-start;gap:10px;padding:7px 0;font-size:14.5px;line-height:1.45}.pe-rule input{flex:none}.pe-rule span{min-width:0;overflow-wrap:anywhere}
.pe-note{display:block;font-size:15px;font-weight:700;color:#1f3d2b}.pe-note textarea{display:block;width:100%;margin-top:8px;padding:10px 12px;border:1px solid #cfc4b0;border-radius:10px;font:inherit;font-weight:400;font-size:16px;color:#2b2b2b;background:#fffdf9;resize:vertical}
.pe-hint{margin:8px 0 0;font-size:13px;line-height:1.5;color:#5b4f3e}
.pe iframe{display:block;width:100%;height:min(480px,55dvh);border:1px solid #e4dccf;border-radius:12px;background:#e9e4da}
.pe footer{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;padding:14px 22px;border-top:1px solid #ece4d6}.pe footer p{flex-basis:100%;margin:0;font-size:14px;font-weight:600;color:#a3352a}
@media(max-width:720px){.pe-body{grid-template-columns:minmax(0,1fr);padding:16px}.pe footer .ab{flex:1}}
`
