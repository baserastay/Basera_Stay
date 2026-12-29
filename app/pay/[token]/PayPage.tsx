'use client'
import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '../../components/Placeholder'

type Pay = { state: 'due' | 'paid' | 'closed' | 'none'; ref: string; property: string; whatsapp: string; total?: number; received?: number; amount?: number; upiId?: string; upiName?: string; ownQr?: boolean /* the owner's picture: no amount in it */; link?: string; qr?: string }
const rs = (n = 0) => `₹${n.toLocaleString('en-IN')}`

export default function PayPage({ token }: { token: string }) {
  const [p, setP] = useState<Pay | null>(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/v1/bookings/pay/${encodeURIComponent(token)}`, { cache: 'no-store' }), d = await r.json().catch(() => ({}))
      if (r.ok) { setP(d.data); setErr('') } else { setP(null); setErr(d.error || 'This page is not available right now. Please try again.') }
    } catch { setErr('No internet connection. Please try again.') }
  }, [token])
  useEffect(() => { load() }, [load])
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what) }
    catch { window.prompt('Copy this:', text) } // very old browsers, or a page without https
  }
  const wa = (text: string) => p?.whatsapp ? `https://wa.me/${p.whatsapp}?text=${encodeURIComponent(text)}` : ''
  return (
    <main className="py">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="py-box">
        <p className="py-brand">Basera Stay&apos;s</p>
        <h1>{p?.state === 'paid' ? 'Payment complete' : 'Make Payment'}</h1>
        {!p ? (err ? <p role="alert">{err}</p> : <Skeleton kind="lines" count={2} />) : <>
          <p><b>{p.property}</b><br />Booking {p.ref}</p>
          {p.state === 'paid' && <p className="py-ok" role="status">This booking is paid in full. Thank you!</p>}
          {p.state === 'closed' && <p role="status">There is nothing to pay for this booking.</p>}
          {p.state === 'none' && <p role="status">Online payment is not set up for this booking. Please ask us how to pay.</p>}
          {p.state === 'due' && <>
            <div className="py-due"><span>Amount to pay</span><b>{rs(p.amount)}</b><span>Total {rs(p.total)}, received {rs(p.received)}</span></div>
            {p.link && <a className="py-btn py-app" href={p.link}>Pay {rs(p.amount)} with a UPI app</a>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.qr && <div className={p.ownQr ? 'py-qr own' : 'py-qr'}><img src={p.qr} alt={`QR code to pay ${rs(p.amount)}`} width={210} height={210} /><p>{p.ownQr ? <>Scan with any UPI app and pay <b>{rs(p.amount)}</b></> : 'Scan with Google Pay, PhonePe, Paytm or any UPI app'}</p></div>}
            {p.upiId && <div className="py-id"><div><span>{p.link ? 'UPI ID' : 'UPI number'}</span><b>{p.upiId}</b>{p.upiName && <span>Name: {p.upiName}</span>}</div>
              <button type="button" onClick={() => copy('id', p.upiId!)}>{copied === 'id' ? 'Copied ✓' : 'Copy'}</button></div>}
            {p.upiId && <p className="py-note">{p.link ? 'If your app does not open or refuses the payment, copy the UPI ID and pay from inside the app.' : `Copy the number, open your UPI app, choose “Pay to number” and send ${rs(p.amount)}.`}{p.upiName ? ' Check that the app shows the name above before you pay.' : ''}</p>}
            {wa('') && <a className="py-btn py-wa" target="_blank" rel="noreferrer" href={wa(`Hello, I have paid ${rs(p.amount)} for booking ${p.ref}. Here is the screenshot:`)}>Send the payment screenshot on WhatsApp</a>}
            <p className="py-note">We confirm the payment after checking it, so this page can still show the amount for some time after you pay.</p>
          </>}
          {p.state === 'none' && wa('') && <a className="py-btn py-wa" target="_blank" rel="noreferrer" href={wa(`Hello, how can I pay for booking ${p.ref}?`)}>Ask us on WhatsApp</a>}
        </>}
      </div>
    </main>
  )
}

const CSS = `
.py{min-height:100vh;background:#f5f1eb;padding:24px 16px;box-sizing:border-box;color:#2b2b2b;font-size:16px;line-height:1.5}
/* plain letters, not the site's decorative capitals: a UPI ID must be easy to check */
.py,.py *{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif !important}
.py-box{max-width:480px;margin:0 auto;background:#fff;border:1px solid #ece4d6;border-radius:16px;padding:24px 20px}
.py h1{margin:0 0 12px;font-size:24px;color:#1f3d2b;line-height:1.3}
.py p{margin:0 0 14px;overflow-wrap:anywhere}
.py-brand{font-weight:700;color:#8a6a1f}
.py-due{background:#faf7f2;border:1px solid #ece4d6;border-radius:12px;padding:16px;margin-bottom:16px;text-align:center}
.py-due span,.py-id span{display:block;font-size:14px;color:#5f5546}
.py-due b{display:block;font-size:34px;line-height:1.25;color:#1f3d2b}
.py-btn{display:flex;align-items:center;justify-content:center;min-height:50px;padding:10px 14px;margin-bottom:16px;border-radius:10px;font-weight:600;text-align:center;text-decoration:none}
.py-app{background:#0f6b45;color:#fff}
.py-wa{background:#fff;color:#1f3d2b;border:1px solid #1f3d2b}
.py-qr{text-align:center;margin-bottom:16px}
.py-qr img{display:block;margin:0 auto 6px;width:210px;height:210px;border:1px solid #ece4d6;border-radius:12px}
.py-qr.own img{width:min(300px,100%);height:auto}
.py-qr p{font-size:14px;color:#5f5546;margin:0}
.py-id{display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid #ece4d6;border-radius:12px;padding:12px 14px;margin-bottom:12px}
.py-id>div{min-width:0}.py-id b{overflow-wrap:anywhere;font-size:17px}
.py-id button{flex:none;min-height:44px;padding:0 16px;border:1px solid #1f3d2b;border-radius:10px;background:#fff;color:#1f3d2b;font-size:15px;font-weight:600;cursor:pointer}
.py-note{font-size:14px;color:#5f5546}
.py-ok{background:#d9f2e0;color:#1f5f35;border-radius:10px;padding:12px;font-weight:600}
.py a:focus-visible,.py button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
@media (hover:hover) and (pointer:fine){.py-app{display:none}} /* a computer has no UPI app: scan the code */
`
