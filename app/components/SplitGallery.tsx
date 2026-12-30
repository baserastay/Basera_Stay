'use client'

// Gallery listing split into sections by tag: Farmhouses, Airbnb and any tag the admin added
// (Admin → Properties → tags & sections). Each property belongs to one tag via its "Property type".
import { useState, useEffect } from 'react'
import PropertyGallery from '@/app/components/PropertyGallery'
import { useContent } from '@/lib/useContent'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { useT } from '@/lib/texts'

type Stay = { checkIn: string; checkOut: string; guestsMin?: number; guests?: string } | null
export type View = string // 'all' | 'farm' | 'hotel' | 'tag:…'

/** `view` / `onViewChange` let the page control the tab (Gallery's "Property Type" search field); without them the tabs manage themselves */
export default function SplitGallery({ stay, view: viewProp, onViewChange }: { stay?: Stay; view?: View; onViewChange?: (v: View) => void }) {
  const content = useContent()
  const t = useT()
  const [ownView, setOwnView] = useState<View>('all')
  const view = viewProp ?? ownView
  const setView = (v: View) => { setOwnView(v); onViewChange?.(v) }
  // /Gallery?type=hotel (nav "Airbnb" button) or ?type=farm opens that section directly
  useEffect(() => {
    if (viewProp !== undefined) return // the page reads the link itself
    const t = new URLSearchParams(window.location.search).get('type')
    if (t) setOwnView(t)
  }, [viewProp])
  const props = content?.properties ?? []
  const KINDS = stayTypesOf(content?.stayTypes)
  // every property stays listed; ones too small for the group are greyed out with a "Call us" note
  const groups: Record<string, string[]> = Object.fromEntries(KINDS.list.map(k => [k.key, props.filter(p => stayKind(p, content?.stayTypes ?? null) === k.key).map(p => p.id)]))
  // tags that have properties, in the admin's order
  const used = KINDS.list.filter(k => groups[k.key].length)

  const shown = used.some(k => k.key === view) ? view : 'all' // a section with no properties: show everything

  // Only one kind on the site → plain listing, exactly like before
  if (!KINDS.splitSections || used.length < 2) return <PropertyGallery stay={stay} />

  return (
    <div>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="sg-tabs-wrap">
        <div className="sg-tabs" role="tablist">
          {([['all', '', t('gallery.tabAll'), ' ' + t('gallery.tabAllSuffix'), props.length], ...used.map(k => [k.key, k.icon, k.label, '', groups[k.key].length])] as [string, string, string, string, number][]).map(([k, icon, l, extra, n]) => (
            <button key={k} role="tab" aria-selected={shown === k} className={shown === k ? 'on' : ''} onClick={() => setView(k)}>
              {icon && <span className="sg-ti" aria-hidden="true">{icon}</span>}
              <span className="sg-tl">{l}{extra && <span className="sg-tx">{extra}</span>}</span> <b>{n}</b>
            </button>
          ))}
        </div>
      </div>
      {used.filter(K => shown === 'all' || shown === K.key).map(K => {
        const k = K.key
        return (
          <section key={k} className="sg-sec" style={{ ['--ac' as any]: K.color, ['--soft' as any]: K.soft }}>
            <div className="sg-head">
              <span className="sg-icon" aria-hidden="true">{K.icon}</span>
              <div style={{ minWidth: 0 }}>
                <h2>{K.label} <small>{groups[k].length === 1 ? `1 ${t('gallery.wordProperty')}` : t('gallery.sectionCount', { n: groups[k].length })}</small></h2>
                {K.points && <ul className="sg-pts">{K.points.split('·').map(x => x.trim()).filter(Boolean).map(x => <li key={x}><span aria-hidden="true">✓</span>{x}</li>)}</ul>}
              </div>
            </div>
            {groups[k].length
              ? <PropertyGallery stay={stay} ids={groups[k]} />
              : <p style={{ textAlign: 'center', color: '#6b5e4b', padding: '24px 16px', margin: 0 }}>{t('gallery.sectionNoneFit', { kind: K.label, n: stay?.guestsMin ?? '' })}</p>}
          </section>
        )
      })}
    </div>
  )
}

const CSS = `
.sg-tabs-wrap{position:sticky;top:0;z-index:40;background:rgba(246,242,236,.92);backdrop-filter:blur(8px);padding:14px 16px}
.sg-tabs{width:fit-content;min-width:min(520px,100%);max-width:100%;overflow-x:auto;scrollbar-width:none;margin:0 auto;display:flex;background:#fff;border:1px solid #e7e0d6;border-radius:999px;padding:4px;gap:4px}
.sg-tabs::-webkit-scrollbar{display:none}
.sg-tabs button{flex:1 0 auto;padding-left:14px!important;padding-right:14px!important;border:0;background:transparent;border-radius:999px;padding:10px 8px;min-height:42px;font:600 14px sans-serif;color:#374151;cursor:pointer;white-space:nowrap}
.sg-ti{margin-right:6px}
.sg-tabs button b{display:inline-block;margin-left:4px;background:#f3f4f6;border-radius:999px;padding:1px 8px;font-size:12px}
.sg-tabs button.on{background:#1f3d2b;color:#fff}
.sg-tabs button.on b{background:rgba(255,255,255,.2)}
.sg-sec{max-width:1400px;margin:8px auto 0}
.sg-head{position:relative;overflow:hidden;display:flex;gap:18px;align-items:center;margin:0 clamp(1rem,4vw,2rem);padding:20px 24px 20px 28px;background:linear-gradient(110deg,var(--soft) 0%,#fff 85%);border:1px solid color-mix(in srgb,var(--ac) 20%,transparent);border-radius:18px;box-shadow:0 6px 20px color-mix(in srgb,var(--ac) 10%,transparent)}
.sg-head::before{content:'';position:absolute;left:0;top:0;bottom:0;width:6px;background:var(--ac)}
.sg-head::after{content:'';position:absolute;right:-60px;top:-60px;width:200px;height:200px;border-radius:50%;background:var(--ac);opacity:.06}
.sg-icon{flex-shrink:0;width:60px;height:60px;display:grid;place-items:center;font-size:30px;line-height:1;background:#fff;border-radius:16px;box-shadow:0 4px 12px color-mix(in srgb,var(--ac) 22%,transparent),inset 0 0 0 1px color-mix(in srgb,var(--ac) 22%,transparent)}
.sg-head h2{margin:0;display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font:700 1.75rem/1.2 'Playfair Display',serif;color:color-mix(in srgb,var(--ac) 70%,#111)}
.sg-head h2 small{font:600 12.5px/1.5 'Poppins',sans-serif;color:#fff;background:var(--ac);border-radius:999px;padding:3px 12px;letter-spacing:.01em}
.sg-pts{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.sg-pts li{display:inline-flex;align-items:center;gap:6px;font:500 13px/1.3 'Poppins',sans-serif;color:#374151;background:#fff;border:1px solid color-mix(in srgb,var(--ac) 18%,transparent);border-radius:999px;padding:5px 12px}
.sg-pts li span{display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:var(--soft);color:var(--ac);font-size:10px;font-weight:700}
@media (max-width:640px){
  .sg-tabs-wrap{padding:10px 12px}
  .sg-tabs{min-width:100%;padding:3px;gap:2px}
  .sg-ti{margin-right:0}
  .sg-tabs button{flex:1 0 auto;font-size:13px;padding:8px 6px;min-height:40px;display:flex;align-items:center;justify-content:center;gap:4px}
  .sg-tabs button:first-child{flex:0 0 auto;padding:8px 12px}
  .sg-tx{display:none}
  .sg-tl{min-width:0;overflow:hidden;text-overflow:ellipsis}
  .sg-tabs button b{margin-left:2px;padding:0 6px;font-size:11px;flex-shrink:0}
  .sg-head{margin:0 12px;padding:14px 14px 14px 20px;gap:12px;border-radius:14px}
  .sg-icon{width:42px;height:42px;font-size:22px;border-radius:11px}
  .sg-head h2{font-size:1.2rem;gap:4px 8px}
  .sg-head h2 small{font-size:11.5px;padding:1px 9px}
  .sg-pts{gap:6px;margin-top:8px}
  .sg-pts li{font-size:12px;padding:4px 9px}
}
@media (max-width:380px){
  .sg-tabs-wrap{padding:10px 8px}
  .sg-tabs button{font-size:12px;padding:8px 3px;gap:3px}
  .sg-tabs button:first-child{padding:8px 9px}
  .sg-tabs button b{padding:0 5px;font-size:10.5px}
}
`
