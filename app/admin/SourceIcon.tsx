import { sourceLogo } from '@/lib/platforms'

/** Icon of where a booking came from: the site's logo, or our own icon for every offline (direct) booking. '' = a site without a logo */
export const bookingLogo = (b: { kind: string; source: string }) => (b.kind === 'direct' ? '/Images/platforms/direct.svg' : sourceLogo(b.source))

/** The small icon in front of a name. The name of the site is written beside it, or given as title */
export default function SourceIcon({ kind, source, size = 18, title }: { kind: string; source: string; size?: number; title?: string }) {
  const src = bookingLogo({ kind, source })
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={title ?? ''} title={title} width={size} height={size} style={{ display: 'inline-block', flex: 'none', width: size, height: size, objectFit: 'contain', borderRadius: 4, background: '#fff', verticalAlign: 'middle', marginRight: 6 }} /> : null
}
