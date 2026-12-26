'use client'
// Phones: one button that shows every admin section at once, so nobody has to swipe through the row of tabs.
import { useEffect, useRef, useState } from 'react'

export type MenuItem = { key: string; label: string; icon: React.ReactNode }
export default function AdminMenu({ groups, current, onPick }: { groups: [string, MenuItem[]][]; current: string; onPick: (key: string) => void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!open) return
    box.current?.showModal(); const wide = matchMedia('(min-width:641px)'), close = () => setOpen(false)
    document.documentElement.style.overflow = 'hidden'; wide.addEventListener('change', close) // a turned phone shows the normal tabs
    return () => { document.documentElement.style.overflow = ''; wide.removeEventListener('change', close) }
  }, [open])
  return (
    <>
      <button type="button" className="am-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>Menu
      </button>
      {open && <dialog ref={box} className="am" aria-label="All sections" onClose={() => setOpen(false)} onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}>
        <div>
          <header><b>All sections</b><button type="button" aria-label="Close" onClick={() => setOpen(false)}>✕</button></header>
          {groups.map(([title, items]) => <section key={title} aria-label={title}><h2>{title}</h2><div>{items.map(i => (
            <button type="button" key={i.key} aria-current={i.key === current ? 'page' : undefined} onClick={() => { setOpen(false); onPick(i.key) }}>{i.icon}<span>{i.label}</span></button>))}</div></section>)}
        </div>
      </dialog>}
    </>
  )
}
export const MENU_CSS = `
.am-btn{display:none}
.am{margin:auto 0 0;width:100%;max-width:none;max-height:88dvh;padding:0;border:0;border-radius:20px 20px 0 0;background:#f5f1eb;color:#2b2b2b;overflow-y:auto;overscroll-behavior:contain;font-family:inherit}
.am::backdrop{background:rgba(20,28,22,.55)}
.am>div{padding:14px 14px calc(18px + env(safe-area-inset-bottom))}
.am header{display:flex;align-items:center;justify-content:space-between;font-size:18px;color:#1f3d2b;padding-left:4px}
.am header button{width:44px;height:44px;border:0;background:none;font-size:18px;color:#5f5546;cursor:pointer}
.am h2{margin:14px 4px 8px!important;padding:0!important;font-size:13px!important;font-weight:600;color:#6b5e4b}
.am section>div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.am section button{display:flex;align-items:center;gap:10px;min-height:50px;padding:8px 12px;border:1px solid #e4dccf;border-radius:12px;background:#fff;color:#2b2b2b;font:inherit;font-size:14.5px;font-weight:600;line-height:1.25;text-align:left;cursor:pointer}
.am section button svg{flex:none;color:#1f3d2b}
.am section button[aria-current]{background:#1f3d2b;border-color:#1f3d2b;color:#fff}.am section button[aria-current] svg{color:#e8c77a}
.am button:focus-visible,.am-btn:focus-visible{outline:2px solid #c9a24a;outline-offset:2px}
@media (max-width:640px){
  .adm-tabs{display:flex}
  .adm-tabs-in{flex:1;min-width:0;padding-left:8px!important}
  .am-btn{display:inline-flex;align-items:center;gap:7px;flex:none;height:40px;margin:8px 0 8px 12px;padding:0 13px;border:0;border-radius:999px;background:#e8c77a;color:#1f3d2b;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
}
`
