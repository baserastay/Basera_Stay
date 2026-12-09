// Background for the page heroes.
//   forest   → Gallery page (deep forest-green gradient)
//   twilight → Contact page (indigo → violet → pink)
const SHADES = {
  forest: `radial-gradient(ellipse at 20% 0%, rgba(232,199,122,.22), transparent 55%),
           radial-gradient(ellipse at 90% 100%, rgba(46,133,64,.35), transparent 60%),
           linear-gradient(135deg, #14281c 0%, #1f3d2b 50%, #2a5139 100%)`,
  twilight: `radial-gradient(ellipse at 80% 0%, rgba(255,140,200,.45), transparent 55%),
             radial-gradient(ellipse at 0% 100%, rgba(15,15,60,.9), transparent 60%),
             linear-gradient(120deg, #141a4a 0%, #3a2a7a 45%, #7a3aa0 75%, #c75aa8 100%)`,
} as const

export default function HeroBackdrop({ shade = 'forest' }: { shade?: keyof typeof SHADES }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: 0, overflow: 'hidden', pointerEvents: 'none', background: SHADES[shade] }}>
      <div style={{ position: 'absolute', inset: 0, opacity: .07, backgroundImage: 'radial-gradient(#fff 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
    </div>
  )
}
