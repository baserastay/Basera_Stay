'use client'
// Booking page → "Message for caretaker": the stay, the money to take and the QR code, in Hindi or English. The admin presses send in WhatsApp.
import { useEffect, useState } from 'react'
import { caretakerMessage, type CaretakerBooking, type Lang } from '@/lib/caretakerMessage'
import { isPhoneText, waLink } from '@/lib/phones'
import { DEMO_DETAILS } from '@/lib/strictRules'
import { CopyQr } from './CheckIns'
import { Bubble } from './GuestMessages'
import { tell } from './askDialog'

const LANGS: [Lang, string][] = [['hi', 'हिंदी'], ['en', 'English']], KEY = 'caretaker-language'
const note: React.CSSProperties = { margin: '10px 0 0', fontSize: 14, lineHeight: 1.5 }

/** qrSrc: the QR picture as this page can load it, '' = none */
export default function CaretakerMessage({ booking, phone, name, qrSrc }: { booking: CaretakerBooking; phone: string; name: string; qrSrc: string }) {
  const [lang, setLang] = useState<Lang>('hi'), [news, setNews] = useState('')
  useEffect(() => { try { if (localStorage.getItem(KEY) === 'en') setLang('en') } catch {} }, [])
  const pick = (l: Lang) => { setLang(l); setNews(''); try { localStorage.setItem(KEY, l) } catch {} }
  // several numbers may be written with "/" or "," between them
  const phones = phone.split(/[/,]/).map(p => p.trim()).filter(p => isPhoneText(p) && p !== DEMO_DETAILS.caretakerPhone)
  // "UPI / QR only": the UPI and the QR picture this booking was made with, nothing else
  const [only, setOnly] = useState(false), [withId, setWithId] = useState(true), [withQr, setWithQr] = useState(true)
  const pay = booking.balance > 0, payOnly = pay && only, both = !!booking.upiId && !!qrSrc, useId = !both || withId, useQr = !!qrSrc && (!both || withQr), ready = !payOnly || (!!booking.upiId && useId) || useQr
  const text = payOnly ? caretakerMessage({ ...booking, upiId: useId ? booking.upiId : '', qr: useQr ? booking.qr : '' }, lang, 'pay') : caretakerMessage(booking, lang)
  const copy = async () => { try { await navigator.clipboard.writeText(text); setNews('Message copied.') } catch { tell('Copy this text', text) } }
  return <>
    <div role="group" aria-label="Language of the caretaker message" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
      <span style={{ fontSize: 14, fontWeight: 600, color: '#3f3526' }}>Language</span>
      {LANGS.map(([l, label]) => <button key={l} type="button" lang={l} className={l === lang ? 'ab ab-primary' : 'ab'} aria-pressed={l === lang} onClick={() => pick(l)}>{label}</button>)}
      {pay && <button type="button" className={only ? 'ab ab-primary' : 'ab'} aria-pressed={only} onClick={() => { setOnly(!only); setNews('') }}>UPI / QR only</button>}
    </div>
    {payOnly && both && <div role="group" aria-label="What to send" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', marginBottom: 12, fontSize: 14 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={withId} onChange={e => setWithId(e.target.checked)} />Send UPI ID</label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={withQr} onChange={e => setWithQr(e.target.checked)} />Send QR code</label>
    </div>}
    {!ready && <p role="status" style={{ ...note, margin: 0, padding: '10px 12px', borderRadius: 10, background: '#fbe7c6', color: '#8a5a12' }}>{both ? 'Choose the UPI ID, the QR code or both.' : 'This booking has no UPI and no QR code. Click Edit and add it under UPI for payment.'}</p>}
    {ready && <><div lang={lang} style={{ maxWidth: 440 }}><Bubble text={text} label="Caretaker message" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {payOnly && useQr && <img src={qrSrc} alt="QR code for payment" style={{ display: 'block', width: 180, maxWidth: '100%', height: 'auto', marginTop: 10, border: '1px solid #e4dccf', borderRadius: 10, background: '#fff' }} />}
    </div>
    <div className="bd-send" style={{ marginTop: 14 }}>
      {phones.map((p, i) => <a key={p} className={i ? 'ab' : 'ab ab-primary'} href={waLink(p, text)} target="_blank" rel="noreferrer">{i ? `Caretaker on ${p}` : `Send to caretaker${name && name !== DEMO_DETAILS.caretakerName ? ` (${name})` : ''}`}</a>)}
      <button type="button" className="ab" onClick={copy}>Copy caretaker message</button>
      {(payOnly ? useQr : pay && qrSrc) && <CopyQr src={qrSrc} onDone={(_ok, t) => setNews(t)} />}
    </div></>}
    {news && <p role="status" style={{ ...note, color: '#1f5f35' }}>{news}</p>}
    {ready && !phones.length && <p style={{ ...note, padding: '10px 12px', borderRadius: 10, background: '#fbe7c6', color: '#8a5a12' }}>No caretaker number in this booking. Click Edit and add it, or copy the message.</p>}
    {(payOnly ? useQr : pay && qrSrc) && <p style={{ ...note, fontSize: 13, color: '#6b5e4b' }}>The message has a link to the QR code. To send the picture itself, click Copy QR and paste it into the chat.</p>}
  </>
}
