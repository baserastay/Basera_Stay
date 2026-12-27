'use client'
// Channel Manager: the picture of what is connected with what, and the two calendar links of one platform.
import { useEffect, useId, useState, type ReactNode } from 'react'
import { api, fmt } from './BackendPanels'
import { ask, tell } from './askDialog'
import type { Link } from './ChannelPanel'

const BASE = '/api/v1/admin/channels'
export type Tone = 'green' | 'red' | 'amber' | 'gray'
export type Node = { key: string; title: string; icon?: ReactNode; sub: ReactNode; label: string; tone: Tone; on?: boolean; onClick: () => void }

/** One thing in the middle, everything connected to it on both sides. On a phone: one below the other */
export function Hub({ name, center, nodes, legend }: { name: string; center: ReactNode; nodes: Node[]; legend: string }) {
  const half = Math.ceil(nodes.length / 2), sides = [nodes.slice(0, half), nodes.slice(half)]
  return <div className="hub" role="group" aria-label={name}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {sides.map((list, s) => list.map((n, i) => { const y = ((i + 0.5) / list.length) * 100, [a, b, c] = s ? [60, 65, 70] : [40, 35, 30]; return <path key={n.key} className={n.tone} d={`M${a} 50 C${b} 50 ${b} ${y} ${c} ${y}`} /> }))}
    </svg>
    <div className="hub-mid">{center}</div>
    {sides.map((list, s) => list.length > 0 && <div key={s} className={`hub-side s${s}`}>{list.map(n =>
      <div key={n.key}><button type="button" className={`hub-node ${n.tone}`} aria-label={n.label} aria-pressed={n.on} onClick={n.onClick}>{n.icon}<span><b>{n.title}</b><small>{n.sub}</small></span></button></div>)}</div>)}
    <p className="hub-key"><i className="green" />Connected <i className="amber" />Not finished <i className="red" />Problem <i className="gray" />Not connected. {legend}</p>
  </div>
}

const copyText = async (url: string, done: () => void) => { try { await navigator.clipboard.writeText(url); done() } catch { await tell('Copy this link', url) } }
/** A link that can be read and copied */
function LinkBox({ label, url }: { label: string; url: string }) {
  const id = useId(), [copied, setCopied] = useState(false)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2500); return () => clearTimeout(t) }, [copied])
  return <div className="lk-box"><label htmlFor={id}>{label}</label><div><input id={id} readOnly value={url} onFocus={e => e.target.select()} /><button type="button" className="ab ab-primary" onClick={() => copyText(url, () => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button></div></div>
}
const Dot = ({ tone, children }: { tone: Tone; children: ReactNode }) => <p className="lk-state"><i className={tone} />{children}</p>

/** Both directions between this website and one platform, for a property or one room category */
export function LinkPair({ link, account = '', site, channel, propertyId, room, count, online, minutes, onChanged }: {
  link?: Link; account?: string; site: string; channel: string; propertyId: string; room: string; count: number | null; online: boolean; minutes: number; onChanged: (said: string) => void
}) {
  const id = useId(), has = !!link?.hasImport, linkId = link?.id
  const [theirs, setTheirs] = useState<{ url?: string; error?: string } | null>(null), [edit, setEdit] = useState(false), [url, setUrl] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const [turn, setTurn] = useState(0) // the saved link is loaded again after a change
  useEffect(() => {
    if (!linkId || !has) return setTheirs(null)
    let live = true
    api<{ url: string }>(`${BASE}/links/${linkId}/import`).then(r => { if (live) setTheirs(r.ok ? { url: r.data.url } : { error: r.error }) })
    return () => { live = false }
  }, [linkId, has, turn])
  const send = async (what: string, path: string, method: string, body: object | null, said: string) => {
    setBusy(what); setErr('')
    const r = await api(BASE + path, { method, ...(body && { body: JSON.stringify(body) }) }); setBusy('')
    if (!r.ok) { setErr(r.error); return }
    setEdit(false); setUrl(''); setTurn(n => n + 1); onChanged(said)
  }
  const make = (importUrl: string, said: string) => send(importUrl ? 'theirs' : 'ours', '/links', 'POST', { provider: 'ical', channel, propertyId, room, account, importUrl }, said)
  const save = () => (link ? send('theirs', `/links/${link.id}`, 'PATCH', { importUrl: url }, `The link of ${site} is saved.`) : make(url, `${site} is connected. Now add our link there.`))
  const another = async () => { if (link && await ask({ title: 'Make a new link?', text: `The old link stops working at once. Put the new one into ${site}, otherwise dates booked here stay open there.`, yes: 'Make new link', no: 'Keep the old one', danger: true })) send('ours', `/links/${link.id}/new-link`, 'POST', null, `New link made. Add it in ${site} and delete the old one there.`) }
  const drop = async () => { if (link && await ask({ title: `Remove the link of ${site}?`, text: `Bookings from ${site} then no longer come in. Bookings already saved stay.`, yes: 'Remove link', no: 'Keep', danger: true })) send('theirs', `/links/${link.id}`, 'PATCH', { importUrl: '' }, `The link of ${site} is removed.`) }
  if ((count ?? 1) > 1 && channel !== 'airbnb' && !link) return <p className="lk-no">{site} offers calendar links only for room types with one room, and there are {count} here. Close sold out dates on {site} by hand.</p>
  return <>
    <div className="lk-pair">
      <section aria-label={`Basera to ${site}`}>
        <h4>Basera <span aria-hidden="true">→</span><span className="sr"> to </span> {site}</h4>
        <p>Dates booked or blocked on Basera automatically get blocked on {site}.</p>
        {link?.exportUrl ? <>
          <LinkBox label={online ? `Paste this link in ${site}, under “Import calendar”` : `Test link. ${site} will not accept it`} url={link.exportUrl} />
          {!online && <p className="cm-warn">This link opens only on this computer. Copy the link for {site} from the admin of your live website.</p>}
          <Dot tone={link.error ? 'red' : link.sentAt ? 'green' : 'amber'}>{link.error || (link.sentAt ? `${site} last read it ${fmt(link.sentAt)}` : `${site} has not read it yet`)}</Dot>
          <div className="cm-act"><button type="button" className="ab" disabled={!!busy} onClick={another}>Make a new link</button></div>
        </> : <><Dot tone="gray">No link yet</Dot><div className="cm-act"><button type="button" className="ab" disabled={!!busy} onClick={() => make('', `Our link for ${site} is ready. Copy it and add it there.`)}>{busy === 'ours' ? 'Creating…' : 'Create our link'}</button></div></>}
      </section>
      <section aria-label={`${site} to Basera`}>
        <h4>{site} <span aria-hidden="true">→</span><span className="sr"> to </span> Basera</h4>
        <p>Dates booked or blocked on {site} automatically get blocked on Basera.</p>
        {has && !edit ? <>
          {theirs?.url ? <LinkBox label={`Link you added from ${site}`} url={theirs.url} /> : <p>{theirs?.error ?? 'Loading the link…'}</p>}
          <Dot tone={link!.readError ? 'red' : link!.readAt ? 'green' : 'amber'}>{link!.readError || (link!.readAt ? `We last read it ${fmt(link!.readAt)}, then every ${minutes} minutes` : 'Reading it now…')}</Dot>
          <div className="cm-act"><button type="button" className="ab" disabled={!!busy} onClick={() => { setUrl(''); setErr(''); setEdit(true) }}>Change link</button><button type="button" className="ab" disabled={!!busy} onClick={drop}>Remove link</button></div>
        </> : <form onSubmit={e => { e.preventDefault(); save() }}>
          <div className="lk-box"><label htmlFor={id}>Paste the link from {site}, under “Export calendar”</label><div><input id={id} type="url" required maxLength={2000} autoComplete="off" placeholder="https://" value={url} onChange={e => { setUrl(e.target.value.trim()); setErr('') }} /><button type="submit" className="ab ab-primary" disabled={!!busy || !url}>{busy === 'theirs' ? 'Checking…' : 'Save'}</button></div></div>
          {!edit && <Dot tone="gray">No link yet. Bookings from {site} do not come in.</Dot>}
          {edit && <div className="cm-act"><button type="button" className="ab" onClick={() => { setEdit(false); setErr('') }}>Cancel</button></div>}
        </form>}
      </section>
    </div>
    {err && <p role="alert" className="cm-err">{err}</p>}
  </>
}

/** Any picture becomes a small PNG, so it loads fast and carries nothing but the picture */
async function smallLogo(file: File) {
  const url = URL.createObjectURL(file), img = new Image()
  try {
    img.src = url; await img.decode()
    const w = img.naturalWidth || 160, h = img.naturalHeight || 96, k = Math.min(1, 160 / w, 96 / h), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}
/** Choose, see, change and remove the logo of a platform */
export function LogoPick({ value, onChange, onError, disabled }: { value: string; onChange: (logo: string) => void; onError: (text: string) => void; disabled?: boolean }) {
  const pick = async (f?: File) => { if (!f) return; if (f.size > 15_000_000) return onError('This picture is too large. Choose one below 15 MB.'); try { onChange(await smallLogo(f)) } catch { onError('This file cannot be used. Choose a PNG, JPG, WebP or SVG picture.') } }
  return <div className="lg-pick">
    {/* eslint-disable-next-line @next/next/no-img-element */ value && <img src={value} alt="Chosen logo" />}
    <label className={disabled ? 'ab off' : 'ab'}>{value ? 'Change logo' : 'Add logo'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" disabled={disabled} onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} /></label>
    {value && <button type="button" className="ab" disabled={disabled} onClick={() => onChange('')}>Remove logo</button>}
  </div>
}

export const PARTS_CSS = `
.lg-pick{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.lg-pick>img{width:64px;height:40px;padding:4px;border:1px solid #e3d9c7;background:#fff;object-fit:contain;border-radius:8px}.cm-site .lg-pick>img{display:none}
.cm .lg-pick label.ab,.pfd .lg-pick label.ab{position:relative;display:inline-flex;align-items:center;width:auto;margin:0;cursor:pointer}.lg-pick label input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.lg-pick label:focus-within{outline:2px solid #1f3d2b;outline-offset:2px}.lg-pick .off{opacity:.55}
.hub{position:relative;display:grid;grid-template-columns:30fr 10fr 20fr 10fr 30fr;align-items:stretch;padding:20px 0 34px}
.hub svg{position:absolute;inset:20px 0 34px;width:100%;height:calc(100% - 54px)}
.hub path{fill:none;stroke-width:2.5;vector-effect:non-scaling-stroke;stroke:#2f7d4a}.hub path.amber{stroke:#c98a1b;stroke-dasharray:7 5}.hub path.red{stroke:#b93a2c}.hub path.gray{stroke:#cfc4b0;stroke-dasharray:3 6}
.hub-mid{grid-area:1/3;align-self:center;position:relative;display:grid;justify-items:center;gap:4px;padding:20px 12px;background:#1f3d2b;color:#fff;text-align:center;border-radius:14px;overflow-wrap:anywhere}
.hub-mid img{height:56px;width:auto}.hub-mid b{font-size:16px;line-height:1.3}.hub-mid small{font-size:13px;color:#dfe8e0}
.hub-side{position:relative;display:grid;grid-auto-rows:1fr;grid-row:1}.hub-side.s0{grid-column:1}.hub-side.s1{grid-column:5}.hub-side>div{display:grid;align-items:center;padding:7px 0}
.hub-node{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:10px 14px;background:#fff;border:1px solid #e3d9c7;border-left:4px solid #cfc4b0;border-radius:12px;font:inherit;text-align:left;color:#2b2b2b;cursor:pointer}
.hub-node:hover{background:#fdfaf4}.hub-node.green{border-left-color:#2f7d4a}.hub-node.amber{border-left-color:#c98a1b}.hub-node.red{border-left-color:#b93a2c}
.hub-node[aria-pressed=true]{outline:2px solid #1f3d2b;outline-offset:1px}
.hub-node>img{flex:none;width:34px;height:26px;object-fit:contain}.hub-node>span{min-width:0;display:grid;gap:3px}.hub-node b{font-size:15px;overflow-wrap:anywhere}.hub-node small{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;color:#5f5546}.hub-node small img{height:16px;width:auto;max-width:28px;object-fit:contain}
.hub-key{position:absolute;left:0;right:0;bottom:0;margin:0;font-size:13px;color:#5f5546;text-align:center}.hub-key i,.lk-state i{display:inline-block;width:9px;height:9px;margin:0 5px 0 10px;border-radius:50%;background:#b9ad98}
:is(.hub-key,.lk-state) .green{background:#2f7d4a}:is(.hub-key,.lk-state) .amber{background:#c98a1b}:is(.hub-key,.lk-state) .red{background:#b93a2c}
.cm-site .lk-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.lk-pair>section{display:grid;align-content:start;gap:10px;padding:18px;background:#faf6ee;border:1px solid #ebe3d4;border-radius:12px}
.rv .lk-pair h4{margin:0!important;font-size:16px;font-weight:700;color:#1f3d2b}
.lk-box{display:grid;gap:6px}.lk-box label{font-size:14px;font-weight:600;color:#3f3526}.lk-box>div{display:flex;gap:8px}
.lk-box input{flex:1;min-width:0;height:42px;padding:0 12px;border:1px solid #d9cdb8;background:#fff;font:inherit;font-size:14px;color:#2b2b2b;text-overflow:ellipsis;border-radius:8px}
.cm-site .lk-state{display:block;font-size:14px;color:#3f3526;overflow-wrap:anywhere}.lk-state i{margin-left:0}
.lk-pair form{display:grid;gap:10px}.lk-no{padding:14px 16px;background:#faf6ee}
.cm .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (max-width:760px){
  .hub{grid-template-columns:minmax(0,1fr);padding:0;gap:0}.hub svg{display:none}
  .hub-mid,.hub-side.s0,.hub-side.s1{grid-area:auto;grid-column:1}.hub-mid{justify-items:center;padding:16px}
  .hub-side{margin-left:18px;border-left:2px solid #cfc4b0;border-radius:0!important}#cm-site{scroll-margin-top:150px}.hub-side>div{position:relative;padding:6px 0 6px 20px}.hub-side>div::before{content:"";position:absolute;left:0;top:50%;width:20px;border-top:2px solid #cfc4b0}
  .hub-key{position:static;order:9;padding-top:10px;text-align:left}.hub-key i:first-child{margin-left:0}
  .cm-site .lk-pair{grid-template-columns:minmax(0,1fr)}.lk-pair>section{padding:14px}.lk-box input{font-size:16px}
}
`
