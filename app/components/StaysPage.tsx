'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import type { View } from '@/app/components/SplitGallery'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import Navigationforgallery from '@/app/components/Navigationforgallery'
import { useToday } from '@/lib/useToday'
import { addDays, outdated, stayProblems } from '@/lib/stayDates'
import { latestDate } from '@/lib/saveEnquiry'
import { stayNights, capacityOf, closedNights } from '@/app/components/PropertyGallery'
import SplitGallery from '@/app/components/SplitGallery'
import { useContent } from '@/lib/useContent'
import HeroBackdrop from '@/app/components/HeroBackdrop'
import { useGuestText } from '@/lib/guestText'
import Footer from '@/app/components/Footer'
import { useSiteText } from '@/lib/contactInfo'
import ScrollToTopButton from '@/app/components/ScrollToTopButton'
import { useT } from '@/lib/texts'
import BannerTagline from '@/app/components/BannerTagline'

// Reads ?type= from the address, now and each time it changes. No ?type = all stays.
function TypeFromUrl({ onType, fallback }: { onType: (type: string) => void; fallback: string }) {
  const type = useSearchParams().get('type') || fallback
  useEffect(() => { onType(type) }, [type, onType])
  return null
}

type StaysPageProps = {
  /** section shown when the address has no ?type= ('all', 'farm', 'hotel' = Airbnb, 'tag:hotel' = Hotel) */
  defaultType?: string
  /** replaces the admin's banner title (the page's H1) */
  h1?: string
  /** server-rendered block under the listing (intro text + FAQs for search / answer engines) */
  below?: React.ReactNode
}

export default function StaysPage({ defaultType = 'all', h1, below }: StaysPageProps) {
  const [checkInDate, setCheckInDate] = useState('')
  const [checkOutDate, setCheckOutDate] = useState('')
  const [numberOfGuests, setNumberOfGuests] = useState('')
  // Property Type filter (All / Farmhouse / Airbnb) — the same choice as the tabs above the listing
  const [stayType, setStayType] = useState<View>(defaultType as View)
  // /Gallery?type=farm or ?type=hotel (header "Farmhouse" / "Airbnb" buttons) preselects it
  // (<TypeFromUrl> below; it also follows the menu / footer links while this page is already open)

  const [stay, setStay] = useState<{ checkIn: string; checkOut: string; guestsMin?: number; guests?: string } | null>(null)

  const [error, setError] = useState('')
  const t = useT()
  const G = useGuestText()
  const content = useContent()
  const text = useSiteText() // small texts: editable in Admin → Hero / Slideshow
  const today = useToday(), latest = addDays(today, 730) || undefined

  const scrollToResults = () => setTimeout(() => document.getElementById('search-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    runSearch(true)
  }

  // A search is showing and the visitor edits a field: update the results live, so the
  // "Not available" badges / counts never describe the old dates or group size.
  // Half-filled edits (e.g. check-out just cleared) quietly hide the results instead of erroring.
  const searched = useRef(false)
  useEffect(() => {
    if (searched.current) runSearch(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkInDate, checkOutDate, numberOfGuests])

  function runSearch(explicit: boolean) {
    const fail = (msg: string) => { setStay(null); if (explicit) setError(msg) }
    setStay(null) // never show stale results next to an error
    const guestsMin = Number(numberOfGuests.match(/\d+/)?.[0]) || undefined
    const guests = numberOfGuests || undefined
    if (explicit) searched.current = true
    // only the group size chosen: show which properties fit, without a date check
    if (!checkInDate && !checkOutDate && guestsMin) {
      setError('')
      setStay({ checkIn: '', checkOut: '', guestsMin, guests })
      if (explicit) scrollToResults()
      return
    }
    // only the property type chosen: the listing is already filtered, just take the visitor there
    if (!checkInDate && !checkOutDate && stayType !== 'all') {
      setError('')
      if (explicit) scrollToResults()
      return
    }
    if (!checkInDate && !checkOutDate) return fail(t('gallery.errNothingChosen'))
    const bad = stayProblems(checkInDate, checkOutDate, { from: today, to: latestDate(), nights: 60 })[0]
    if (bad) return fail(t('gallery.' + { missing: bad.field === 'checkIn' ? 'errNoCheckIn' : 'errNoCheckOut', invalid: 'errInvalidDates', past: 'errPastCheckIn', far: 'errTooFarAhead', same: 'errSameDay', order: 'errCheckOutOrder', long: 'errTooLong' }[bad.code]))
    setError('')
    setStay({ checkIn: checkInDate, checkOut: checkOutDate, guestsMin, guests })
    if (explicit) scrollToResults()
  }

  // Summary for the search result banner
  const nights = stay ? stayNights(stay.checkIn, stay.checkOut) : []
  const all = (content?.properties ?? []).filter(p => stayType === 'all' || stayKind(p, content?.stayTypes ?? null) === stayType)
  const KINDS = stayTypesOf(content?.stayTypes)
  const kindWord = stayType === 'all' ? t('gallery.wordProperties') : KINDS.get(stayType).label.toLowerCase()
  const kindOne = stayType === 'all' ? t('gallery.wordProperty') : kindWord
  const fits = (p: { guests?: string }) => { const cap = capacityOf(p.guests); return !stay?.guestsMin || cap === null || stay.guestsMin <= cap }
  const availableCount = all.filter(p => fits(p) && !closedNights(p, nights, stay?.guestsMin).length).length
  const fmt = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <div style={{ 
      minHeight: '100vh', 
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      backgroundColor: '#f5f1eb'
    }}>
      <Suspense fallback={null}><TypeFromUrl onType={setStayType} fallback={defaultType} /></Suspense>
      {/* Hero Section with Dark Blue Background */}
      <div className="hero-section" style={{
        position: 'relative',
        minHeight: '42vh',
        width: '100%',
        overflow: 'visible',
        backgroundColor: '#1f3d2b'
      }}>
        <HeroBackdrop />
        {/* Navigation - positioned absolutely on top */}
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 50
        }}>
          <Navigationforgallery />
        </div>

        {/* Hero Content - centered */}
        <div className="hero-content" style={{
          position: 'relative',
          paddingTop: '140px',
          paddingBottom: '100px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10,
          paddingLeft: '1rem',
          paddingRight: '1rem'
        }}>
          <div style={{
            textAlign: 'center',
            color: 'white',
            marginBottom: '1rem'
          }}>

                       {/* <h1 style={{
              fontSize: 'clamp(2.75rem, 7vw, 4.5rem)',
              fontWeight: '200',
              color: 'white',
              margin: '0 0 0.5rem 0',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
              lineHeight: '1.1',
              letterSpacing: '0.04em',
              textShadow: '0 4px 20px rgba(0, 0, 0, 0.2)'
            }}>
            </h1> */}

            <h1 style={{
              fontSize: 'clamp(2rem, 5vw, 3.25rem)',
              fontWeight: '700',
              marginBottom: '0.5rem',
              color: '#ffffff'
            }}>
              {h1 || text.galleryTitle}
              {t('gallery.h1Sub').trim() && <BannerTagline text={t('gallery.h1Sub')} />}
            </h1>
            <p className="hero-bhk-subtitle" style={{
              fontSize: 'clamp(1rem, 2vw, 1.25rem)',
              color: '#ffffff',
              fontWeight: '200',
              fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
              letterSpacing: '0.02em'
            }}>
              {text.tagline}
              {text.taglineNote && <><br />( {text.taglineNote} )</>}
            </p>
          </div>

          {/* Search Form - positioned at bottom overlapping */}
          <div className="search-form-container">
            <form onSubmit={handleSubmit} className="search-form" noValidate>
              {/* Check-in Date */}
              <div className="form-field">
                <label className="form-label" htmlFor="gallery-check-in">
                  {t('gallery.checkInLabel')} <span className="required" aria-hidden="true">*</span>
                </label>
                <div className="input-wrapper">
                  <input
                    id="gallery-check-in"
                    type="date"
                    value={checkInDate}
                    min={today || undefined}
                    max={latest}
                    onChange={(e) => { const gone = outdated(e.target.value, checkOutDate); setCheckInDate(e.target.value); if (gone) setCheckOutDate(''); setError(gone ? t('gallery.errCheckOutOrder') : '') }}
                    required
                    className="form-input date-input"
                  />
                  <span className="input-icon" aria-hidden="true">📅</span>
                </div>
              </div>

              {/* Check-out Date */}
              <div className="form-field">
                <label className="form-label" htmlFor="gallery-check-out">
                  {t('gallery.checkOutLabel')} <span className="required" aria-hidden="true">*</span>
                </label>
                <div className="input-wrapper">
                  <input
                    id="gallery-check-out"
                    type="date"
                    value={checkOutDate}
                    min={addDays(checkInDate, 1) || addDays(today, 1) || undefined}
                    max={latest}
                    onChange={(e) => { setCheckOutDate(e.target.value); setError('') }}
                    required
                    className="form-input date-input"
                    placeholder={t('gallery.datePlaceholder')}
                  />
                  <span className="input-icon" aria-hidden="true">📅</span>
                </div>
              </div>

              {/* Number of Guests */}
              <div className="form-field">
                <label className="form-label" htmlFor="gallery-guests">
                  {t('gallery.guestsLabel')}
                </label>
                <div className="input-wrapper">
                  <select
                    id="gallery-guests"
                    value={numberOfGuests}
                    onChange={(e) => { setNumberOfGuests(e.target.value); setError('') }}
                    className="form-input form-select"
                  >
                    <option value="">{t('gallery.guestsPlaceholder')}</option>
                    {G.options.map(g => <option key={g} value={g}>{G.label(g)}</option>)}
                  </select>
                  <span className="input-icon chevron" aria-hidden="true">▼</span>
                </div>
              </div>

              {/* Property Type */}
              <div className="form-field">
                <label className="form-label" htmlFor="gallery-type">
                  {t('gallery.typeLabel')}
                </label>
                <div className="input-wrapper">
                  <select
                    id="gallery-type"
                    value={stayType}
                    onChange={(e) => { setStayType(e.target.value as View); setError('') }}
                    className="form-input form-select"
                  >
                    <option value="all">{t('gallery.typeAll')}</option>
                    {KINDS.list.filter(k => (content?.properties ?? []).some(p => stayKind(p, content?.stayTypes ?? null) === k.key) || k.key === stayType).map(k => (
                      <option key={k.key} value={k.key}>{k.icon} {k.one}</option>
                    ))}
                  </select>
                  <span className="input-icon chevron" aria-hidden="true">▼</span>
                </div>
              </div>

              {/* Search Button */}
              <button
                type="submit"
                className="search-button"
              >
                {t('gallery.searchButton')}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Main Content - warm cream to match footer */}
      <main className="main-content" style={{ background: '#f5f1eb', paddingTop: '52px' }}>
        {/* Other Farm Section */}
        <section style={{
          padding: '2rem 1.5rem',
          background: '#f5f1eb',
          position: 'relative',
          zIndex: 10
        }}>
          <div id="search-results" style={{ scrollMarginTop: 90 }} />
          {error && (
            <div role="alert" style={{ maxWidth: 1400, margin: '0 auto 1rem', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '12px 16px', borderRadius: 12, fontSize: 15 }}>⚠️ {error}</div>
          )}
          {stay && !error && content && (
            <div style={{ maxWidth: 1400, margin: '0 auto 1rem', background: 'white', border: '1px solid #e7dfd2', padding: '14px 18px', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 15 }}>
              {stay.checkIn
                ? <span>📅 <b>{fmt(stay.checkIn)}</b> → <b>{fmt(stay.checkOut)}</b> · {nights.length} {nights.length > 1 ? t('gallery.wordNights') : t('gallery.wordNight')}{stay.guests ? <> · 👥 <b>{G.label(stay.guests)}</b></> : null}</span>
                : <span>👥 <b>{G.label(stay.guests ?? '')}</b></span>}
              <span style={{ color: availableCount ? '#15803d' : '#b91c1c', fontWeight: 600 }}>
                {availableCount
                  ? t(stay.checkIn ? 'gallery.countAvailable' : 'gallery.countFit', { count: availableCount, total: all.length, kind: kindWord }) + (stay.guestsMin ? ' ' + t('gallery.countForGroup', { group: G.label(stay.guests ?? '').toLowerCase() }) : '')
                  : !all.some(fits) ? t('gallery.noneFit', { kind: kindOne, group: G.label(stay.guests ?? '').toLowerCase() })
                  : t(stay.guestsMin ? 'gallery.noneAvailableGroup' : 'gallery.noneAvailable', { kind: kindOne })}
              </span>
              <button type="button" onClick={() => { searched.current = false; setStay(null); setError(''); setCheckInDate(''); setCheckOutDate(''); setNumberOfGuests(''); setStayType(defaultType as View) }} style={{ marginLeft: 'auto', border: '1px solid #d1d5db', background: 'white', borderRadius: 999, padding: '6px 14px', cursor: 'pointer' }}>{t('gallery.clearSearch')}</button>
            </div>
          )}
          <SplitGallery stay={stay} view={stayType} onViewChange={setStayType} />
        </section>
        {below}
        <Footer />
        
        {/* Scroll to Top Button - appears only when footer is visible */}
        <ScrollToTopButton />
      </main>

      {/* Responsive Styles */}
      <style jsx global>{`
        .search-form-container {
          position: absolute;
          bottom: -56px;
          left: 50%;
          transform: translateX(-50%);
          width: 90%;
          max-width: 980px;
          z-index: 20;
          background: white;
          border-radius: 12px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
          padding: 12px 14px;
          margin: 0 auto;
        }

        .search-form {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
          gap: 14px;
          align-items: end;
        }

        .form-field {
          display: flex;
          flex-direction: column;
          width: 100%;
        }

        .form-label {
          font-size: 0.8125rem;
          font-weight: 600;
          color: #333;
          margin-bottom: 6px;
          display: block;
        }

        .required {
          color: #e74c3c;
        }

        .input-wrapper {
          position: relative;
          width: 100%;
        }

        .form-input {
          width: 100%;
          padding: 10px 36px 10px 12px;
          border: 2px solid #FFB700;
          border-radius: 8px;
          font-size: 0.9375rem;
          outline: none;
          transition: all 0.3s;
          font-family: inherit;
          box-sizing: border-box;
          background-color: white;
        }

        .form-input:focus {
          border-color: #FFB700;
          box-shadow: 0 0 0 3px rgba(255, 183, 0, 0.1);
        }

        /* keyboard focus ring (the outline is reset above for mouse use) */
        .form-input:focus-visible {
          outline: 2px solid #1f3d2b;
          outline-offset: 2px;
        }

        .date-input {
          color: #333;
        }

        .date-input::-webkit-calendar-picker-indicator {
          opacity: 0;
          position: absolute;
          right: 0;
          width: 100%;
          height: 100%;
          cursor: pointer;
        }

        .input-icon {
          position: absolute;
          right: 14px;
          top: 50%;
          transform: translateY(-50%);
          pointer-events: none;
          font-size: 1.1rem;
          color: #666;
        }

        .input-icon.chevron {
          font-size: 0.75rem;
          color: #6b7280;
        }

        .form-select {
          background-color: white;
          cursor: pointer;
          appearance: none;
          padding-right: 40px;
        }

        .search-button {
          padding: 10px 24px;
          background-color: #15803d;
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 0.9375rem;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.3s;
          white-space: nowrap;
          height: 44px;
          min-width: 140px;
          padding: 0 32px;
        }

        .search-button:hover {
          background-color: #166534;
        }

        /* Tablet: 2-column form, reduced hero */
        @media (max-width: 900px) {
          .hero-section {
            min-height: 38vh !important;
          }
          .hero-content {
            padding-top: 120px !important;
            padding-bottom: 80px !important;
          }
          .search-form {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
          .search-button {
            grid-column: 1 / -1;
            width: 100%;
          }
        }

        /* Mobile - stacked form, compact hero */
        @media (max-width: 768px) {
          .hero-section {
            min-height: auto !important;
            padding-bottom: 0 !important;
            overflow: visible !important;
            position: relative !important;
          }

          .hero-content {
            padding-top: 100px !important;
            padding-bottom: 0 !important;
            padding-left: 1.25rem !important;
            padding-right: 1.25rem !important;
            min-height: auto !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            justify-content: flex-start !important;
            position: relative !important;
          }

          .hero-content > div:first-child {
            margin-bottom: 0 !important;
            padding-bottom: 24px !important;
            width: 100% !important;
          }

          .hero-content h1 {
            font-size: clamp(1.375rem, 5vw, 1.75rem) !important;
            margin-bottom: 0.25rem !important;
          }

          .hero-content p {
            font-size: clamp(0.875rem, 2.5vw, 1rem) !important;
            margin-bottom: 0 !important;
          }

          .hero-bhk-subtitle {
            font-size: clamp(0.7rem, 2vw, 0.85rem) !important;
          }

          .search-form-container {
            position: relative !important;
            bottom: auto !important;
            left: auto !important;
            transform: none !important;
            width: calc(100% - 32px) !important;
            max-width: 100% !important;
            margin: 20px 16px 24px 16px !important;
            border-radius: 12px !important;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15) !important;
            border: 1px solid rgba(0, 0, 0, 0.08) !important;
            padding: 20px 16px !important;
            padding-bottom: max(20px, env(safe-area-inset-bottom)) !important;
            z-index: 30 !important;
          }

          .search-form {
            display: flex !important;
            flex-direction: column !important;
            gap: 14px !important;
            align-items: stretch !important;
          }

          .form-field {
            width: 100% !important;
          }

          .form-label {
            font-size: 0.8125rem !important;
            font-weight: 600 !important;
            margin-bottom: 6px !important;
            color: #333 !important;
            display: block !important;
          }

          .form-input,
          .form-select {
            width: 100% !important;
            padding: 14px 40px 14px 14px !important;
            font-size: 16px !important;
            box-sizing: border-box !important;
            border: 2px solid #FFB700 !important;
            border-radius: 8px !important;
            min-height: 48px !important;
            background-color: white !important;
            -webkit-appearance: none;
            appearance: none;
          }

          .input-wrapper {
            width: 100% !important;
          }

          .input-icon {
            right: 14px !important;
            font-size: 1.1rem !important;
          }

          .input-icon.chevron {
            font-size: 0.75rem !important;
          }

          .search-button {
            width: 100% !important;
            padding: 16px !important;
            font-size: 1rem !important;
            font-weight: 600 !important;
            margin-top: 2px !important;
            border-radius: 8px !important;
            min-height: 48px !important;
          }

          .main-content {
            padding-top: 0 !important;
          }
        }

        @media (max-width: 480px) {
          .hero-content {
            padding-top: 88px !important;
            padding-bottom: 0 !important;
            padding-left: 1rem !important;
            padding-right: 1rem !important;
          }

          .hero-content > div:first-child {
            padding-bottom: 20px !important;
          }

          .hero-content h1 {
            font-size: clamp(1.25rem, 5vw, 1.5rem) !important;
          }

          .hero-content p {
            font-size: clamp(0.8125rem, 2vw, 0.9375rem) !important;
          }

          .hero-bhk-subtitle {
            font-size: clamp(0.5rem, 1.8vw, 0.7rem) !important;
          }

          .search-form-container {
            width: calc(100% - 24px) !important;
            margin: 16px 12px 20px 12px !important;
            padding: 16px 12px !important;
            padding-bottom: max(16px, env(safe-area-inset-bottom)) !important;
            border-radius: 12px !important;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15) !important;
            border: 1px solid rgba(0, 0, 0, 0.08) !important;
          }

          .search-form {
            gap: 12px !important;
          }

          .form-label {
            font-size: 0.75rem !important;
            margin-bottom: 4px !important;
          }

          .form-input,
          .form-select {
            padding: 12px 36px 12px 12px !important;
            font-size: 16px !important;
            min-height: 44px !important;
          }

          .input-icon {
            right: 12px !important;
            font-size: 1rem !important;
          }

          .search-button {
            padding: 14px !important;
            font-size: 0.9375rem !important;
            min-height: 44px !important;
          }
        }
      `}</style>
    </div>
  )
}
