'use client'
import { img, imgSet } from '@/lib/img'
import { photoAlt } from '@/lib/altText'

import React, { useState, useEffect, useRef } from 'react'
import { Skeleton } from './Placeholder'
import Link from 'next/link'
import ImageModal from '@/app/components/ImageModal'
import AvailabilityCalendar from '@/app/components/AvailabilityCalendar'
import { useContent } from '@/lib/useContent'
import { phoneLinks, usePrimaryContact, useContactPageTexts } from '@/lib/contactInfo'
import { useDialog } from '@/app/components/useDialog'
import { PlatformBadges } from '@/lib/platforms'
import { kindLabel, stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { useToday } from '@/lib/useToday'
import { addDays, outdated, stayProblems } from '@/lib/stayDates'
import { cleanEmail } from '@/lib/email'
import { saveEnquiry, sendEnquiryEmail, validPhone, latestDate } from '@/lib/saveEnquiry'
import { bookedSet, stayNights, NO_PHOTO } from '@/app/components/PropertyGallery'
import { maxGuestsOf } from '@/lib/guestOptions'
import { directionsTo, isMapLink, placeFromMapLink } from '@/lib/mapLink'
import { useGuestText } from '@/lib/guestText'
import { useT } from '@/lib/texts'
import { RateCard, RoomRate, Estimate, HostDeal } from '@/app/components/RateCard'
import { guestChoices } from '@/lib/pricing'
import { parseAmenity } from '@/lib/amenity'

interface PropertyDetailsProps {
  propertyId: string
}

// inline form messages (same look as the contact page's field errors)
const errorText: React.CSSProperties = { color: '#dc2626', fontSize: '0.875rem', marginTop: '0.5rem', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }

interface Property {
  id: string
  title: string
  location: string
  price: string
  bedrooms: number
  bathrooms: number
  beds?: number
  images: string[]
  description: string
  amenities: string[]
  faqs: Array<{
    question: string
    answer: string
  }>
}

// FAQ Item Component
function FAQItem({ question, answer }: { question: string; answer: string }) {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <div style={{
      border: '1px solid #e5e7eb',
      borderRadius: '8px',
      overflow: 'hidden',
      transition: 'all 0.3s ease'
    }}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        style={{
          width: '100%',
          padding: '1rem 1.25rem',
          background: isOpen ? '#f9fafb' : 'white',
          border: 'none',
          textAlign: 'left',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          transition: 'all 0.3s ease',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
        }}
        onMouseOver={(e) => {
          if (!isOpen) {
            e.currentTarget.style.background = '#f9fafb'
          }
        }}
        onMouseOut={(e) => {
          if (!isOpen) {
            e.currentTarget.style.background = 'white'
          }
        }}
      >
        <span style={{
          fontSize: '1rem',
          fontWeight: '600',
          color: '#1f2937',
          flex: 1,
          paddingRight: '1rem'
        }}>
          {question}
        </span>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.3s ease',
            color: '#6b7280',
            flexShrink: 0
          }}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {isOpen && (
        <div style={{
          padding: '1rem 1.25rem',
          background: '#f9fafb',
          borderTop: '1px solid #e5e7eb',
          fontSize: '0.95rem',
          lineHeight: '1.6',
          color: '#4b5563',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
          animation: 'fadeIn 0.3s ease'
        }}>
          {answer}
        </div>
      )}
      <style jsx>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(-10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  )
}

// Success Modal Component
function SuccessModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const contact = useContent()?.contact
  const t = useT()
  // Numbers come from Admin → "Send Us a Message"; rows without a usable number are skipped,
  // and the main number is shown when the list is empty.
  const primary = usePrimaryContact()
  const rows = (contact?.phones ?? []).map(phoneLinks).filter(r => r.display)
  const phoneNumbers = rows.length ? rows : [primary]

  // dialog behaviour: page scroll locked, focus moved in / restored, Tab kept inside, Escape closes
  const cardRef = React.useRef<HTMLDivElement>(null)
  useDialog(isOpen, onClose, cardRef)

  // Auto-close after 10 seconds
  React.useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        onClose()
      }, 10000)
      
      return () => clearTimeout(timer)
    }
  }, [isOpen, onClose])

  // An impatient double-click on "Send" must not land on the backdrop and dismiss this at once
  const openedAt = React.useRef(0)
  React.useEffect(() => { if (isOpen) openedAt.current = Date.now() }, [isOpen])
  const backdropClose = () => { if (Date.now() - openedAt.current > 700) onClose() }

  if (!isOpen) return null

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '1rem'
    }} onClick={backdropClose}>
      <div style={{
        backgroundColor: 'white',
        borderRadius: '16px',
        padding: '1.75rem 1.75rem 1.75rem 1.75rem',
        maxWidth: '500px',
        width: '100%',
        maxHeight: '90vh',
        overflowY: 'auto',
        boxShadow: '0 20px 60px rgba(0, 0, 0, 0.3)',
        animation: 'slideIn 0.3s ease',
        position: 'relative',
        margin: 'auto',
        outline: 'none'
      }} onClick={(e) => e.stopPropagation()} ref={cardRef} role="dialog" aria-modal="true" aria-labelledby="success-modal-title" tabIndex={-1}>
        {/* Close Button Icon - Top Right */}
        <button
          type="button"
          aria-label={t('property.closeAria')}
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'none',
            border: 'none',
            fontSize: '1.5rem',
            cursor: 'pointer',
            width: '32px',
            height: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '50%',
            color: '#6b7280',
            transition: 'all 0.2s ease',
            zIndex: 10
          }}
          onMouseOver={(e) => {
            e.currentTarget.style.backgroundColor = '#f3f4f6'
            e.currentTarget.style.color = '#1f2937'
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = '#6b7280'
          }}
        >
          ✕
        </button>
        {/* Success Icon */}
        <div style={{
          display: 'flex',
          justifyContent: 'center',
          marginBottom: '1rem'
        }}>
          <div style={{
            width: '60px',
            height: '60px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '2rem'
          }}>
            ✓
          </div>
        </div>

        {/* Success Message */}
<h2 id="success-modal-title" style={{
  textAlign: 'center',
  fontSize: '1.5rem',
  fontWeight: 'bold',
  fontFamily: 'Inter, Arial, sans-serif',
  color: '#1a202c',
  marginBottom: '0.25rem'
}}>
  {contact?.successTitle ?? 'Message Sent Successfully!'}
</h2>

<p style={{
  textAlign: 'center',
  color: '#4a5568',
  fontSize: '0.9rem',
  fontWeight: '300', // thin text
  fontFamily: 'Inter, Arial, sans-serif',
  marginBottom: '1.25rem'
}}>
  {contact?.successMessage ?? "Thank you for contacting us! We'll get back to you soon."}
</p>


        {/* Mobile Numbers and WhatsApp Buttons */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          marginBottom: '1rem'
        }}>
          {phoneNumbers.map((phone, index) => (
            <div key={index} style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.75rem',
              background: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #e5e7eb',
              flexWrap: 'wrap',
                fontWeight: '300', // thin text
  fontFamily: 'Inter, Arial, sans-serif',
            }}>
              <div style={{
                width: '35px',
                height: '35px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #25D366 0%, #20BA5A 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1rem',
                flexShrink: 0,
                  fontWeight: '300', // thin text
  fontFamily: 'Inter, Arial, sans-serif',
              }}>
                📱
              </div>
              {/* number keeps the spare width; if the row wraps on a narrow phone the WhatsApp button fills its own line */}
              <div style={{ flex: '999 0 auto' }}>
                <p style={{
                  margin: 0,
                  fontSize: '0.875rem',
                  color: '#374151',
                  fontWeight: '600',
                  whiteSpace: 'nowrap' // a phone number must never break in the middle
                }}>
                  {phone.display}
                </p>
              </div>
              {/* no WhatsApp button without a number (it would open a bare wa.me link) */}
              {phone.whatsapp && <a
                href={phone.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'linear-gradient(135deg, #25D366 0%, #20BA5A 100%)',
                  color: 'white',
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  textDecoration: 'none',
                  fontSize: '0.85rem',
                  fontWeight: '600',
                  transition: 'all 0.3s ease',
                  boxShadow: '0 4px 12px rgba(37, 211, 102, 0.3)',
                  whiteSpace: 'nowrap',
                  flex: '1 0 auto'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 6px 20px rgba(37, 211, 102, 0.4)'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = '0 4px 12px rgba(37, 211, 102, 0.3)'
                }}
              >
                <span aria-hidden="true" style={{ marginRight: '0.4rem', fontSize: '0.95rem' }}>💬</span>
                {t('property.successWhatsapp')}
              </a>}
            </div>
          ))}
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            width: '100%',
            padding: '0.75rem 1.25rem',
            background: 'linear-gradient(135deg, #2a5139 0%, #1f3d2b 100%)',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '0.95rem',
            fontWeight: '600',
            cursor: 'pointer',
            transition: 'all 0.3s ease'
          }}
          onMouseOver={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px)'
            e.currentTarget.style.boxShadow = '0 8px 20px rgba(31, 61, 43, 0.4)'
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.transform = 'translateY(0)'
            e.currentTarget.style.boxShadow = 'none'
          }}
        >
          {t('property.successClose')}
        </button>
      </div>

      <style jsx>{`
        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateY(-20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
      `}</style>
    </div>
  )
}

export default function PropertyDetails({ propertyId }: PropertyDetailsProps) {
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [gridCurrentIndex, setGridCurrentIndex] = useState(0)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [inquiryForm, setInquiryForm] = useState({
    selectedProperty: '',
    fullName: '',
    phoneNumber: '',
    email: '',
    numberOfGuests: '',
    checkInDate: '',
    checkOutDate: '',
    message: ''
  })

  const content = useContent()
  const t = useT()
  const G = useGuestText()
  const { unitSuffix, codeLabel, code } = useContactPageTexts()
  const contact = usePrimaryContact()
  // "loaded" = real content arrived (an error body or half an object does not count)
  const loaded = Array.isArray(content?.properties)
  const found = loaded ? content?.properties?.find(p => p?.id === propertyId) : undefined
  // Still nothing after 8 seconds (or something that is not content came back) → stop saying "Loading…"
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(timer)
  }, [loaded])
  const couldNotLoad = !loaded && (slow || !!content)
  // Fallbacks so a half-filled property (no photos, no amenities…) still renders
  // Memoised so the object identity is stable (an effect below depends on it)
  // hotel: room categories, cheapest first; the picked one decides which photos and amenities are shown
  const rooms = React.useMemo(() => [...(found?.roomTypes ?? [])].filter(r => r?.name).sort((x, y) => (x.price || Infinity) - (y.price || Infinity) || 0), [found]) // rooms without a price last
  const [roomName, setRoomName] = useState('')
  const room = rooms.find(r => r.name === roomName) ?? rooms[0]
  const roomImgs = room?.images?.length ? room.images : null
  const roomAms = room?.amenities?.length ? room.amenities : null
  const property = React.useMemo(() => found && {
    ...found,
    images: roomImgs ?? (found.images?.length ? found.images : [NO_PHOTO]),
    noPhoto: !roomImgs && !found.images?.length, // placeholder is shown whole (contain), not cropped
    // a category without its own list: never the amenities of the other categories
    amenities: roomAms ?? (found.amenities ?? []).filter(a => !rooms.some(r => r.amenities?.includes(a))),
    faqs: found.faqs ?? [],
    // the picked room's own blocked dates + dates blocked for the whole hotel
    bookedDates: [...(found.bookedDates ?? []), ...(room?.bookedDates ?? [])],
  }, [found, roomImgs, roomAms, room, rooms])
  // most people this property allows (admin "Guests" field); the guest choices and the form check use it
  const maxGuests = room?.guests || maxGuestsOf(found?.guests) // hotel: the picked room's guests

  // Enquiry form state: sending flag, per-field messages, and the "could not send" message
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submitting = useRef(false) // blocks a second submit before React re-renders the disabled button
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [sendFailed, setSendFailed] = useState(false)
  const today = useToday(), latest = addDays(today, 730) || undefined
  // Same rule as the Gallery search: nights from check-in up to (not including) check-out.
  // Booked nights only warn — this is an enquiry, the guest may still send it.
  const bookedClash = property && inquiryForm.checkInDate && inquiryForm.checkOutDate > inquiryForm.checkInDate
    ? stayNights(inquiryForm.checkInDate, inquiryForm.checkOutDate).filter(n => bookedSet(property.bookedDates).has(n))
    : []
  const fmtDay = (k: string) => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

  // Arriving from a Gallery search (?checkIn=&checkOut=&guests=): pre-fill the enquiry.
  // Anything stale or invalid (past dates, check-out not after check-in, a group above this
  // property's limit) is dropped instead of pre-filled.
  const prefilled = useRef(false)
  useEffect(() => {
    if (prefilled.current || !loaded || !today) return
    prefilled.current = true
    const q = new URLSearchParams(window.location.search)
    const ci = q.get('checkIn') ?? '', co = q.get('checkOut') ?? '', g = q.get('guests') ?? ''
    const datesOk = !stayProblems(ci, co, { from: today, to: latestDate() }).length
    // a group above the limit is kept too: the "does not accept bookings" note + Call us then shows
    const guestsOk = G.options.includes(g)
    if (!datesOk && !guestsOk) return
    setInquiryForm(prev => ({
      ...prev,
      ...(datesOk ? { checkInDate: ci, checkOutDate: co } : {}),
      ...(guestsOk ? { numberOfGuests: g } : {}),
    }))
  }, [loaded, today])

  // Set the selected property title when component loads or property changes
  useEffect(() => {
    if (property) {
      setInquiryForm(prev => ({ ...prev, selectedProperty: property?.title }))
    }
  }, [property])

  const handleInquiryChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name } = e.target, value = name === 'email' ? cleanEmail(e.target.value) : e.target.value
    const emptied = name === 'checkInDate' && outdated(value, inquiryForm.checkOutDate)
    setInquiryForm(prev => {
      const next = { ...prev, [name]: value }
      // a check-out that is no longer after the new check-in is cleared (same as the Gallery search)
      if (name === 'checkInDate' && outdated(value, next.checkOutDate)) next.checkOutDate = ''
      return next
    })
    const key = ({ fullName: 'fullName', phoneNumber: 'phoneNumber', email: 'email', numberOfGuests: 'numberOfGuests', checkInDate: 'checkInDate', checkOutDate: 'checkOutDate' } as Record<string, string>)[name]
    if (name === 'checkInDate' || name === 'checkOutDate') setFieldErrors(prev => ({ ...prev, [name]: '', checkOutDate: emptied ? t('property.errCheckOutOrder') : '' }))
    else if (key && fieldErrors[key]) setFieldErrors(prev => ({ ...prev, [key]: '' }))
    if (sendFailed) setSendFailed(false)
  }

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting.current) return // already sending: ignore double / triple clicks

    // Validate (inline messages, first invalid field gets focus)
    const errs: Record<string, string> = {}
    const name = inquiryForm.fullName.trim()
    const email = inquiryForm.email.trim()
    const phone = validPhone(inquiryForm.phoneNumber)
    if (!name) errs.fullName = t('property.errName')
    if (!inquiryForm.phoneNumber.trim()) errs.phoneNumber = t('property.errPhoneRequired')
    else if (!phone) errs.phoneNumber = t('property.errPhoneDigits')
    if (!email) errs.email = t('property.errEmailRequired')
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = t('property.errEmailInvalid')
    for (const { field, code } of stayProblems(inquiryForm.checkInDate, inquiryForm.checkOutDate, { from: today, to: latestDate() })) {
      const key = { missing: field === 'checkIn' ? 'errCheckInRequired' : 'errCheckOutRequired', invalid: 'errDateInvalid', past: 'errCheckInPast', far: 'errTooFarAhead', same: 'errSameDay', order: 'errCheckOutOrder', long: 'errTooLong' }[code]
      errs[field === 'checkIn' ? 'checkInDate' : 'checkOutDate'] = t(`property.${key}`)
    }
    const tooMany = G.limitError(inquiryForm.numberOfGuests, maxGuests)
    if (tooMany) errs.numberOfGuests = tooMany
    setFieldErrors(errs)
    const firstInvalid = ['fullName', 'phoneNumber', 'email', 'numberOfGuests', 'checkInDate', 'checkOutDate'].find(k => errs[k])
    if (firstInvalid) {
      const el = document.getElementById(`enquiry-${firstInvalid}`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus({ preventScroll: true })
      return
    }

    submitting.current = true
    setIsSubmitting(true)
    setSendFailed(false)

    // The enquiry is stored in the admin panel AND emailed (web3forms), both at once.
    // It counts as sent when at least one of the two worked; the error shows only if both failed.
    const roomLabel = rooms.length && room ? `${inquiryForm.selectedProperty} — ${room.name} (${room.price ? `₹${room.price.toLocaleString('en-IN')}/night` : t('property.rateAsk')})` : inquiryForm.selectedProperty
    const [saved, emailed] = await Promise.all([
      saveEnquiry({ source: 'property', propertyId, propertyTitle: roomLabel, name, phone: phone ?? '', email, guests: inquiryForm.numberOfGuests, checkIn: inquiryForm.checkInDate, checkOut: inquiryForm.checkOutDate, message: inquiryForm.message }),
      sendEnquiryEmail({
        selectedProperty: roomLabel,
        name,
        phone: phone ?? '',
        email,
        numberOfGuests: inquiryForm.numberOfGuests,
        checkInDate: inquiryForm.checkInDate,
        checkOutDate: inquiryForm.checkOutDate,
        message: inquiryForm.message || 'No additional message',
      }),
    ])

    if (saved || emailed) {
      setShowSuccessModal(true)
      setInquiryForm(prev => ({ 
        ...prev,
        fullName: '', 
        phoneNumber: '', 
        email: '', 
        numberOfGuests: '', 
        checkInDate: '', 
        checkOutDate: '', 
        message: '' 
      }))
    } else {
      console.error('Enquiry could not be saved or emailed')
      setSendFailed(true)
    }
    submitting.current = false
    setIsSubmitting(false)
  }

  const openImageModal = (imageUrl: string, index: number) => {
    setSelectedImage(imageUrl)
    setCurrentImageIndex(index)
  }

  const closeImageModal = () => {
    setSelectedImage(null)
  }

  const nextImage = () => {
    const nextIndex = (currentImageIndex + 1) % (property?.images ?? []).length
    setCurrentImageIndex(nextIndex)
    setSelectedImage((property?.images ?? [])[nextIndex])
  }

  const prevImage = () => {
    const prevIndex = currentImageIndex === 0 ? (property?.images ?? []).length - 1 : currentImageIndex - 1
    setCurrentImageIndex(prevIndex)
    setSelectedImage((property?.images ?? [])[prevIndex])
  }

  const nextGridImage = () => {
    const maxIndex = Math.max(0, (property?.images ?? []).length - 4)
    setGridCurrentIndex(prev => Math.min(prev + 1, maxIndex))
  }

  const prevGridImage = () => {
    setGridCurrentIndex(prev => Math.max(prev - 1, 0))
  }

  const getGridImages = () => {
    return (property?.images ?? []).slice(gridCurrentIndex, gridCurrentIndex + 4)
  }

  if (!property) {
    const box: React.CSSProperties = { maxWidth: '520px', margin: '0 auto', padding: '4rem 1.25rem', textAlign: 'center', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', color: '#374151' }
    const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: '44px', padding: '0 1.25rem', borderRadius: '8px', fontSize: '0.95rem', fontWeight: 600, textDecoration: 'none', cursor: 'pointer', border: '1px solid #111111', background: 'transparent', color: '#111111', fontFamily: 'inherit' }
    // 1) content loaded, but this property is not in it
    if (loaded) {
      return (
        <div style={box}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#1f2937', marginBottom: '0.5rem' }}>{t('property.notFoundTitle')}</h2>
          <p style={{ margin: '0 0 1.5rem', lineHeight: 1.6 }}>{t('property.notFoundText')}</p>
          <Link href="/farmhouses-in-gurgaon" style={btn}>{t('property.notFoundButton')}</Link>
        </div>
      )
    }
    // 2) content could not be loaded
    if (couldNotLoad) {
      return (
        <div style={box} role="alert">
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#1f2937', marginBottom: '0.5rem' }}>{t('property.loadErrorTitle')}</h2>
          <p style={{ margin: '0 0 1.5rem', lineHeight: 1.6 }}>{t('property.loadErrorText')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center' }}>
            <button type="button" onClick={() => window.location.reload()} style={{ ...btn, background: '#111111', color: 'white' }}>{t('property.retry')}</button>
            <a href={`tel:${contact.tel}`} style={btn}>{t('property.loadErrorCall', { phone: contact.display })}</a>
            <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer" style={{ ...btn, borderColor: '#15803d', color: '#15803d' }}>{t('property.loadErrorWhatsapp')}</a>
          </div>
        </div>
      )
    }
    // 3) still loading
    return (
      <div style={{ maxWidth: 1400, margin: '0 auto', padding: '2rem 1rem', display: 'grid', gap: 16 }}>
        <Skeleton kind="card" count={1} label={t('property.loading')} /><Skeleton kind="tile" count={3} label="" />
      </div>
    )
  }

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '0 0.5rem', paddingTop: '0' }}>
      {/* Farm House details screen Header */}

      {/* <div style={{
        textAlign: 'center',
        marginBottom: '2rem',
        paddingTop: '2rem'
      }}>
        <h2 style={{
          fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
          fontWeight: '600',
          color: '#111827',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
        }}>
          Farm House details screen
        </h2>
      </div> */}

      {/* Back Button */}
      
      <div style={{ marginBottom: '1rem', marginTop: '0', paddingTop: '1rem' }}>
        {/* a real link (not history.back): opened from a shared link it must stay on this site */}
        <Link className="pd-back"
          href="/farmhouses-in-gurgaon"
          style={{
            display: 'inline-flex',
            textDecoration: 'none',
            alignItems: 'center',
            gap: '0.3rem',
            background: 'transparent',
            border: '1px solid #111111',
            borderRadius: '6px',
            padding: '0.4rem 0.8rem',
            color: '#111111',
            fontSize: '0.75rem',
            fontWeight: '500',
            cursor: 'pointer',
            transition: 'all 0.3s ease',
            fontFamily: 'sans-serif'
          }}
          onMouseOver={(e) => {
            e.currentTarget.style.background = '#111111';
            e.currentTarget.style.color = 'white';
            e.currentTarget.style.transform = 'translateX(-2px)';
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.color = '#111111';
            e.currentTarget.style.transform = 'translateX(0)';
          }}
        >
          <svg
            aria-hidden="true"
            width="12"
            height="8"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          {t('property.back')}
        </Link>

      
      </div>

      {/* Property Header Section */}
      <div style={{ marginBottom: '2rem' }}>
        {/* Property Title */}
        <div style={{ fontSize: 'clamp(1.5rem, 4vw, 2rem)', marginBottom: '0.75rem', lineHeight: '1.2', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
        <h1 style={{
          display: 'inline',
          fontSize: 'inherit',
          fontWeight: '700',
          color: '#1f2937',
          margin: 0,
          fontFamily: 'inherit',
          lineHeight: 'inherit'
        }}>
          {property.title}
        </h1>{(() => { const k = stayTypesOf(content?.stayTypes).get(stayKind(property, content?.stayTypes ?? null)); return k.showTag && (k.icon || k.one) ? <span style={{ display: 'inline-block', marginLeft: '0.45em', padding: '0.12em 0.6em', fontSize: '0.72em', fontWeight: 600, lineHeight: 1.5, color: k.color, background: k.soft, border: `1px solid ${k.color}33`, borderRadius: 999, whiteSpace: 'nowrap', verticalAlign: '0.12em' }}>{k.icon}{k.icon && k.one ? ' ' : ''}{k.one}</span> : null })()}
        </div>
        {!(property.title || '').toLowerCase().includes(unitSuffix.toLowerCase()) && (
          <p style={{ fontSize: '0.95rem', fontWeight: 500, color: '#6b7280', margin: '-0.4rem 0 0.75rem 0', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', textTransform: 'none', letterSpacing: 'normal' }}>
            – {unitSuffix}
          </p>
        )}
        <p style={{ fontSize: '0.95rem', fontWeight: 500, color: '#6b7280', margin: '0 0 0.75rem 0', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
          {codeLabel}: <span style={{ fontWeight: 600, color: '#1f2937' }}>{code(property)}</span>
        </p>

        {/* Location */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          marginBottom: '1.5rem',
          color: '#6b7280',
          fontSize: '0.95rem',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
        }}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
            <circle cx="12" cy="10" r="3"></circle>
          </svg>
          {property.location}
        </div>

        <PlatformBadges property={property} title={property.title} style={{ marginBottom: '1rem' }} />

        {/* Feature Tags */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem',
          alignItems: 'center'
        }}>
          {/* Farmhouse Tag */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#f3f4f6',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: '#374151',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            {kindLabel(property, content?.stayTypes)}
          </div>

          {/* Bedrooms Tag */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#f3f4f6',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: '#374151',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="9" y1="3" x2="9" y2="21"></line>
            </svg>
            {t(property.bedrooms === 1 ? 'property.bedroomOne' : 'property.bedrooms', { n: property.bedrooms })}
          </div>

          {/* Bathrooms Tag */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#f3f4f6',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: '#374151',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="9" y1="3" x2="9" y2="21"></line>
              <line x1="3" y1="9" x2="21" y2="9"></line>
            </svg>
            {t(property.bathrooms !== 1 ? 'property.bathrooms' : rooms.length ? 'property.washroomOne' : 'property.bathroomOne', { n: property.bathrooms })}
          </div>

          {/* Beds Tag (only when the admin set it) */}
          {!!property.beds && property.beds > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', background: '#f3f4f6', borderRadius: '8px', fontSize: '0.875rem', color: '#374151', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M2 18v-7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v7" /><path d="M2 15h20" /><path d="M2 18v2M22 18v2" /><path d="M6 9V6h5v3" />
              </svg>
              {t(property.beds === 1 ? 'property.bedOne' : 'property.beds', { n: property.beds })}
            </div>
          )}

          {/* Swimming Pool Tag (if in amenities) */}
          {(property.showPool ?? property.amenities.some(a => a.toLowerCase().includes('pool'))) && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.5rem 1rem',
              background: '#f3f4f6',
              borderRadius: '8px',
              fontSize: '0.875rem',
              color: '#374151',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"></path>
                <circle cx="12" cy="12" r="3"></circle>
              </svg>
              {property.poolLabel || t('property.poolTag')}
            </div>
          )}

          {/* Guests Tag */}
          {(property.guests ?? t('property.guestsTag')).trim() && <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#f3f4f6',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: '#374151',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
            {property.guests ?? t('property.guestsTag')}
          </div>}

          {/* Price Tag */}
          {property.price.trim() && <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#dbeafe',
            borderRadius: '8px',
            fontSize: '0.875rem',
            color: '#1e40af',
            fontWeight: '600',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
          }}>
            {/night/i.test(property.price) ? property.price : t('property.perNight', { price: property.price })}
          </div>}
        </div>
      </div>

      {/* Image Gallery - New Layout matching the image */}
      <div style={{ marginBottom: '2rem', position: 'relative' }}>
        {/* Desktop Layout */}
        <div 
          className="image-gallery-container desktop-gallery"
          style={{
            display: 'grid',
            gridTemplateColumns: '2fr 1fr',
            gap: '0.75rem',
            height: '500px',
            borderRadius: '12px',
            overflow: 'hidden',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
          {/* Main Large Image - Left Side */}
          <div
            onClick={() => openImageModal(property.images[0], 0)}
            style={{
              position: 'relative',
              height: '100%',
              cursor: 'pointer',
              transition: 'transform 0.3s ease',
              borderRadius: '12px 0 0 12px',
              overflow: 'hidden',
              background: property.noPhoto ? '#ffffff' : '#f8f8f8'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'scale(1.02)'
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'scale(1)'
            }}
          >
            <img
              src={img(property.images[0], 1200)} srcSet={imgSet(property.images[0], 1920)} sizes="(max-width: 768px) 100vw, 60vw" fetchPriority="high" loading="eager"
              alt={photoAlt(property, property.images[0], 1)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: property.noPhoto ? 'contain' : 'cover',
                objectPosition: 'center'
              }}
            />
          </div>

          {/* Right Side - Two Images Stacked */}
          <div style={{
            display: 'grid',
            gridTemplateRows: '1fr 1fr',
            gap: '0.75rem',
            height: '100%',
            minHeight: '0'
          }}>
            {/* Top Right Image */}
            {property.images[1] && (
              <div
                onClick={() => openImageModal(property.images[1], 1)}
                style={{
                  position: 'relative',
                  height: '100%',
                  cursor: 'pointer',
                  transition: 'transform 0.3s ease',
                  borderRadius: '0 12px 0 0',
                  overflow: 'hidden',
                  background: '#f8f8f8'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'scale(1.02)'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <img
                  src={img(property.images[1], 828)} srcSet={imgSet(property.images[1], 1080)} sizes="(max-width: 768px) 50vw, 30vw"
                  alt={photoAlt(property, property.images[1], 2)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: 'center'
                  }}
                />
              </div>
            )}

            {/* Bottom Right Image with +3 More overlay */}
            {property.images[2] && (
              <div
                onClick={() => openImageModal(property.images[2], 2)}
                style={{
                  position: 'relative',
                  height: '100%',
                  minHeight: '200px',
                  cursor: 'pointer',
                  transition: 'transform 0.3s ease',
                  borderRadius: '0 0 12px 0',
                  overflow: 'hidden',
                  background: '#f8f8f8'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'scale(1.02)'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <img
                  src={img(property.images[2], 828)} srcSet={imgSet(property.images[2], 1080)} sizes="(max-width: 768px) 50vw, 30vw"
                  alt={photoAlt(property, property.images[2], 3)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: 'center'
                  }}
                />
                
                {/* +3 More Overlay */}
                {property.images.length > 3 && (
                  <div style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(0, 0, 0, 0.6)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'white',
                    textAlign: 'center',
                    zIndex: 5
                  }}>
                    <div style={{
                      fontSize: '1.5rem',
                      fontWeight: 'bold',
                      marginBottom: '1rem'
                    }}>
                      {t('property.morePhotos', { n: property.images.length - 3 })}
                    </div>
                  </div>
                )}
                
                {/* View photos button in corner */}
                {property.images.length > 3 && (
                  <button className="pd-viewphotos"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentImageIndex(0);
                      setSelectedImage(property.images[0]);
                    }}
                    style={{
                      position: 'absolute',
                      bottom: '12px',
                      right: '12px',
                      background: 'white',
                      color: '#333',
                      border: 'none',
                      padding: '0.5rem 1rem',
                      borderRadius: '6px',
                      fontSize: '0.9rem',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.3s ease',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
                      zIndex: 20
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = '#f0f0f0';
                      e.currentTarget.style.transform = 'scale(1.05)';
                      e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.3)';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = 'white';
                      e.currentTarget.style.transform = 'scale(1)';
                      e.currentTarget.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.2)';
                    }}
                  >
                    {t('property.viewPhotos')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Layout */}
        <div 
          className="mobile-gallery"
          style={{
            display: 'none',
            borderRadius: '12px',
            overflow: 'hidden',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)'
          }}>
          {/* Large Top Image */}
          <div
            onClick={() => openImageModal(property.images[0], 0)}
            style={{
              position: 'relative',
              width: '100%',
              height: '320px',
              cursor: 'pointer',
              transition: 'transform 0.3s ease',
              borderRadius: '12px 12px 0 0',
              overflow: 'hidden',
              background: property.noPhoto ? '#ffffff' : '#f8f8f8',
              marginBottom: '0.75rem'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'scale(1.02)'
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'scale(1)'
            }}
          >
            <img
              src={img(property.images[0], 1200)} srcSet={imgSet(property.images[0], 1920)} sizes="(max-width: 768px) 100vw, 60vw" fetchPriority="high" loading="eager"
              alt={photoAlt(property, property.images[0], 1)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: property.noPhoto ? 'contain' : 'cover',
                objectPosition: 'center'
              }}
            />
          </div>

          {/* Two Smaller Images Side by Side */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.75rem',
            height: '200px'
          }}>
            {/* Left Small Image */}
            {property.images[1] && (
              <div
                onClick={() => openImageModal(property.images[1], 1)}
                style={{
                  position: 'relative',
                  height: '100%',
                  cursor: 'pointer',
                  transition: 'transform 0.3s ease',
                  borderRadius: '0 0 0 12px',
                  overflow: 'hidden',
                  background: '#f8f8f8'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'scale(1.02)'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <img
                  src={img(property.images[1], 828)} srcSet={imgSet(property.images[1], 1080)} sizes="(max-width: 768px) 50vw, 30vw"
                  alt={photoAlt(property, property.images[1], 2)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: 'center'
                  }}
                />
              </div>
            )}

            {/* Right Small Image with Overlay */}
            {property.images[2] && (
              <div
                onClick={() => openImageModal(property.images[2], 2)}
                style={{
                  position: 'relative',
                  height: '100%',
                  cursor: 'pointer',
                  transition: 'transform 0.3s ease',
                  borderRadius: '0 0 12px 0',
                  overflow: 'hidden',
                  background: '#f8f8f8'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'scale(1.02)'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <img
                  src={img(property.images[2], 828)} srcSet={imgSet(property.images[2], 1080)} sizes="(max-width: 768px) 50vw, 30vw"
                  alt={photoAlt(property, property.images[2], 3)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: 'center'
                  }}
                />
                
                {/* +3 More Overlay */}
                {property.images.length > 3 && (
                  <div style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(0, 0, 0, 0.6)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'white',
                    textAlign: 'center',
                    zIndex: 5
                  }}>
                    <div style={{
                      fontSize: '1.2rem',
                      fontWeight: 'bold',
                      marginBottom: '0.75rem'
                    }}>
                      {t('property.morePhotos', { n: property.images.length - 3 })}
                    </div>
                  </div>
                )}
                
                {/* View photos button */}
                {property.images.length > 3 && (
                  <button className="pd-viewphotos"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentImageIndex(0);
                      setSelectedImage(property.images[0]);
                    }}
                    style={{
                      position: 'absolute',
                      bottom: '8px',
                      right: '8px',
                      background: 'white',
                      color: '#333',
                      border: 'none',
                      padding: '0.4rem 0.8rem',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.3s ease',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
                      zIndex: 20
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = '#f0f0f0';
                      e.currentTarget.style.transform = 'scale(1.05)';
                      e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.3)';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = 'white';
                      e.currentTarget.style.transform = 'scale(1)';
                      e.currentTarget.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.2)';
                    }}
                  >
                    {t('property.viewPhotos')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content with Sidebar - Starting from About This Venue */}
      <div 
        className="property-layout"
        style={{
          display: 'grid',
          gridTemplateColumns: '2fr 1fr',
          gap: '3rem',
          alignItems: 'start'
        }}>
        {/* Main Content Area */}
        <div>

          {/* About This Venue Section */}
          <div style={{
            background: 'white',
            borderRadius: '12px',
            padding: '2rem',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
            border: '1px solid #f0f0f0',
            marginBottom: '2rem'
          }}>
            <h2 style={{
              fontSize: '1.8rem',
              color: '#333',
              marginBottom: '1.5rem',
              fontWeight: '600',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {t('property.aboutTitle')}
            </h2>
            <p style={{
              fontSize: '1rem',
              lineHeight: '1.7',
              color: '#666',
              marginBottom: 0,
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {property.description}
            </p>
          </div>

          {found && <RateCard p={found} guests={inquiryForm.numberOfGuests} />}

          {/* Hotel room categories (Standard / Deluxe / …): picking one switches the photos above and the amenities below */}
          {rooms.length > 0 && room && (
            <section className="rc" aria-labelledby="rc-title">
              <h2 id="rc-title" className="rc-title">{t('property.roomsTitle')}</h2>
              <p className="rc-note">{t('property.roomsNote')}</p>
              <div className="rc-grid" role="radiogroup" aria-label={t('property.roomsTitle')}>
                {rooms.map(r => {
                  const on = r.name === room.name
                  const cover = r.images?.[0]
                  return (
                    <div key={r.name} role="radio" aria-checked={on} tabIndex={0} className={'rc-card' + (on ? ' on' : '')}
                      onClick={() => { setRoomName(r.name); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRoomName(r.name) } }}>
                      {cover && <img className="rc-img" src={img(cover, 640)} alt={`${r.name} room`} loading="lazy" />}
                      <div className="rc-body">
                        <div className="rc-head">
                          <h3 className="rc-name">{r.name}</h3>
                          {on ? <span className="rc-badge">✓ {t('property.roomSelected')}</span> : r.count > 0 && <span className="rc-count">{t(r.count === 1 ? 'property.roomsLeftOne' : 'property.roomsLeft', { n: r.count })}</span>}
                        </div>
                        <div className="rc-price">{r.price ? <>₹{r.price.toLocaleString('en-IN')}<span> {t('property.roomPerNight')}</span></> : <span>{t('property.rateAsk')}</span>}</div>
                        {found && r.price > 0 && <RoomRate p={found} room={r} />}
                        <div className="rc-tags">
                          <span>🛏️ 1 Bedroom</span><span>🚿 1 Washroom</span><span>👥 {r.guests || 2} {r.guests === 1 ? 'Guest' : 'Guests'}</span>
                          {(r.images?.length ?? 0) > 0 && <span>📷 {r.images!.length}</span>}
                        </div>
                        {r.features && <p className="rc-feat">{r.features}</p>}
                        <button type="button" className="rc-btn" onClick={e => {
                          e.stopPropagation(); setRoomName(r.name)
                          document.getElementById('enquiry')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }}>{t('property.roomEnquire')}</button>
                      </div>
                    </div>
                  )
                })}
              </div>
              {found && <HostDeal p={found} />}
              <style dangerouslySetInnerHTML={{ __html: `
.rc{background:#fff;border-radius:16px;padding:2rem;box-shadow:0 2px 10px rgba(0,0,0,.05);border:1px solid #f0f0f0;margin-bottom:2rem;font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif}
.rc-title{font-family:'Playfair Display',Georgia,serif;font-size:2rem;font-weight:600;color:#1f2937;margin:0 0 .35rem}
.rc-note{color:#6b7280;margin:0 0 1.4rem;font-size:.92rem;line-height:1.6}
.rc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:1rem}
.rc-card{border:1.5px solid #e5e7eb;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;background:#fff;cursor:pointer;transition:border-color .2s,box-shadow .2s,transform .2s}
.rc-card:hover{box-shadow:0 8px 22px rgba(0,0,0,.08);transform:translateY(-2px)}
.rc-card:focus-visible{outline:3px solid #1f3d2b55;outline-offset:2px}
.rc-card.on{border-color:#1f3d2b;box-shadow:0 0 0 2px #1f3d2b33}
.rc-img{width:100%;aspect-ratio:16/10;object-fit:cover;display:block}
.rc-body{padding:1rem 1.1rem 1.1rem;display:flex;flex-direction:column;gap:.55rem;flex:1}
.rc-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.rc-name{font-family:'Playfair Display',Georgia,serif;font-size:1.3rem;font-weight:600;color:#1f2937;margin:0}
.rc-count{font-size:12px;color:#6b7280;white-space:nowrap}
.rc-badge{font-size:11px;font-weight:600;color:#1f3d2b;background:#e8f3ec;border-radius:999px;padding:3px 9px;white-space:nowrap}
.rc-price{font-family:'Montserrat',sans-serif;font-size:1.55rem;font-weight:700;color:#1f3d2b;letter-spacing:-.01em}
.rc-price span{font-family:'Poppins',sans-serif;font-size:.82rem;font-weight:400;color:#6b7280;letter-spacing:0}
.rc-tags{display:flex;flex-wrap:wrap;gap:6px;font-size:12.5px;color:#374151}
.rc-tags span{background:#f3f4f6;border-radius:6px;padding:3px 8px}
.rc-feat{margin:0;font-size:13.5px;color:#4b5563;line-height:1.55}
.rc-btn{margin-top:auto;padding:.65rem 1rem;border-radius:10px;border:none;background:#1f3d2b;color:#fff;font:600 14px 'Poppins',sans-serif;cursor:pointer}
.rc-btn:hover{background:#2b5a3d}
@media (max-width:600px){.rc{padding:1.25rem}.rc-title{font-size:1.6rem}}
` }} />
            </section>
          )}

          {/* Amenities & Features Section */}
          {property.amenities.some(a => a.trim()) && <div style={{
            background: 'white',
            borderRadius: '12px',
            padding: '2rem',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
            border: '1px solid #f0f0f0',
            marginBottom: '2rem'
          }}>
            <h2 style={{
              fontSize: '1.8rem',
              color: '#333',
              marginBottom: '1.5rem',
              fontWeight: '600',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {t('property.amenitiesTitle')}{roomAms && room ? ` · ${room.name}` : ''}
            </h2>
            <ul className="amenity-list">
              {property.amenities.filter(a => a.trim()).map((amenity, index) => {
                const { icon, title, text } = parseAmenity(amenity)
                return (
                  <li key={index} className="amenity-item">
                    <span className={icon ? 'amenity-icon' : 'amenity-icon amenity-check'} aria-hidden="true">{icon || '✓'}</span>
                    <span className="amenity-text">
                      {title && <strong>{title}</strong>}
                      {text}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>}

          {/* House Rules Section */}
          <div style={{
            background: 'white',
            borderRadius: '12px',
            padding: '2rem',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
            border: '1px solid #f0f0f0',
            marginBottom: '2rem'
          }}>
            <h2 style={{
              fontSize: '1.8rem',
              color: '#333',
              marginBottom: '1.5rem',
              fontWeight: '600',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {t('property.houseRulesTitle')}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {(property.houseRules ?? []).map((rule, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.95rem', color: '#666', lineHeight: 1.5, textTransform: 'none', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
                  <div style={{ color: '#EF4444', fontSize: '1rem' }}>•</div>
                  {rule}
                </div>
              ))}
            </div>
          </div>

          {/* Availability (left) + Google map (right); stacked on small screens */}
          <div className="avail-map-row">
            <AvailabilityCalendar bookedDates={property.bookedDates ?? []} months={2} fill header={rooms.length > 0 && room && (
              <div role="radiogroup" aria-label={t('property.roomCalendarFor')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14, fontFamily: "'Poppins', sans-serif", fontSize: 13 }}>
                <span style={{ color: '#6b7280' }}>{t('property.roomCalendarFor')}</span>
                {rooms.map(r => {
                  const on = r.name === room.name
                  return <button key={r.name} type="button" role="radio" aria-checked={on} onClick={() => setRoomName(r.name)}
                    style={{ padding: '5px 12px', borderRadius: 999, border: '1.5px solid ' + (on ? '#1f3d2b' : '#e5e7eb'), background: on ? '#1f3d2b' : '#fff', color: on ? '#fff' : '#374151', font: "600 13px 'Poppins', sans-serif", cursor: 'pointer' }}>{r.name}</button>
                })}
              </div>
            )} />
            <div style={{ background: 'white', borderRadius: '12px', padding: '2rem', boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)', border: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', textTransform: 'none' }}>
              <h2 style={{ fontSize: '1.8rem', color: '#333', margin: '0 0 0.5rem', fontWeight: 600, fontFamily: 'inherit' }}>{t('property.locationTitle')}</h2>
              <p style={{ color: '#666', margin: '0 0 1rem', fontSize: '0.95rem' }}>📍 {property.location || t('property.locationFallback')}</p>
              {(() => {
                // "Open in Google Maps" opens directions; the embedded map needs a place/address
                const linkOk = isMapLink(property.mapUrl)
                const place = property.mapQuery || placeFromMapLink(property.mapUrl) || property.location
                if (!place && !linkOk) return <div style={{ flex: 1, minHeight: 200, borderRadius: 10, background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', fontSize: '0.9rem' }}>{t('property.mapSoon')}</div>
                return (
                  <>
                    {place && <iframe title={t('property.mapTitle')} src={`https://www.google.com/maps?q=${encodeURIComponent(place)}&output=embed`}
                      style={{ width: '100%', flex: 1, minHeight: 260, border: 0, borderRadius: 10 }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />}
                    <a className="map-link" href={directionsTo(property)} target="_blank" rel="noopener noreferrer"
                      style={{ marginTop: 12, fontSize: '0.9rem', color: '#1a73e8', textDecoration: 'none', fontWeight: 500 }}>{t('property.openMaps')}</a>
                  </>
                )
              })()}
            </div>
          </div>
          <style>{`
            @media (max-width: 768px) {
              .pd-back { min-height: 44px !important; padding: 0 16px !important; font-size: 0.9rem !important; border-radius: 999px !important; }
              .pd-viewphotos { min-height: 40px !important; padding: 0 14px !important; font-size: 0.85rem !important; }
              #enquiry { scroll-margin-top: 16px; }
            }
            .avail-map-row { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 1.5rem; margin-bottom: 2rem; align-items: stretch; }
            @media (max-width: 900px) { .avail-map-row { grid-template-columns: 1fr; } }
          `}</style>

          {/* FAQs Section */}
          {property.faqs && property.faqs.length > 0 && (
            <div style={{
              background: 'white',
              borderRadius: '12px',
              padding: '2rem',
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
              border: '1px solid #f0f0f0',
              marginBottom: '2rem'
            }}>
              <h2 style={{
                fontSize: '1.8rem',
                color: '#333',
                marginBottom: '1.5rem',
                fontWeight: '600',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                {t('property.faqTitle')}
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {property.faqs.map((faq, index) => (
                  <FAQItem key={index} question={faq.question} answer={faq.answer} />
                ))}
              </div>
            </div>
          )}

          {/* Nearby Areas & Attractions Section */}
          {/* <div style={{
            background: 'white',
            borderRadius: '12px',
            padding: '2rem',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
            border: '1px solid #f0f0f0',
            marginBottom: '2rem'
          }}>
            <h2 style={{
              fontSize: '1.8rem',
              color: '#333',
              marginBottom: '1.5rem',
              fontWeight: '600',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
           
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                fontSize: '0.95rem',
                color: '#666',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                <div style={{ color: '#EF4444', fontSize: '1rem' }}>📍</div>
                Okhla Bird Sanctuary Metro Station
              </div>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                fontSize: '0.95rem',
                color: '#666',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                <div style={{ color: '#EF4444', fontSize: '1rem' }}>📍</div>
                Advant Navis Business Park Noida Sector 137
              </div>
            </div>
          </div> */}

        </div>

        {/* Sidebar - Send Inquiry Form */}
        <div 
          id="enquiry"
          className="sticky-sidebar"
          style={{
            position: 'sticky',
            top: '2rem'
          }}>
          <div style={{
            background: 'white',
            borderRadius: '12px',
            padding: '2rem',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)',
            border: '1px solid #e0e0e0'
          }}>
            <h2 style={{
              fontSize: '1.5rem',
              color: '#333',
              marginBottom: '0.5rem',
              fontWeight: '600',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {content?.contact?.formTitle ?? 'Send Us a Message'}
            </h2>
            <p style={{
              fontSize: '0.9rem',
              color: '#666',
              marginBottom: '1.5rem',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
            }}>
              {content?.contact?.formSubtitle ?? "We'd love to hear from you"}
            </p>

            {/* Selected Property Info */}
            <div style={{
              background: '#f8f9fa',
              padding: '1rem',
              borderRadius: '8px',
              marginBottom: '1.5rem'
            }}>
              <div style={{
                fontSize: '0.8rem',
                color: '#666',
                marginBottom: '0.25rem',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                {t('property.selectedBadge')}
              </div>
              <div style={{
                fontSize: '0.95rem',
                fontWeight: '600',
                color: '#333',
                marginBottom: '0.25rem',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                {property.title}
              </div>
              <div style={{
                fontSize: '0.85rem',
                color: '#666',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
              }}>
                {property.location} • {kindLabel(property, content?.stayTypes)}
              </div>
            </div>

            <form onSubmit={handleInquirySubmit} noValidate aria-busy={isSubmitting} style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}>
              <div>
                <label htmlFor="enquiry-selectedProperty" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelProperty')}</label>
                <input
                  id="enquiry-selectedProperty"
                  type="text"
                  name="selectedProperty"
                  value={inquiryForm.selectedProperty}
                  readOnly
                  disabled
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                    background: '#f5f5f5',
                    color: '#666',
                    cursor: 'not-allowed'
                  }}
                />
              </div>

              {/* hotel: which room category — same choice as the room cards and the calendar */}
              {rooms.length > 0 && room && (
                <div>
                  <label htmlFor="enquiry-room" style={{ display: 'block', fontSize: '0.9rem', fontWeight: '500', color: '#333', marginBottom: '0.5rem', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>{t('property.labelRoom')}</label>
                  <select id="enquiry-room" name="room" value={room.name} onChange={e => setRoomName(e.target.value)}
                    style={{ width: '100%', padding: '0.75rem', border: '1px solid #d0d0d0', borderRadius: '6px', fontSize: '0.9rem', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', background: '#fff', color: '#333' }}>
                    {rooms.map(r => <option key={r.name} value={r.name}>{r.name} · {r.price ? `₹${r.price.toLocaleString('en-IN')} ${t('property.roomPerNight')}` : t('property.rateAsk')}</option>)}
                  </select>
                  <div style={{ fontSize: '0.8rem', color: '#6b7280', marginTop: 6, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>{t('property.roomPickHint')}</div>
                </div>
              )}

              <div>
                <label htmlFor="enquiry-fullName" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelName')}</label>
                <input
                  id="enquiry-fullName"
                  type="text"
                  name="fullName"
                  autoComplete="name"
                  aria-invalid={!!fieldErrors.fullName}
                  aria-describedby={fieldErrors.fullName ? 'enquiry-fullName-error' : undefined}
                  value={inquiryForm.fullName}
                  onChange={handleInquiryChange}
                  required
                  placeholder={t('property.phName')}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
                {fieldErrors.fullName && (
                  <div id="enquiry-fullName-error" role="alert" style={errorText}>{fieldErrors.fullName}</div>
                )}
              </div>

              <div>
                <label htmlFor="enquiry-phoneNumber" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelPhone')}</label>
                <input
                  id="enquiry-phoneNumber"
                  type="tel"
                  name="phoneNumber"
                  aria-invalid={!!fieldErrors.phoneNumber}
                  aria-describedby={fieldErrors.phoneNumber ? 'enquiry-phoneNumber-error' : undefined}
                  value={inquiryForm.phoneNumber}
                  onChange={handleInquiryChange}
                  required
                  placeholder={t('property.phPhone')}
                  maxLength={16}
                  inputMode="tel"
                  autoComplete="tel"
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
                {fieldErrors.phoneNumber && (
                  <div id="enquiry-phoneNumber-error" role="alert" style={errorText}>{fieldErrors.phoneNumber}</div>
                )}
              </div>

              <div>
                <label htmlFor="enquiry-email" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelEmail')}</label>
                <input
                  id="enquiry-email"
                  type="email"
                  autoComplete="email"
                  name="email"
                  aria-invalid={!!fieldErrors.email}
                  aria-describedby={fieldErrors.email ? 'enquiry-email-error' : undefined}
                  value={inquiryForm.email}
                  onChange={handleInquiryChange}
                  required
                  placeholder={t('property.phEmail')}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
                {fieldErrors.email && (
                  <div id="enquiry-email-error" role="alert" style={errorText}>{fieldErrors.email}</div>
                )}
              </div>

              <div>
                <label htmlFor="enquiry-numberOfGuests" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelGuests')}</label>
                <select
                  id="enquiry-numberOfGuests"
                  name="numberOfGuests"
                  value={inquiryForm.numberOfGuests}
                  onChange={handleInquiryChange}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    color: inquiryForm.numberOfGuests ? '#333' : '#6b7280',
                    background: 'white', // Firefox makes it grey otherwise
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                >
                  <option value="">{t('property.selectGuests')}</option>
                  {guestChoices(G.options, found, maxGuests, inquiryForm.numberOfGuests, room).map(g => <option key={g} value={g}>{G.label(g)}</option>)}
                </select>
                <small style={{ display: 'block', marginTop: 4, color: '#6b7280', fontSize: '0.8rem', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', textTransform: 'none', letterSpacing: 'normal', fontWeight: 400 }}>{maxGuests ? t('property.maxGuests', { n: maxGuests }) : null}</small>
                {G.limitError(inquiryForm.numberOfGuests, maxGuests) ? (
                  // same note as the greyed-out card in the Gallery search
                  <div id="enquiry-numberOfGuests-error" role="alert" style={{ marginTop: 8, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '12px 14px', fontFamily: 'sans-serif' }}>
                    <div style={{ display: 'inline-block', background: '#b91c1c', color: 'white', padding: '4px 12px', borderRadius: 999, fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{t('property.notAvailableBadge', { guests: inquiryForm.numberOfGuests.replace('-', '–') })}</div>
                    <p style={{ margin: '0 0 10px', color: '#7f1d1d', fontSize: '0.88rem', lineHeight: 1.45 }}>{t('property.notAvailableText', { guests: inquiryForm.numberOfGuests.replace('-', '–') })}</p>
                    <a href={`tel:${contact.tel}`} style={{ display: 'inline-block', background: '#15803d', color: 'white', padding: '8px 18px', borderRadius: 999, fontWeight: 700, fontSize: '0.9rem', textDecoration: 'none' }}>{t('property.callUs')}</a>
                  </div>
                ) : fieldErrors.numberOfGuests && (
                  <div id="enquiry-numberOfGuests-error" role="alert" style={errorText}>{fieldErrors.numberOfGuests}</div>
                )}
              </div>

              <div>
                <label htmlFor="enquiry-checkInDate" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelCheckIn')}</label>
                <input
                  id="enquiry-checkInDate"
                  type="date"
                  name="checkInDate"
                  aria-invalid={!!fieldErrors.checkInDate}
                  aria-describedby={fieldErrors.checkInDate ? 'enquiry-checkInDate-error' : undefined}
                  value={inquiryForm.checkInDate}
                  onChange={handleInquiryChange}
                  required
                  placeholder={t('property.phDate')}
                  min={today || undefined}
                  max={latest}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
                {fieldErrors.checkInDate && (
                  <div id="enquiry-checkInDate-error" role="alert" style={errorText}>{fieldErrors.checkInDate}</div>
                )}
              </div>

              <div>
                <label htmlFor="enquiry-checkOutDate" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelCheckOut')}</label>
                <input
                  id="enquiry-checkOutDate"
                  type="date"
                  name="checkOutDate"
                  aria-invalid={!!fieldErrors.checkOutDate}
                  aria-describedby={fieldErrors.checkOutDate ? 'enquiry-checkOutDate-error' : undefined}
                  value={inquiryForm.checkOutDate}
                  onChange={handleInquiryChange}
                  required
                  placeholder={t('property.phDate')}
                  min={addDays(inquiryForm.checkInDate, 1) || addDays(today, 1) || undefined}
                  max={latest}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
                {fieldErrors.checkOutDate && (
                  <div id="enquiry-checkOutDate-error" role="alert" style={errorText}>{fieldErrors.checkOutDate}</div>
                )}
                {bookedClash.length > 0 && (
                  <div role="status" style={{ ...errorText, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px', padding: '0.5rem 0.75rem' }}>
                    {t('property.bookedWarning', { dates: bookedClash.slice(0, 4).map(fmtDay).join(', ') + (bookedClash.length > 4 ? t('property.bookedMore', { n: bookedClash.length - 4 }) : '') })}
                  </div>
                )}
              </div>

              {found && !fieldErrors.checkInDate && !fieldErrors.checkOutDate && <Estimate hint p={found} room={room?.name} checkIn={inquiryForm.checkInDate} checkOut={inquiryForm.checkOutDate} guests={inquiryForm.numberOfGuests} />}

              <div>
                <label htmlFor="enquiry-message" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '500',
                  color: '#333',
                  marginBottom: '0.5rem',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}>{t('property.labelMessage')}</label>
                <textarea
                  id="enquiry-message"
                  name="message"
                  value={inquiryForm.message}
                  onChange={handleInquiryChange}
                  rows={4}
                  placeholder={t('property.phMessage')}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid #d0d0d0',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    resize: 'vertical',
                    minHeight: '80px',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                  }}
                />
              </div>

              {sendFailed && (
                <div role="alert" style={{ ...errorText, marginTop: 0, lineHeight: 1.5 }}>
                  {t('property.sendFailedText')}{' '}
                  <a href={`tel:${contact.tel}`} style={{ color: '#b91c1c', fontWeight: 600, whiteSpace: 'nowrap' }}>{contact.display}</a>
                  {' '}{t('property.sendFailedOr')}{' '}
                  <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer" style={{ color: '#b91c1c', fontWeight: 600 }}>{t('property.sendFailedWhatsapp')}</a>.
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  width: '100%',
                  background: isSubmitting ? '#a0aec0' : '#4A5568',
                  color: 'white',
                  padding: '0.875rem 1.5rem',
                  borderRadius: '6px',
                  border: 'none',
                  fontSize: '1rem',
                  fontWeight: '600',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  transition: 'all 0.3s ease',
                  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
                }}
                onMouseOver={(e) => {
                  if (!isSubmitting) e.currentTarget.style.background = '#2D3748'
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = isSubmitting ? '#a0aec0' : '#4A5568'
                }}
              >
                {isSubmitting ? t('property.sending') : (content?.contact?.buttonText ?? 'Send Us a Message')}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Image Modal */}
      {selectedImage && (
        <ImageModal 
          imageSrc={selectedImage} 
          onClose={closeImageModal}
          onNext={nextImage}
          onPrev={prevImage}
          currentIndex={currentImageIndex}
          totalImages={property.images.length}
          alt={photoAlt(property, selectedImage, currentImageIndex + 1)}
        />
      )}

      {/* Success Modal */}
      <SuccessModal 
        isOpen={showSuccessModal} 
        onClose={() => setShowSuccessModal(false)} 
      />
      
      {/* Responsive Design */}
      <style jsx>{`
        /* Hide mobile gallery by default */
        .mobile-gallery {
          display: none !important;
        }
        
        /* Show desktop gallery by default */
        .desktop-gallery {
          display: grid !important;
        }
        
        @media (max-width: 1024px) {
          .property-layout {
            grid-template-columns: 1fr !important;
            gap: 2rem !important;
          }
          
          .sticky-sidebar {
            position: relative !important;
            top: auto !important;
          }
        }
        
        @media (max-width: 768px) {
          .property-layout {
            grid-template-columns: 1fr !important;
            gap: 2rem !important;
          }
          
          .sticky-sidebar {
            position: relative !important;
            top: auto !important;
          }
          
          /* Hide desktop gallery on mobile */
          .desktop-gallery {
            display: none !important;
          }
          
          /* Show mobile gallery on mobile */
          .mobile-gallery {
            display: block !important;
          }
          
          .image-grid {
            grid-template-columns: 1fr !important;
            height: 300px !important;
          }
        }
        
        @media (min-width: 769px) and (max-width: 1200px) {
          .desktop-gallery {
            height: 450px !important;
          }
        }
        
        @media (min-width: 1201px) {
          .desktop-gallery {
            height: 500px !important;
          }
        }
      `}</style>
    </div>
  )
}