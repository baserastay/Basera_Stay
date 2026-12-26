// Sends our own photos through Next.js' image optimizer: resized to the width shown and served as WebP,
// instead of the multi-MB originals. External links, SVGs and GIFs are left as they are.
const WIDTHS = [640, 750, 828, 1080, 1200, 1920, 2048, 3840] // must match next.config images.deviceSizes (defaults)
const optimizable = (src: string | undefined | null): src is string => !!src && src.startsWith('/') && !src.startsWith('//') && !src.startsWith('/_next/') && !/\.(svg|gif)(\?|$)/i.test(src)

export function img(src: string | undefined | null, width = 1080): string {
  if (!src || !src.startsWith('/') || src.startsWith('//') || src.startsWith('/_next/') || /\.(svg|gif)(\?|$)/i.test(src)) return src ?? ''
  const w = width <= 256 ? 256 : WIDTHS.find(x => x >= width) ?? 3840 // 256: from Next's imageSizes, for blurred copies
  return `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`
}

/**
 * srcSet for an <img>: the browser picks the smallest copy that is sharp on that screen (a phone gets ~640–828 px,
 * not the 1920 px desktop copy). Use together with `sizes` = how wide the image is shown.
 */
export function imgSet(src: string | undefined | null, max = 1920): string | undefined {
  if (!optimizable(src)) return undefined
  return WIDTHS.filter(w => w <= max).map(w => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75 ${w}w`).join(', ')
}
