 'use client'
 
 import { useEffect, useRef, useState } from 'react'
 import { useNear, useSwipe } from './useCarousel'
 
 type Reel = {
   id: number
   title: string
   subtitle: string
   videoUrl: string
   badge?: string
   image?: string // set = a photo instead of a video
 }
 
import { useContent } from '@/lib/useContent'
import { useT } from '@/lib/texts'
import { img, imgSet } from '@/lib/img'
import { photoAlt } from '@/lib/altText'

export default function TrustedBySection() {
  const content = useContent()
  const t = useT()
  const allReels: Reel[] = content?.trustedBy?.reels ?? []
  // a video or photo that cannot be loaded is hidden; with nothing left the cover photos of the properties are shown
  const [failed, setFailed] = useState<string[]>([])
  const added = allReels.filter(r => { const src = r?.image || r?.videoUrl; return src && !failed.includes(src) })
  const photos: Reel[] = (content?.properties ?? []).filter(p => !p.hidden && (p.coverImage || p.images?.[0])).slice(0, 8).map((p, i) => {
    const image = p.coverImage || p.images[0]
    return { id: i, title: photoAlt(p, image, 1), subtitle: '', videoUrl: '', image }
  }).filter(r => !failed.includes(r.image))
  const reels = added.length ? added : photos
  const markFailed = (url: string) => setFailed(f => (f.includes(url) ? f : [...f, url]))
  const [index, setCurrentIndex] = useState(0)
  const reelsCount = Math.max(reels.length, 1)
  const currentIndex = index % reelsCount
  // nothing plays, changes or downloads while the visitor is somewhere else on the page (mobile data)
  const rootRef = useRef<HTMLElement>(null)
  const near = useNear(rootRef)
  // phones show only the centre reel, so the two side videos are only created on wider screens
  // (decided after mount: three videos must not download and autoplay at once on a phone)
  const [showSides, setShowSides] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 769px)')
    const sync = () => setShowSides(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])
 
   useEffect(() => {
     if (reelsCount < 2 || !near) return
     const interval = setInterval(() => {
       setCurrentIndex(prev => (prev + 1) % reelsCount)
     }, 7000)
 
     return () => clearInterval(interval)
   }, [reelsCount, near])
 
   const goTo = (index: number) => {
     const safeIndex = (index + reelsCount) % reelsCount
     setCurrentIndex(safeIndex)
   }
 
   const next = () => goTo(currentIndex + 1)
   const prev = () => goTo(currentIndex - 1)
   const swipe = useSwipe(next, prev)
 
   if (!reels.length || content?.trustedBy?.hidden) return null

   return (
     <section
       ref={rootRef}
       id="trusted-by"
       aria-label={t('reviews.reelsSectionLabel')}
       style={{
        padding: '4.5rem 0 3rem',
        background: 'transparent',
        position: 'relative',
         overflow: 'hidden'
       }}
     >
       <div
         style={{
           maxWidth: '1180px',
           margin: '0 auto',
           padding: '0 1.5rem',
           position: 'relative',
           zIndex: 1
         }}
       >
         {/* Header */}
         <header
           className="trusted-header"
           style={{
             textAlign: 'center',
             marginBottom: '2.5rem'
           }}
         >
           <h2
             className="trusted-title"
             style={{
               fontSize: 'clamp(2.1rem, 4vw, 3rem)',
               fontWeight: 700,
               marginBottom: 0,
               color: '#111827',
               letterSpacing: '0.02em',
               fontFamily: '"SF Pro Display", "system-ui", -apple-system, BlinkMacSystemFont'
             }}
           >
             {content?.trustedBy?.title ?? ''}
           </h2>
         </header>
 
         {/* Carousel */}
         <div
           className="trusted-carousel-wrapper"
           {...swipe}
           style={{
             position: 'relative',
             padding: '0 1.5rem'
           }}
         >
           {/* Reels row */}
           <div
             className="trusted-carousel-inner"
             style={{
               display: 'flex',
               justifyContent: 'center',
               alignItems: 'center',
               gap: '1.75rem',
               maxWidth: '1040px',
               margin: '0 auto'
             }}
           >
             {[-1, 0, 1].map(offset => {
               const reelIndex =
                 (currentIndex + offset + reelsCount) % reelsCount
               const reel = reels[reelIndex]
               const isCenter = offset === 0

               return (
                 <article
                   key={`${reel.id}-${offset}`}
                   className={isCenter ? 'trusted-card-center' : 'trusted-card'}
                   style={{
                     flex: isCenter ? '0 0 320px' : '0 0 260px',
                     minWidth: isCenter ? 320 : 260,
                     opacity: isCenter ? 1 : 0.6,
                     transform: isCenter ? 'translateY(0) scale(1)' : 'translateY(12px) scale(0.92)',
                     transition:
                       'transform 0.45s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.45s ease',
                     cursor: isCenter ? 'default' : 'pointer'
                   }}
                   onClick={() => !isCenter && goTo(reelIndex)}
                 >
                   <div
                     style={{
                       position: 'relative',
                       width: '100%',
                       minHeight: '240px',
                       overflow: 'hidden',
                       backgroundColor: '#0a0a0a',
                       borderRadius: '20px'
                     }}
                   >
                     <div
                       style={{
                         width: '100%',
                         paddingTop: '140%',
                         position: 'relative'
                       }}
                     >
                       {(isCenter || showSides) && reel.image && (
                         <img src={img(reel.image, 640)} srcSet={imgSet(reel.image, 828)} sizes="320px" alt={reel.title || t('reviews.reelLabel', { number: reelIndex + 1 })} loading="lazy" decoding="async"
                           onError={() => markFailed(reel.image!)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                       )}
                       {near && (isCenter || showSides) && !reel.image && (
                       <video
                         src={reel.videoUrl}
                         muted
                         loop
                         playsInline
                         autoPlay
                         preload="auto"
                         onError={() => markFailed(reel.videoUrl)}
                         // also catches a video that already failed before the page became interactive
                         ref={(el) => { if (el?.error) markFailed(reel.videoUrl) }}
                         aria-label={reel.title || t('reviews.reelLabel', { number: reelIndex + 1 })}
                         style={{
                           position: 'absolute',
                           inset: 0,
                           width: '100%',
                           height: '100%',
                           objectFit: 'cover'
                         }}
                       />
                       )}
                     </div>
                   </div>
                 </article>
               )
             })}
           </div>
 
           {/* Dots + arrows */}
           <nav
             aria-label={t('reviews.reelPagination')}
             style={{
               display: 'flex',
               justifyContent: 'center',
               alignItems: 'center',
               gap: '1rem',
               marginTop: '2.5rem'
             }}
           >
             <button
               type="button"
               onClick={prev}
               aria-label={t('reviews.prevReel')}
               style={{
                 width: '38px',
                 height: '38px',
                 borderRadius: '999px',
                 border: '1px solid #e5e7eb',
                 backgroundColor: '#ffffff',
                 display: 'flex',
                 alignItems: 'center',
                 justifyContent: 'center',
                 cursor: 'pointer',
                 boxShadow: '0 10px 20px rgba(15,23,42,0.08)',
                 color: '#111827',
                 fontSize: '1.1rem'
               }}
             >
               ‹
             </button>

             <div
               style={{
                 display: 'flex',
                 alignItems: 'center',
                 justifyContent: 'center',
                 gap: '0.45rem',
                 padding: '0.55rem 1.2rem',
                 borderRadius: '999px',
                 backgroundColor: '#ffffff',
                 boxShadow: '0 12px 30px rgba(15,23,42,0.08)',
                 border: '1px solid #e5e7eb'
               }}
             >
               {reels.map((reel, index) => {
                 const isActive = index === currentIndex
                 return (
                   <button
                     key={reel.id}
                     type="button"
                     onClick={() => goTo(index)}
                     aria-label={t('reviews.goToReel', { number: index + 1, total: reelsCount })}
                     aria-current={isActive ? 'true' : 'false'}
                     style={{
                       width: isActive ? '16px' : '8px',
                       height: '8px',
                       borderRadius: '999px',
                       border: 'none',
                       backgroundColor: isActive ? '#111827' : '#d1d5db',
                       cursor: 'pointer',
                       transition: 'all 0.2s ease'
                     }}
                   />
                 )
               })}
             </div>

             <button
               type="button"
               onClick={next}
               aria-label={t('reviews.nextReel')}
               style={{
                 width: '38px',
                 height: '38px',
                 borderRadius: '999px',
                 border: '1px solid #e5e7eb',
                 backgroundColor: '#ffffff',
                 display: 'flex',
                 alignItems: 'center',
                 justifyContent: 'center',
                 cursor: 'pointer',
                 boxShadow: '0 10px 20px rgba(15,23,42,0.08)',
                 color: '#111827',
                 fontSize: '1.1rem'
               }}
             >
               ›
             </button>
           </nav>
         </div>
       </div>
 
       {/* Responsive styles */}
       <style jsx>{`
         @media (max-width: 768px) {
           #trusted-by {
             padding: 3rem 0 2.5rem !important;
           }
           .trusted-header {
             margin-bottom: 2rem !important;
           }
           .trusted-title {
             font-size: clamp(1.8rem, 5vw, 2.3rem) !important;
           }
           .trusted-carousel-inner {
             gap: 1rem !important;
           }
           .trusted-card {
             display: none !important;
           }
           .trusted-card-center {
             flex: 0 1 300px !important;
             min-width: 0 !important;
           }
           .trusted-carousel-wrapper {
             padding: 0 0.5rem !important;
           }
         }

         @media (max-width: 480px) {
           #trusted-by {
             padding: 2.5rem 0 2rem !important;
           }
           .trusted-card-center {
             flex: 0 1 300px !important;
           }
         }
       `}</style>
     </section>
   )
 }
 
