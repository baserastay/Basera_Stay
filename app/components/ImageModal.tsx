'use client'
import { img, imgSet } from '@/lib/img'
import { useT } from '@/lib/texts'

import { useEffect, useRef, useState } from 'react'
import { useDialog } from '@/app/components/useDialog'

interface ImageModalProps {
  imageSrc: string
  onClose: () => void
  onNext?: () => void
  onPrev?: () => void
  currentIndex?: number
  totalImages?: number
  alt?: string // what the photo shows (falls back to the generic viewer text)
}

const ImageModal = ({ imageSrc, onClose, onNext, onPrev, currentIndex, totalImages, alt }: ImageModalProps) => {
  const [imageLoaded, setImageLoaded] = useState(false)
  const t = useT()

  const boxRef = useRef<HTMLDivElement>(null)
  // scroll lock (html + body), focus in/out, Tab trap and Escape
  useDialog(true, onClose, boxRef)

  // Arrow keys move between photos (refs so the listener always calls the latest handlers)
  const nav = useRef({ onNext, onPrev })
  nav.current = { onNext, onPrev }
  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') nav.current.onNext?.()
      else if (event.key === 'ArrowLeft') nav.current.onPrev?.()
    }
    document.addEventListener('keydown', handleKeyPress)
    return () => document.removeEventListener('keydown', handleKeyPress)
  }, [])

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-modal="true"
      aria-label={totalImages && currentIndex !== undefined ? t('gallery.viewerPhotoOf', { n: currentIndex + 1, total: totalImages }) : t('gallery.viewerAria')}
      tabIndex={-1}
      style={{
        outline: 'none',
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.95)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer'
      }}
      onClick={onClose}
    >
      {/* Close Button */}
      <button
        type="button"
        aria-label={t('gallery.viewerClose')}
        onClick={(e) => { e.stopPropagation(); onClose() }}
        className="image-modal-close-btn"
        style={{
          position: 'absolute',
          top: '15px',
          right: '15px',
          background: 'rgba(255, 255, 255, 0.15)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          color: 'white',
          fontSize: '20px',
          width: '45px',
          height: '45px',
          borderRadius: '50%',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.3s ease',
          zIndex: 10001,
          fontWeight: 'bold'
        }}
        onMouseOver={(e) => {
          const target = e.target as HTMLButtonElement
          target.style.backgroundColor = 'rgba(255, 255, 255, 0.25)'
          target.style.transform = 'scale(1.05)'
        }}
        onMouseOut={(e) => {
          const target = e.target as HTMLButtonElement
          target.style.backgroundColor = 'rgba(255, 255, 255, 0.15)'
          target.style.transform = 'scale(1)'
        }}
      >
        ×
      </button>

      {/* Navigation Buttons */}
      {onPrev && onNext && totalImages && totalImages > 1 && (
        <>
          {/* Previous Button */}
          <button
            type="button"
            aria-label={t('gallery.viewerPrev')}
            onClick={(e) => {
              e.stopPropagation()
              onPrev()
            }}
            style={{
              position: 'absolute',
              left: '20px',
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'rgba(255, 255, 255, 0.15)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: 'white',
              fontSize: '24px',
              width: '50px',
              height: '50px',
              borderRadius: '50%',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.3s ease',
              zIndex: 10001
            }}
            onMouseOver={(e) => {
              const target = e.target as HTMLButtonElement
              target.style.backgroundColor = 'rgba(255, 255, 255, 0.25)'
              target.style.transform = 'translateY(-50%) scale(1.1)'
            }}
            onMouseOut={(e) => {
              const target = e.target as HTMLButtonElement
              target.style.backgroundColor = 'rgba(255, 255, 255, 0.15)'
              target.style.transform = 'translateY(-50%) scale(1)'
            }}
          >
            ‹
          </button>

          {/* Next Button */}
          <button
            type="button"
            aria-label={t('gallery.viewerNext')}
            onClick={(e) => {
              e.stopPropagation()
              onNext()
            }}
            style={{
              position: 'absolute',
              right: '20px',
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'rgba(255, 255, 255, 0.15)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: 'white',
              fontSize: '24px',
              width: '50px',
              height: '50px',
              borderRadius: '50%',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.3s ease',
              zIndex: 10001
            }}
            onMouseOver={(e) => {
              const target = e.target as HTMLButtonElement
              target.style.backgroundColor = 'rgba(255, 255, 255, 0.25)'
              target.style.transform = 'translateY(-50%) scale(1.1)'
            }}
            onMouseOut={(e) => {
              const target = e.target as HTMLButtonElement
              target.style.backgroundColor = 'rgba(255, 255, 255, 0.15)'
              target.style.transform = 'translateY(-50%) scale(1)'
            }}
          >
            ›
          </button>
        </>
      )}

      {/* Main Image Container */}
      <div
        className="image-modal-main-container"
        style={{
          position: 'fixed',
          top: '80px',
          left: '40px',
          right: '40px',
          bottom: '120px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={img(imageSrc, 1920)} srcSet={imgSet(imageSrc, 2048)} sizes="100vw"
          alt={alt || t('gallery.viewerAlt')}
          onLoad={() => setImageLoaded(true)}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            width: 'auto',
            height: 'auto',
            objectFit: 'contain',
            objectPosition: 'center',
            borderRadius: '8px',
            boxShadow: '0 4px 30px rgba(0, 0, 0, 0.7)',
            transition: 'opacity 0.3s ease',
            opacity: imageLoaded ? 1 : 0,
            display: 'block'
          }}
        />
        
        {/* Loading Spinner */}
        {!imageLoaded && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              color: 'white',
              fontSize: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px'
            }}
          >
            <div
              style={{
                width: '20px',
                height: '20px',
                border: '2px solid rgba(255, 255, 255, 0.3)',
                borderTop: '2px solid white',
                borderRadius: '50%',
                animation: 'spin 1s linear infinite'
              }}
            ></div>
            {t('gallery.viewerLoading')}
          </div>
        )}
      </div>

      {/* Image Counter */}
      {totalImages && totalImages > 1 && currentIndex !== undefined && (
        <div
          style={{
            position: 'absolute',
            top: '25px',
            left: '50%',
            transform: 'translateX(-50%)',
            color: 'rgba(255, 255, 255, 0.9)',
            fontSize: '14px',
            textAlign: 'center',
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            backdropFilter: 'blur(10px)',
            padding: '6px 12px',
            borderRadius: '15px',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            fontWeight: '500'
          }}
        >
          {currentIndex + 1} / {totalImages}
        </div>
      )}

      {/* Instructions */}
      <div
        className="image-modal-instructions"
        style={{
          position: 'absolute',
          bottom: '25px',
          left: '50%',
          transform: 'translateX(-50%)',
          color: 'rgba(151, 148, 148, 0.8)',
          fontSize: '7px',
          textAlign: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(10px)',
          padding: '8px 16px',
          borderRadius: '25px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          fontFamily: 'Arial, sans-serif'
        }}
      >
  {t('gallery.viewerHint')}
      </div>
      
      {/* CSS for loading spinner animation */}
      <style jsx>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}

export default ImageModal
