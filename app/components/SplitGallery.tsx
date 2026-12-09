'use client'

// Gallery listing split into Farmhouses and Hotels (by the admin "Property type").
// Hotel = propertyType "Hotel"; everything else counts as Farmhouse.
import { useState, useEffect } from 'react'
import PropertyGallery, { capacityOf } from '@/app/components/PropertyGallery'
import { useContent } from '@/lib/useContent'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'

type Stay = { checkIn: string; checkOut: string; guestsMin?: number } | null
export type View = 'all' | 'farm' | 'hotel'

/** `view` / `onViewChange` let the page control the tab (Gallery's "Property Type" search field); without them the tabs manage themselves */
export default function SplitGallery({ stay, view: viewProp, onViewChange }: { stay?: Stay; view?: View; onViewChange?: (v: View) => void }) {
  const content = useContent()
  const [ownView, setOwnView] = useState<View>('all')
  const view = viewProp ?? ownView
  const setView = (v: View) => { setOwnView(v); onViewChange?.(v) }
  // /Gallery?type=hotel (nav "Airbnb" button) or ?type=farm opens that section directly
  useEffect(() => {
    if (viewProp !== undefined) return // the page reads the link itself
    const t = new URLSearchParams(window.location.search).get('type')
    if (t === 'hotel' || t === 'farm') setOwnView(t)
  }, [viewProp])
  const props = content?.properties ?? []
  const KINDS = stayTypesOf(content?.stayTypes)
  const isHotel = (p: any) => stayKind(p) === 'hotel'
  // guest-count filter: only properties that can take the searched group size are counted and listed
  const fits = (p: any) => { const cap = capacityOf(p.guests); return !stay?.guestsMin || cap === null || stay.guestsMin <= cap }
  const groups = {
    farm: props.filter(p => !isHotel(p) && fits(p)).map(p => p.id),
    hotel: props.filter(p => isHotel(p) && fits(p)).map(p => p.id),
  }

  // Only one kind on the site → plain listing, exactly like before
  if (!KINDS.splitSections || !props.some(p => !isHotel(p)) || !props.some(isHotel)) return <PropertyGallery stay={stay} />

  return (
    <div>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="sg-tabs-wrap">
        <div className="sg-tabs" role="tablist">
          {([['all', '', 'All', ' stays', groups.farm.length + groups.hotel.length], ['farm', KINDS.farm.icon, KINDS.farm.label, '', groups.farm.length], ['hotel', KINDS.hotel.icon, KINDS.hotel.label, '', groups.hotel.length]] as const).map(([k, icon, l, extra, n]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>
              {icon && <span className="sg-ti" aria-hidden="true">{icon}</span>}
              <span className="sg-tl">{l}{extra && <span className="sg-tx">{extra}</span>}</span> <b>{n}</b>
            </button>
          ))}
        </div>
      </div>
      {(['farm', 'hotel'] as const).filter(k => view === 'all' || view === k).map(k => {
        const K = KINDS[k]
        return (
          <section key={k} className="sg-sec" style={{ ['--ac' as any]: K.color, ['--soft' as any]: K.soft }}>
            <div className="sg-head">
              <span className="sg-icon">{K.icon}</span>
              <div>
                <h2>{K.label} <small>{groups[k].length} properties</small></h2>
                <p>{K.points}</p>
              </div>
            </div>
            {groups[k].length
              ? <PropertyGallery stay={stay} ids={groups[k]} />
              : <p style={{ textAlign: 'center', color: '#6b5e4b', padding: '24px 16px', margin: 0 }}>No {K.label} property takes {stay?.guestsMin} or more guests. Please contact us for bigger groups.</p>}
          </section>
        )
      })}
    </div>
  )
}

const CSS = `
.sg-tabs-wrap{position:sticky;top:0;z-index:40;background:rgba(246,242,236,.92);backdrop-filter:blur(8px);padding:14px 16px}
.sg-tabs{max-width:520px;margin:0 auto;display:flex;background:#fff;border:1px solid #e7e0d6;border-radius:999px;padding:4px;gap:4px}
.sg-tabs button{flex:1;border:0;background:transparent;border-radius:999px;padding:10px 8px;min-height:42px;font:600 14px sans-serif;color:#374151;cursor:pointer;white-space:nowrap}
.sg-tabs button b{display:inline-block;margin-left:4px;background:#f3f4f6;border-radius:999px;padding:1px 8px;font-size:12px}
.sg-tabs button.on{background:#1f3d2b;color:#fff}
.sg-tabs button.on b{background:rgba(255,255,255,.2)}
.sg-sec{max-width:1400px;margin:8px auto 0}
.sg-head{display:flex;gap:14px;align-items:center;margin:0 clamp(1rem,4vw,2rem);padding:18px 20px;background:var(--soft);border-left:5px solid var(--ac);border-radius:14px}
.sg-icon{font-size:30px}
.sg-head h2{margin:0;font:700 1.6rem 'Playfair Display',serif;color:#111}
.sg-head h2 small{font:600 13px sans-serif;color:var(--ac);margin-left:8px}
.sg-head p{margin:4px 0 0;color:#4b5563;font-size:14px}
@media (max-width:640px){
  .sg-tabs-wrap{padding:10px 12px}
  .sg-tabs{max-width:none;padding:3px;gap:2px}
  .sg-tabs button{flex:1 1 auto;min-width:0;font-size:13px;padding:8px 6px;min-height:40px;display:flex;align-items:center;justify-content:center;gap:4px}
  .sg-tabs button:first-child{flex:0 0 auto;padding:8px 12px}
  .sg-tx{display:none}
  .sg-tl{min-width:0;overflow:hidden;text-overflow:ellipsis}
  .sg-tabs button b{margin-left:2px;padding:0 6px;font-size:11px;flex-shrink:0}
  .sg-head{margin:0 12px;padding:12px 14px;gap:10px;align-items:flex-start;border-left-width:4px;border-radius:12px}
  .sg-icon{font-size:22px;line-height:1.2}
  .sg-head h2{font-size:1.2rem;display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px}
  .sg-head h2 small{margin-left:0;font-size:12px}
  .sg-head p{font-size:12.5px;line-height:1.45;margin-top:3px}
}
@media (max-width:380px){
  .sg-tabs-wrap{padding:10px 8px}
  .sg-tabs button{font-size:12px;padding:8px 3px;gap:3px}
  .sg-tabs button:first-child{padding:8px 9px}
  .sg-tabs button b{padding:0 5px;font-size:10.5px}
}
`
