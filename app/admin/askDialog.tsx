'use client'
// The admin portal's own popups, used in place of the browser's confirm(), alert() and prompt():
//   await ask({...})     → true (confirmed) or false (cancelled, Esc, click outside)
//   await tell(title, text, rows)  → a message with one button
//   await askOther({...}) → 'yes', 'other' (a third button), 'undo' (the highlighted one, if given) or null
//   await askText({...}) → the typed text, or null when cancelled
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { VIEWER_MESSAGE, isViewer } from '@/lib/viewer'

export type Ask = {
  title: string
  rows?: [string, string][] // facts shown in a box: ["Booked by", "Satyam (FM001-JAN-001)"]
  text?: ReactNode
  yes: string
  no?: string | null // null: only one button
  danger?: boolean // cannot be undone: red button
  other?: string // a third button, between the two (askOther)
  undo?: { label: string; hint: string } // a highlighted button above the others (askOther)
}

type Input = { label: string; value?: string; hint?: string; check?: (v: string) => string /* problem, or '' */ }

const OTHER = '\u0000other', UNDO = '\u0000undo'
function AskDialog({ title, rows, text, yes, no = 'Cancel', danger, other, undo, input, onAnswer }: Ask & { input?: Input; onAnswer: (v: string | null) => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const safe = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(input?.value ?? '')
  const [err, setErr] = useState('')
  const uid = useId()
  const confirmIt = () => { const e = input?.check?.(value) ?? ''; if (e) { setErr(e); field.current?.focus() } else onAnswer(value) }
  // native modal: keeps the focus inside and the page behind inactive. Focus starts on the safe answer.
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); (field.current ?? safe.current)?.focus() }, [])
  return (
    <dialog ref={box} className={other ? 'ask three' : 'ask'} aria-labelledby={uid + 't'} aria-describedby={uid + 'd'}
      onKeyDown={e => e.stopPropagation() /* Esc must not also close what is behind */}
      onCancel={e => { e.preventDefault(); onAnswer(null) }} onClick={e => { if (e.target === e.currentTarget && !input) onAnswer(null) }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <form className="ask-in" noValidate onSubmit={e => { e.preventDefault(); e.stopPropagation(); confirmIt() }}>
        <div className="ask-head">
          <span className={'ask-ic' + (danger ? ' red' : '')} aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
          </span>
          <h2 id={uid + 't'}>{title}</h2>
        </div>
        <div id={uid + 'd'}>
          {!!rows?.length && <dl>{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {text && <div className="ask-text">{text}</div>}
        </div>
        {input && <div className="ask-f">
          <label htmlFor={uid + 'i'}>{input.label}</label>
          <input id={uid + 'i'} ref={field} value={value} autoComplete="off" spellCheck={false} aria-invalid={!!err} aria-describedby={uid + 'h'} onChange={e => { setValue(e.target.value); setErr('') }} />
          <p id={uid + 'h'} role={err ? 'alert' : undefined} className={err ? 'bad' : undefined}>{err || input.hint}</p>
        </div>}
        {undo && <button type="button" className="ask-undo" aria-label={undo.label} aria-describedby={uid + 'u'} onClick={() => onAnswer(UNDO)}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
          <span><b>{undo.label}</b><small id={uid + 'u'}>{undo.hint}</small></span></button>}
        <div className="ask-btns">
          {no !== null && <button ref={safe} type="button" onClick={() => onAnswer(null)}>{no}</button>}
          {other && <button type="button" onClick={() => onAnswer(OTHER)}>{other}</button>}
          <button ref={no === null ? safe : undefined} className={danger ? 'red' : 'go'}>{yes}</button>
        </div>
      </form>
    </dialog>
  )
}

function open(q: Ask & { input?: Input }): Promise<string | null> {
  return new Promise(resolve => {
    const host = document.body.appendChild(document.createElement('div'))
    const back = document.activeElement as HTMLElement | null
    const root = createRoot(host)
    let done = false
    // a moment later: the Esc that asks the question must not also answer it
    setTimeout(() => root.render(<AskDialog {...q} onAnswer={v => {
      if (done) return // a double click answers once
      done = true
      setTimeout(() => { root.unmount(); host.remove(); back?.focus?.({ preventScroll: true }); resolve(v) })
    }} />))
  })
}

export const ask = async (q: Ask): Promise<boolean> => (await open(q)) !== null
/** The answers: 'yes', 'other', 'undo' or null (cancelled) */
export const askOther = async (q: Ask & { other: string }): Promise<'yes' | 'other' | 'undo' | null> => { const a = await open(q); return a === null ? null : a === OTHER ? 'other' : a === UNDO ? 'undo' : 'yes' }
export const askText = (q: Ask & { input: Input }): Promise<string | null> => open(q)
let showing: Promise<unknown> | null = null
/** The Viewer's message; one at a time */
export const tellViewer = async (): Promise<void> => { await (showing ??= open({ title: 'Viewer access', text: VIEWER_MESSAGE, yes: 'OK', no: null }).finally(() => { showing = null })) }
/** Before a final action that is not a request to the server: true (and the message) for a Viewer */
export const viewerStop = (): boolean => { if (isViewer()) void tellViewer(); return isViewer() }
export const tell = async (title: string, text?: ReactNode, rows?: [string, string][]): Promise<void> => { if (text !== VIEWER_MESSAGE /* already shown by api() */) await open({ title, text, rows, yes: 'OK', no: null }) }

const CSS = `
.ask{border:none;padding:0;margin:auto;background:transparent;width:min(460px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 32px);overflow:auto;border-radius:18px;box-shadow:0 25px 60px rgba(0,0,0,.3)}
.ask::backdrop{background:rgba(20,20,20,.55)}
.ask,.ask *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;text-transform:none;letter-spacing:normal}
.ask-in{background:#fff;padding:24px;color:#2b2b2b;font-size:15px;line-height:1.55}
.ask-head{display:flex;align-items:center;gap:12px}
.ask h2{margin:0;padding:0;border:none;font-size:19px;line-height:1.3;font-weight:700;color:#1f3d2b}
.ask h2::before,.ask h2::after{content:none}
.ask-ic{flex:none;display:grid;place-items:center;width:42px;height:42px;border-radius:12px;background:#fbe7c6;color:#8a5a12}
.ask-ic.red{background:#fde8e5;color:#b42318}
.ask dl{margin:18px 0 0;padding:12px 14px;background:#f7f3ec;border-radius:12px;display:grid;gap:8px}
.ask dl>div{display:grid;grid-template-columns:92px 1fr;gap:12px}
.ask dt{color:#6b5e4b;font-size:14px}
.ask dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.ask-text{margin-top:16px;color:#4a4136;text-wrap:pretty}
.ask-f{margin-top:16px}.ask-f label{display:block;font-size:14px;font-weight:600;margin-bottom:6px;color:#3f3526}
.ask-f input{width:100%;min-height:44px;padding:0 12px;border:1px solid #cfc4b0;border-radius:10px;font-size:16px;background:#fffdf9;color:inherit}
.ask-f input:focus-visible{outline:3px solid #c9a24a;outline-offset:1px}
.ask-f p{margin:6px 0 0;min-height:20px;font-size:13.5px;color:#6b5e4b}.ask-f p.bad{color:#b42318;font-weight:600}
.ask-btns{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;margin-top:22px}
.ask-btns button{min-height:44px;padding:0 18px;border-radius:10px;border:1px solid #d9cdb8;background:#fff;color:#3b3328;font-size:15px;font-weight:600;cursor:pointer}
.ask-btns button:hover{background:#f7f3ec}
.ask-btns .go{background:#1f3d2b;border-color:#1f3d2b;color:#fff}.ask-btns .go:hover{background:#2a5139}
.ask-btns .red{background:#b42318;border-color:#b42318;color:#fff}.ask-btns .red:hover{background:#96190f}
.ask-btns button:focus-visible{outline:3px solid #c9a24a;outline-offset:2px}
@media (max-width:480px){.ask-in{padding:20px}.ask-btns button{flex:1;padding:0 10px}}
.ask.three{width:min(560px,calc(100vw - 32px))}
.three .ask-btns button{flex:1 1 auto;padding:0 14px;white-space:nowrap}
.ask-undo{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;margin-top:18px;padding:10px 16px;border:2px solid #d9a63a;border-radius:12px;background:#fff1cc;color:#6b4408;text-align:left;cursor:pointer}.ask-undo:hover{background:#ffe7ab}.ask-undo:focus-visible{outline:3px solid #1f3d2b;outline-offset:2px}
.ask-undo svg{flex:none}.ask-undo b{display:block;font-size:16px;line-height:1.35}.ask-undo small{display:block;font-size:13.5px;line-height:1.4}.ask-undo+.ask-btns{margin-top:12px}
@media (max-width:560px){.three .ask-btns{flex-direction:column-reverse}.three .ask-btns button{flex:none;width:100%}}
`
