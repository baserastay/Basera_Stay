'use client'

import { Estimate, EstimateList, HostDeal, RateCard, RateLine } from '@/app/components/RateCard'
import { guestChoices, hasPricing } from '@/lib/pricing'
import { isHotelStay } from '@/lib/urls'
import { closedNights, stayNights } from '@/app/components/PropertyGallery'
import PropertyPicker from '../components/PropertyPicker'
import { stayKind, stayTypesOf } from '@/lib/propertyTypes'
import { useToday } from '@/lib/useToday'
import { addDays, outdated, stayProblems } from '@/lib/stayDates'
import { cleanEmail } from '@/lib/email'
import { saveEnquiry, sendEnquiryEmail, validPhone, latestDate } from '@/lib/saveEnquiry'
import { guestsLow, maxGuestsOf } from '@/lib/guestOptions'
import { useGuestText } from '@/lib/guestText'
import React, { useState, useRef } from 'react'
import Link from 'next/link'
import Navigation from '@/app/components/Navigation'
import Footer from '@/app/components/Footer'
import ScrollToTopButton from '@/app/components/ScrollToTopButton'
import { useContent } from '@/lib/useContent'
import { phoneLinks, usePrimaryContact, useContactPageTexts } from '@/lib/contactInfo'
import { useDialog } from '@/app/components/useDialog'
import HeroBackdrop from '@/app/components/HeroBackdrop'
import { useT } from '@/lib/texts'

// Success Modal Component
function SuccessModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const contact = useContent()?.contact
  // Numbers come from Admin → "Send Us a Message"; rows without a usable number are skipped,
  // and the main number is shown when the list is empty.
  const primary = usePrimaryContact()
  const rows = (contact?.phones ?? []).map(phoneLinks).filter(r => r.display)
  const phoneNumbers = rows.length ? rows : [primary]

  // dialog behaviour: page scroll locked, focus moved in / restored, Tab kept inside, Escape closes
  const t = useT()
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
          aria-label={t('contact.modalCloseLabel')}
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
          onTouchStart={(e) => {
            e.currentTarget.style.backgroundColor = '#f3f4f6'
            e.currentTarget.style.color = '#1f2937'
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
            background: '#5a7d5a',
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
          fontWeight: '700',
          color: '#1a202c',
          marginBottom: '0.25rem'
        }}>
          {contact?.successTitle ?? 'Message Sent Successfully!'}
        </h2>
        <p style={{
          textAlign: 'center',
          color: '#4a5568',
          fontSize: '0.9rem',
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
        }} className="phone-numbers-container">
          {phoneNumbers.map((phone, index) => (
            <div key={index} style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.75rem',
              background: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #e5e7eb',
              flexWrap: 'wrap'
            }} className="phone-number-item">
              <div style={{
                width: '35px',
                height: '35px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #25D366 0%, #20BA5A 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1rem',
                flexShrink: 0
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
                onTouchStart={(e) => {
                  e.currentTarget.style.transform = 'scale(0.95)'
                }}
                onTouchEnd={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <span aria-hidden="true" style={{ marginRight: '0.4rem', fontSize: '0.95rem' }}>💬</span>
                {t('contact.modalWhatsapp')}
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
            background: '#5a7d5a',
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
            e.currentTarget.style.boxShadow = '0 8px 20px rgba(90, 125, 90, 0.4)'
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.transform = 'translateY(0)'
            e.currentTarget.style.boxShadow = 'none'
          }}
        >
          {t('contact.modalClose')}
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
        
        @media (max-width: 768px) {
          div[style*="maxWidth: 500px"] {
            max-width: 90% !important;
            max-height: 85vh !important;
          }
          
          div[style*="padding: 1.75rem"] {
            padding: 1.25rem 1.25rem 1.25rem 1.25rem !important;
          }
          
          div[class*="phone-numbers-container"] {
            gap: 0.75rem !important;
          }
          
          div[class*="phone-number-item"] {
            padding: 0.875rem !important;
            gap: 0.75rem !important;
          }
          
          h2 {
            font-size: 1.5rem !important;
          }
          
          p {
            font-size: 0.9rem !important;
          }
          
          button {
            padding: 0.75rem 1rem !important;
            font-size: 0.95rem !important;
          }
          
          a {
            padding: 0.5rem 1rem !important;
            font-size: 0.85rem !important;
          }
          
          span {
            margin-right: 0.4rem !important;
            font-size: 1rem !important;
          }
        }
        
        @media (max-width: 480px) {
          div[style*="maxWidth: 500px"] {
            max-width: 92% !important;
            max-height: 88vh !important;
          }
          
          div[style*="padding: 1.75rem"] {
            padding: 1rem 0.875rem 1rem 0.875rem !important;
          }
          
          div[class*="phone-number-item"] {
            flex-direction: column !important;
            align-items: stretch !important;
            padding: 1rem !important;
          }
          
          div[class*="phone-number-item"] > div:first-child {
            width: 35px !important;
            height: 35px !important;
            align-self: flex-start !important;
          }
          
          div[class*="phone-number-item"] > div:nth-child(2) {
            margin: 0.5rem 0 !important;
          }
          
          div[class*="phone-number-item"] > a {
            width: 100% !important;
            padding: 0.75rem 1rem !important;
            justify-content: center !important;
          }
          
          h2 {
            font-size: 1.25rem !important;
          }
          
          h2:first-of-type {
            padding-top: 2rem !important;
          }
          
          p {
            font-size: 0.85rem !important;
            line-height: 1.5 !important;
          }
          
          button {
            padding: 0.7rem 1rem !important;
            font-size: 0.9rem !important;
          }
          
          a {
            font-size: 0.8rem !important;
          }
        }
        
        @media (max-width: 360px) {
          div[style*="maxWidth: 500px"] {
            max-width: 95% !important;
            max-height: 90vh !important;
          }
          
          div[style*="padding: 1.75rem"] {
            padding: 0.875rem 0.75rem 0.875rem 0.75rem !important;
          }
          
          div {
            padding: 1rem !important;
          }
          
          button[style*="position: absolute"] {
            top: 0.5rem !important;
            right: 0.5rem !important;
            width: 28px !important;
            height: 28px !important;
            font-size: 1.3rem !important;
          }
          
          h2 {
            font-size: 1.1rem !important;
            padding-top: 1.5rem !important;
          }
          
          p {
            font-size: 0.8rem !important;
          }
          
          button {
            padding: 0.65rem 0.9rem !important;
            font-size: 0.85rem !important;
          }
        }
      `}</style>
    </div>
  )
}

// FAQ Item Component
function FAQItem({ question, answer }: { question: string; answer: string }) {
  const [isHovered, setIsHovered] = useState(false)

  return (
    <div style={{
      background: 'white',
      borderRadius: '16px',
      border: '1px solid rgba(0, 0, 0, 0.05)',
      overflow: 'hidden',
      transition: 'all 0.3s ease',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)'
    }}
    onMouseEnter={() => setIsHovered(true)}
    onMouseLeave={() => setIsHovered(false)}>
      <div style={{
        width: '100%',
        padding: '1.5rem',
        background: isHovered 
          ? 'linear-gradient(135deg, #f5f5f5 0%, #eeeeee 100%)' 
          : 'linear-gradient(135deg, #fafafa 0%, #f5f5f5 100%)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        transition: 'all 0.3s ease',
        cursor: 'default'
      }}>
        <h3 style={{
          fontSize: '1.1rem',
                      color: '#000000',
          margin: 0,
          fontWeight: '600',
          textAlign: 'left',
          flex: 1
        }}>
          {question}
        </h3>
        <span style={{
          fontSize: '1.2rem',
                      color: '#000000',
          transition: 'transform 0.3s ease',
          transform: isHovered ? 'rotate(180deg)' : 'rotate(0deg)'
        }}>
          ▼
        </span>
      </div>
      <div style={{
        maxHeight: isHovered ? '200px' : '0',
        overflow: 'hidden',
        transition: 'max-height 0.3s ease, padding 0.3s ease',
        padding: isHovered ? '0 1.5rem 1.5rem' : '0 1.5rem 0',
        background: 'white',
        borderTop: isHovered ? '1px solid rgba(0, 0, 0, 0.05)' : 'none'
      }}>
        <p style={{
          margin: 0,
          color: '#4a4a4a',
          lineHeight: '1.6',
          fontSize: '1rem'
        }}>
          {answer}
        </p>
      </div>
    </div>
  )
}


const HERO_INTERESTS: Record<string, string> = { book: 'Book a stay', event: 'Event / Party', general: 'General inquiry', other: 'Other' }

export default function ContactPage() {
  // Live list from the admin panel (only properties visible on the website)
  const siteContent = useContent()
  const pageTexts = useContactPageTexts()
  const t = useT()
  const G = useGuestText()
  const properties = (siteContent?.properties ?? []).map(p => ({ id: p.id, title: p.cardTitle || p.title, location: p.cardLocation || p.location, price: p.cardPrice || p.price, image: p.coverImage || p.images?.[0] || '', kind: stayKind(p, siteContent?.stayTypes ?? null), maxGuests: maxGuestsOf(p.guests) }))
  const KINDS = stayTypesOf(siteContent?.stayTypes)
  const usedKinds = KINDS.list.filter(k => properties.some(p => p.kind === k.key))
  const bothKinds = KINDS.splitSections && usedKinds.length > 1
  const propertyTitle = (id: string) => properties.find(p => p.id === id)?.title ?? ''
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    property: '',
    numberOfGuests: '',
    checkInDate: '',
    checkOutDate: '',
    message: '',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitStatus, setSubmitStatus] = useState<'success' | 'error' | null>(null)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  // most guests the chosen property allows (null = no property chosen / no limit set)
  const maxGuests = properties.find(p => p.id === formData.property)?.maxGuests ?? null
  const chosen = siteContent?.properties?.find(p => p.id === formData.property) // for its prices
  // booked nights only warn, as on the property page: this is an enquiry
  const bookedClash = chosen && !stayProblems(formData.checkInDate, formData.checkOutDate).length ? closedNights(chosen, stayNights(formData.checkInDate, formData.checkOutDate)) : []
  /** no property chosen: the ones without a booked night in the chosen dates */
  const freeFor = () => {
    const list = siteContent?.properties ?? []
    if (stayProblems(formData.checkInDate, formData.checkOutDate).length) return list
    const nights = stayNights(formData.checkInDate, formData.checkOutDate), people = guestsLow(formData.numberOfGuests) ?? 0
    return list.filter(p => !closedNights(p, nights, people).length)
  }
  const [errors, setErrors] = useState({
    name: '',
    numberOfGuests: '',
    email: '',
    phone: '',
    checkInDate: '',
    checkOutDate: '',
  })
  const contactFormRef = useRef<HTMLDivElement>(null)
  const [heroQuick, setHeroQuick] = useState({ name: '', email: '', phone: '', inquiry: '' })
  // Admin → "Send Us a Message" texts and phone (the literals below are only fallbacks)
  const contactText = siteContent?.contact
  const primaryContact = usePrimaryContact()
  const submitting = useRef(false) // blocks a second submit before React re-renders the disabled button
  const today = useToday(), latest = addDays(today, 730) || undefined

  const handleHeroQuickChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    // phone: digits, spaces, dashes and a leading + (a pasted "+91 98765 43210" must survive)
    setHeroQuick((prev) => ({ ...prev, [name]: name === 'phone' ? value.replace(/[^\d+\s-]/g, '').slice(0, 16) : name === 'email' ? cleanEmail(value) : value }))
  }

  const [heroError, setHeroError] = useState('')
  const [heroSending, setHeroSending] = useState(false)
  const heroSubmitting = useRef(false)

  // Quick hero form: sends the enquiry straight away (admin panel + email; the API also pings WhatsApp)
  const handleHeroGetInTouch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (heroSubmitting.current) return
    const name = heroQuick.name.trim()
    const email = heroQuick.email.trim()
    const rawPhone = heroQuick.phone.trim()
    if (!name) return setHeroError(t('contact.heroErrName'))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setHeroError(t('contact.heroErrEmail'))
    const phone = rawPhone ? validPhone(rawPhone) : ''
    if (phone === null) return setHeroError(t('contact.heroErrPhone'))
    setHeroError('')
    heroSubmitting.current = true
    setHeroSending(true)
    const interest = HERO_INTERESTS[heroQuick.inquiry] || 'Not selected'
    const message = `Interested in: ${interest}`
    const [saved, emailed] = await Promise.all([
      saveEnquiry({ source: 'contact', name, email, phone: phone || undefined, message }),
      sendEnquiryEmail({ subject: 'New quick enquiry (Contact page)', name, email, phone: phone || 'Not given', interest }),
    ])
    if (saved || emailed) {
      setHeroQuick({ name: '', email: '', phone: '', inquiry: '' })
      setShowSuccessModal(true)
    } else {
      setHeroError(t('contact.heroErrSend'))
    }
    heroSubmitting.current = false
    setHeroSending(false)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const next = { ...formData, [e.target.name]: e.target.name === 'email' ? cleanEmail(e.target.value) : e.target.value }
    // switching to a smaller property: drop a guest choice it cannot take
    if (e.target.name === 'property' && G.limitError(next.numberOfGuests, properties.find(p => p.id === next.property)?.maxGuests ?? null)) next.numberOfGuests = ''
    const dates = e.target.name === 'checkInDate' || e.target.name === 'checkOutDate'
    // another check-in: a check-out that is not later any more is emptied, and the visitor is told
    const emptied = e.target.name === 'checkInDate' && outdated(next.checkInDate, next.checkOutDate)
    if (emptied) next.checkOutDate = ''
    setFormData(next)
    // Clear error when user starts typing
    if (dates || errors[e.target.name as keyof typeof errors]) {
      setErrors({ ...errors, [e.target.name]: '', ...(dates && { checkOutDate: emptied ? t('contact.errCheckOutBefore') : '' }) })
    }
  }

  const validateForm = () => {
    const newErrors = {
      name: '',
      numberOfGuests: '',
      email: '',
      phone: '',
      checkInDate: '',
      checkOutDate: '',
    }

    // Validate name
    if (!formData.name.trim()) {
      newErrors.name = t('contact.errNameRequired')
    }

    // Validate email
    if (!formData.email.trim()) {
      newErrors.email = t('contact.errEmailRequired')
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = t('contact.errEmailInvalid')
    }

    // Validate phone (must be exactly 10 digits)
    if (!formData.phone.trim()) {
      newErrors.phone = t('contact.errPhoneRequired')
    } else if (!validPhone(formData.phone)) {
      // spaces, dashes and a +91 / 0 prefix are fine — the number itself must be 10 digits
      newErrors.phone = t('contact.errPhoneInvalid')
    }

    // Not more people than the chosen property allows
    newErrors.numberOfGuests = G.limitError(formData.numberOfGuests, maxGuests)

    // Validate the stay dates
    for (const { field, code } of stayProblems(formData.checkInDate, formData.checkOutDate, { from: today, to: latestDate() })) {
      const key = { missing: field === 'checkIn' ? 'errCheckInRequired' : 'errCheckOutRequired', invalid: 'errDateInvalid', past: 'errCheckInPast', far: 'errTooFarAhead', same: 'errSameDay', order: 'errCheckOutBefore', long: 'errTooLong' }[code]
      newErrors[field === 'checkIn' ? 'checkInDate' : 'checkOutDate'] = t(`contact.${key}`)
    }

    setErrors(newErrors)
    // take the visitor to the first field that needs fixing
    const firstInvalid = (['name', 'phone', 'email', 'numberOfGuests', 'checkInDate', 'checkOutDate'] as const).find(k => newErrors[k])
    if (firstInvalid) {
      const el = document.getElementById(`contact-${firstInvalid}`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus({ preventScroll: true })
    }
    return !firstInvalid
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting.current) return // already sending: ignore double clicks / Enter

    if (!validateForm()) {
      return
    }

    submitting.current = true
    setIsSubmitting(true)
    setSubmitStatus(null)

    const phone = validPhone(formData.phone) ?? formData.phone.trim()
    const name = formData.name.trim()
    const email = formData.email.trim()

    // The enquiry is stored in the admin panel AND emailed (web3forms), both at once.
    // It counts as sent when at least one of the two worked; the error shows only if both failed.
    const [saved, emailed] = await Promise.all([
      saveEnquiry({ source: 'contact', name, phone, email, propertyId: formData.property || undefined, propertyTitle: propertyTitle(formData.property) || undefined, guests: formData.numberOfGuests, checkIn: formData.checkInDate, checkOut: formData.checkOutDate, message: formData.message }),
      sendEnquiryEmail({
        subject: 'New booking enquiry (Contact page)',
        name, email, phone,
        property: propertyTitle(formData.property) || 'Not selected',
        numberOfGuests: formData.numberOfGuests,
        checkInDate: formData.checkInDate,
        checkOutDate: formData.checkOutDate,
        message: formData.message || 'No additional message',
      }),
    ])

    if (saved || emailed) {
      setSubmitStatus('success')
      setShowSuccessModal(true)
      setFormData({ 
        name: '', 
        email: '', 
        phone: '', 
        property: '',
        numberOfGuests: '', 
        checkInDate: '', 
        checkOutDate: '', 
        message: '' 
      })
      setErrors({
        name: '', numberOfGuests: '',
        email: '',
        phone: '',
        checkInDate: '',
        checkOutDate: '',
      })
    } else {
      console.error('Enquiry could not be saved or emailed')
      setSubmitStatus('error')
    }
    submitting.current = false
    setIsSubmitting(false)
  }

  return (
    <div style={{ 
      minHeight: '100vh', 
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      backgroundColor: '#f5f1eb'
    }}>
      {/* Navigation */}
      <Navigation />

      {/* Hero Section - same size as Gallery page header */}
      <section className="contact-hero-section" style={{
        position: 'relative',
        minHeight: '42vh',
        width: '100%',
        overflow: 'visible',
        backgroundColor: '#1f3d2b'
      }}>
        <HeroBackdrop shade="forest" />
        <div className="contact-hero-container" style={{
          position: 'relative',
          paddingTop: '140px',
          paddingBottom: '100px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10,
          paddingLeft: '1rem',
          paddingRight: '1rem',
          height: '100%',
          minHeight: '42vh'
        }}>
          {/* Centered Text Content */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: '0 clamp(1rem, 3vw, 2rem)',
            gap: '0.5rem',
            width: '100%',
            maxWidth: '100%'
          }}>
            <h1 style={{
              fontSize: 'clamp(2.75rem, 7vw, 4.5rem)',
              fontWeight: '200',
              color: 'white',
              margin: '0 0 0.5rem 0',
              fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
              lineHeight: '1.1',
              letterSpacing: '0.04em',
              textShadow: '0 4px 20px rgba(0, 0, 0, 0.2)'
            }}>
              {t('contact.heroTitle')}
              {t('contact.h1Sub').trim() && <span style={{ display: 'block', marginTop: '0.5rem', fontSize: 'clamp(0.95rem, 1.8vw, 1.35rem)', fontWeight: 400, letterSpacing: '0.04em', lineHeight: 1.3, opacity: 0.95 }}>{t('contact.h1Sub')}</span>}
            </h1>
            <Link
              href="/farmhouses-in-gurgaon"
              style={{
                fontSize: 'clamp(0.8125rem, 1.5vw, 0.9375rem)',
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                fontWeight: '200',
                color: 'white',
                textDecoration: 'none',
                padding: '0.4rem 1rem',
                borderRadius: '9999px',
                border: '1.5px solid white',
                background: 'transparent',
                transition: 'all 0.3s ease',
                display: 'inline-block',
                textAlign: 'center',
                minWidth: 'auto',
                marginTop: '0.5rem',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.15)',
                backdropFilter: 'blur(10px)'
              }}
              onMouseOver={(e) => {
                const target = e.target as HTMLAnchorElement
                target.style.background = 'white'
                target.style.border = '2px solid white'
                target.style.color = '#5a7d5a'
                target.style.transform = 'translateY(-2px) scale(1.02)'
                target.style.boxShadow = '0 6px 25px rgba(255, 255, 255, 0.3)'
              }}
              onMouseOut={(e) => {
                const target = e.target as HTMLAnchorElement
                target.style.background = 'transparent'
                target.style.border = '2px solid white'
                target.style.color = 'white'
                target.style.transform = 'translateY(0) scale(1)'
                target.style.boxShadow = '0 4px 15px rgba(0, 0, 0, 0.15)'
              }}
              onTouchStart={(e) => {
                const target = e.currentTarget
                target.style.background = 'rgba(255, 255, 255, 0.2)'
                target.style.transform = 'scale(0.98)'
              }}
              onTouchEnd={(e) => {
                const target = e.currentTarget
                target.style.background = 'transparent'
                target.style.transform = 'scale(1)'
              }}
            >
              {t('contact.heroButton')}
            </Link>

            {/* Contact hero form bar - same style as Gallery search bar, contact-related fields */}
            <div className="contact-hero-form-container">
              <form onSubmit={handleHeroGetInTouch} className="contact-hero-form">
                <div className="contact-hero-form-field">
                  <label className="contact-hero-form-label" htmlFor="hero-name">
                    {t('contact.heroNameLabel')} <span className="required">*</span>
                  </label>
                  <div className="contact-hero-input-wrapper">
                    <input
                      id="hero-name"
                      type="text"
                      name="name"
                      value={heroQuick.name}
                      onChange={handleHeroQuickChange}
                      placeholder={t('contact.heroNamePlaceholder')}
                      className="contact-hero-form-input"
                    />
                    <span className="contact-hero-input-icon" aria-hidden="true">👤</span>
                  </div>
                </div>
                <div className="contact-hero-form-field">
                  <label className="contact-hero-form-label" htmlFor="hero-email">
                    {t('contact.heroEmailLabel')} <span className="required">*</span>
                  </label>
                  <div className="contact-hero-input-wrapper">
                    <input
                      id="hero-email"
                      type="email"
                      name="email"
                      value={heroQuick.email}
                      onChange={handleHeroQuickChange}
                      placeholder={t('contact.heroEmailPlaceholder')}
                      className="contact-hero-form-input"
                    />
                    <span className="contact-hero-input-icon" aria-hidden="true">✉️</span>
                  </div>
                </div>
                <div className="contact-hero-form-field">
                  <label className="contact-hero-form-label" htmlFor="hero-phone">
                    {t('contact.heroPhoneLabel')}
                  </label>
                  <div className="contact-hero-input-wrapper">
                    <input
                      id="hero-phone"
                      type="tel"
                      name="phone"
                      inputMode="tel"
                      autoComplete="tel"
                      maxLength={16}
                      value={heroQuick.phone}
                      onChange={handleHeroQuickChange}
                      placeholder={t('contact.heroPhonePlaceholder')}
                      className="contact-hero-form-input"
                    />
                    <span className="contact-hero-input-icon" aria-hidden="true">📞</span>
                  </div>
                </div>
                <div className="contact-hero-form-field">
                  <label className="contact-hero-form-label" htmlFor="hero-inquiry">
                    {t('contact.heroInterestLabel')}
                  </label>
                  <div className="contact-hero-input-wrapper">
                    <select
                      id="hero-inquiry"
                      name="inquiry"
                      value={heroQuick.inquiry}
                      onChange={handleHeroQuickChange}
                      className="contact-hero-form-input contact-hero-form-select"
                    >
                      <option value="">{t('contact.heroInterestSelect')}</option>
                      <option value="book">{t('contact.heroInterestBook')}</option>
                      <option value="event">{t('contact.heroInterestEvent')}</option>
                      <option value="general">{t('contact.heroInterestGeneral')}</option>
                      <option value="other">{t('contact.heroInterestOther')}</option>
                    </select>
                    <span className="contact-hero-input-icon contact-hero-chevron" aria-hidden="true">▼</span>
                  </div>
                </div>
                <button type="submit" className="contact-hero-form-button" disabled={heroSending}>
                  {heroSending ? t('contact.heroSending') : t('contact.heroSubmit')}
                </button>
                {heroError && <p role="alert" style={{ width: '100%', color: '#ffd2d2', margin: '0.5rem 0 0', fontSize: '0.9rem' }}>{heroError}</p>}
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Success Modal */}
      <SuccessModal 
        isOpen={showSuccessModal} 
        onClose={() => setShowSuccessModal(false)} 
      />

      {/* Why Booking.com Section - warm cream to match footer */}
      <section className="why-booking-section" style={{
        padding: '4rem 0',
        paddingTop: '6rem',
        background: '#f5f1eb'
      }}>
        <div style={{
          maxWidth: '1400px',
          margin: '0 auto',
          padding: '0 1rem'
        }}>
          <h2 style={{
            fontSize: 'clamp(2rem, 5vw, 3rem)',
            color: '#000000',
            marginBottom: '3rem',
            fontWeight: '700',
            textAlign: 'left'
          }}>
            {t('contact.whyTitle')}
          </h2>
          
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
            gap: '1.5rem',
            maxWidth: '1200px'
          }}>
            {/* Card 1: Book now, pay at property */}
            <div style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '2rem',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
              border: '1px solid rgba(0, 0, 0, 0.06)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-5px)';
              e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.05)';
            }}>
              <div style={{
                fontSize: '3rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '80px'
              }}>
                💵
              </div>
              <h3 style={{
                fontSize: '1.1rem',
                color: '#000000',
                marginBottom: '0.75rem',
                fontWeight: '700',
                margin: '0 0 0.75rem 0'
              }}>
                {t('contact.why1Title')}
              </h3>
              <p style={{
                fontSize: '0.95rem',
                color: '#000000',
                lineHeight: '1.5',
                margin: 0
              }}>
                {t('contact.why1Text')}
              </p>
            </div>

            {/* Card 2: Reviews */}
            <div style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '2rem',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
              border: '1px solid rgba(0, 0, 0, 0.06)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-5px)';
              e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.05)';
            }}>
              <div style={{
                fontSize: '3rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '80px'
              }}>
                🏡
              </div>
              <h3 style={{
                fontSize: '1.1rem',
                color: '#000000',
                marginBottom: '0.75rem',
                fontWeight: '700',
                margin: '0 0 0.75rem 0'
              }}>
                {t('contact.why2Title')}
              </h3>
              <p style={{
                fontSize: '0.95rem',
                color: '#000000',
                lineHeight: '1.5',
                margin: 0
              }}>
                {t('contact.why2Text')}
              </p>
            </div>

            {/* Card 3: Properties worldwide */}
            <div style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '2rem',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
              border: '1px solid rgba(0, 0, 0, 0.06)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-5px)';
              e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.05)';
            }}>
              <div style={{
                fontSize: '3rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '80px'
              }}>
                 🇮🇳
              </div>
              <h3 style={{
                fontSize: '1.1rem',
                color: '#000000',
                marginBottom: '0.75rem',
                fontWeight: '700',
                margin: '0 0 0.75rem 0'
              }}>
                {t('contact.why3Title')}
              </h3>
              <p style={{
                fontSize: '0.95rem',
                color: '#000000',
                lineHeight: '1.5',
                margin: 0
              }}>
                {t('contact.why3Text')}
              </p>
            </div>

            {/* Card 4: Customer service */}
            <div style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '2rem',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
              border: '1px solid rgba(0, 0, 0, 0.06)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.transform = 'translateY(-5px)';
              e.currentTarget.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.05)';
            }}>
              <div style={{
                fontSize: '3rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '80px'
              }}>
                🎧
              </div>
              <h3 style={{
                fontSize: '1.1rem',
                color: '#000000',
                marginBottom: '0.75rem',
                fontWeight: '700',
                margin: '0 0 0.75rem 0'
              }}>
                {t('contact.why4Title')}
              </h3>
              <p style={{
                fontSize: '0.95rem',
                color: '#000000',
                lineHeight: '1.5',
                margin: 0
              }}>
                {t('contact.why4Text')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Contact Form Section - warm cream to match footer */}
      <section id="contact-form" ref={contactFormRef} style={{
        padding: '4rem 0',
        background: '#f5f1eb'
      }}>
        <div style={{
          maxWidth: '1000px',
          margin: '0 auto',
          padding: '0 1rem'
        }}>
          <div style={{
            textAlign: 'center',
            marginBottom: '3rem'
          }}>
            <h2 style={{
              fontSize: 'clamp(2rem, 5vw, 3rem)',
              color: '#1a202c',
              marginBottom: '1rem',
              fontWeight: '700'
            }}>
              {contactText?.formTitle ?? 'Send us a Message'}
            </h2>
            <div style={{
              width: '80px',
              height: '4px',
              background: '#5a7d5a',
              borderRadius: '2px',
              margin: '0 auto 1.5rem'
            }}></div>
            <p style={{
              fontSize: '1.1rem',
              color: '#4a5568',
              maxWidth: '600px',
              margin: '0 auto',
              lineHeight: '1.6'
            }}>
              {contactText?.formSubtitle ?? "Have questions or want to book your stay ? Fill out the form below and we'll get back to you within 2-4 hours."}
            </p>
          </div>

          <div className="contact-form-card" style={{
            background: '#ffffff',
            borderRadius: '16px',
            padding: '3rem',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.1)',
            border: '1px solid rgba(0, 0, 0, 0.05)'
          }}>
            {submitStatus === 'success' && (
              <div role="status" style={{
                background: '#d4edda',
                color: '#155724',
                padding: '1rem 1.5rem',
                borderRadius: '8px',
                marginBottom: '2rem',
                border: '1px solid #c3e6cb'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    background: '#28a745',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.9rem',
                    color: 'white',
                    fontWeight: 'bold'
                  }}>✓</div>
                  <div>
                    <h4 style={{ margin: '0 0 0.25rem 0', fontSize: '1rem', fontWeight: '600' }}>{contactText?.successTitle ?? 'Message Sent Successfully!'}</h4>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>{contactText?.successMessage ?? "Thank you! We'll get back to you soon."}</p>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="contact-main-form" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1.5rem' }}>
                <div>
                  <label htmlFor="contact-name" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formNameLabel')}</label>
                  <input
                    id="contact-name"
                    autoComplete="name"
                    name="name"
                    aria-required="true"
                    aria-invalid={!!errors.name}
                    aria-describedby={errors.name ? 'contact-name-error' : undefined}
                    type="text"
                    value={formData.name}
                    onChange={handleChange}
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: errors.name ? '2px solid #ef4444' : '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      if (errors.name) {
                        e.target.style.borderColor = '#ef4444';
                        e.target.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.1)';
                      } else {
                        e.target.style.borderColor = '#e5e7eb';
                        e.target.style.boxShadow = 'none';
                      }
                    }}
                    placeholder={t('contact.formNamePlaceholder')}
                  />
                  {errors.name && (
                    <div id="contact-name-error" role="alert" style={{
                      color: '#dc2626',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem'
                    }}>{errors.name}</div>
                  )}
                </div>
                
                <div>
                  <label htmlFor="contact-phone" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formPhoneLabel')}</label>
                  <input
                    id="contact-phone"
                    name="phone"
                    aria-required="true"
                    aria-invalid={!!errors.phone}
                    aria-describedby={errors.phone ? 'contact-phone-error' : undefined}
                    type="tel"
                    value={formData.phone}
                    onChange={handleChange}
                    maxLength={16}
                    inputMode="tel"
                    autoComplete="tel"
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: errors.phone ? '2px solid #ef4444' : '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      if (errors.phone) {
                        e.target.style.borderColor = '#ef4444';
                        e.target.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.1)';
                      } else {
                        e.target.style.borderColor = '#e5e7eb';
                        e.target.style.boxShadow = 'none';
                      }
                    }}
                    placeholder={t('contact.formPhonePlaceholder')}
                  />
                  {errors.phone && (
                    <div id="contact-phone-error" role="alert" style={{
                      color: '#dc2626',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem'
                    }}>{errors.phone}</div>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1.5rem' }}>
                <div>
                  <label htmlFor="contact-email" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formEmailLabel')}</label>
                  <input
                    id="contact-email"
                    autoComplete="email"
                    name="email"
                    aria-required="true"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? 'contact-email-error' : undefined}
                    type="email"
                    value={formData.email}
                    onChange={handleChange}
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: errors.email ? '2px solid #ef4444' : '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      if (errors.email) {
                        e.target.style.borderColor = '#ef4444';
                        e.target.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.1)';
                      } else {
                        e.target.style.borderColor = '#e5e7eb';
                        e.target.style.boxShadow = 'none';
                      }
                    }}
                    placeholder={t('contact.formEmailPlaceholder')}
                  />
                  {errors.email && (
                    <div id="contact-email-error" role="alert" style={{
                      color: '#dc2626',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem'
                    }}>{errors.email}</div>
                  )}
                </div>

                <div>
                  <label htmlFor="contact-numberOfGuests" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formGuestsLabel')}</label>
                  <select
                    id="contact-numberOfGuests"
                    name="numberOfGuests"
                    value={formData.numberOfGuests}
                    onChange={handleChange}
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff',
                      cursor: 'pointer'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      e.target.style.borderColor = '#e5e7eb';
                      e.target.style.boxShadow = 'none';
                    }}
                  >
                    <option value="">{t('contact.formGuestsSelect')}</option>
                    {guestChoices(G.optionsFor(maxGuests), chosen, maxGuests, formData.numberOfGuests).map(g => <option key={g} value={g}>{G.label(g)}</option>)}
                  </select>
                  {maxGuests && !errors.numberOfGuests && <div style={{ color: '#6b7280', fontSize: '0.8rem', marginTop: '0.4rem', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', textTransform: 'none', letterSpacing: 'normal', fontWeight: 400 }}>{t('contact.formGuestsMax', { count: maxGuests })}</div>}
                  {errors.numberOfGuests && (
                    <div id="contact-numberOfGuests-error" role="alert" style={{ color: '#dc2626', fontSize: '0.875rem', marginTop: '0.5rem' }}>{errors.numberOfGuests}</div>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1.5rem' }}>
                <div>
                  <label htmlFor="contact-property" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formPropertyLabel')}</label>
                  <PropertyPicker id="contact-property" value={formData.property} placeholder={t('contact.formPropertySelect')}
                    invalid={!!(errors as Record<string, string>).property}
                    onChange={v => handleChange({ target: { name: 'property', value: v } } as React.ChangeEvent<HTMLSelectElement>)}
                    options={properties.map(p => ({ id: p.id, title: p.title, kind: p.kind, location: p.location, price: p.price, image: p.image }))}
                    groups={bothKinds ? usedKinds.map(K => ({ key: K.key, label: K.label, icon: K.icon, color: K.color, soft: K.soft })) : undefined} />
                </div>
              </div>

              {/* Date Fields */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1.5rem' }}>
                <div>
                  <label htmlFor="contact-checkInDate" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formCheckInLabel')}</label>
                  <input
                    id="contact-checkInDate"
                    name="checkInDate"
                    aria-required="true"
                    aria-invalid={!!errors.checkInDate}
                    aria-describedby={errors.checkInDate ? 'contact-checkInDate-error' : undefined}
                    type="date"
                    value={formData.checkInDate}
                    onChange={handleChange}
                    min={today || undefined}
                    max={latest}
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: errors.checkInDate ? '2px solid #ef4444' : '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      if (errors.checkInDate) {
                        e.target.style.borderColor = '#ef4444';
                        e.target.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.1)';
                      } else {
                        e.target.style.borderColor = '#e5e7eb';
                        e.target.style.boxShadow = 'none';
                      }
                    }}
                  />
                  {errors.checkInDate && (
                    <div id="contact-checkInDate-error" role="alert" style={{
                      color: '#dc2626',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem'
                    }}>{errors.checkInDate}</div>
                  )}
                </div>

                <div>
                  <label htmlFor="contact-checkOutDate" style={{
                    display: 'block',
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#374151',
                    marginBottom: '0.5rem'
                  }}>{t('contact.formCheckOutLabel')}</label>
                  <input
                    id="contact-checkOutDate"
                    name="checkOutDate"
                    aria-required="true"
                    aria-invalid={!!errors.checkOutDate}
                    aria-describedby={errors.checkOutDate ? 'contact-checkOutDate-error' : undefined}
                    type="date"
                    value={formData.checkOutDate}
                    onChange={handleChange}
                    min={addDays(formData.checkInDate, 1) || addDays(today, 1) || undefined}
                    max={latest}
                    style={{
                      width: '100%',
                      padding: '1rem',
                      border: errors.checkOutDate ? '2px solid #ef4444' : '2px solid #e5e7eb',
                      borderRadius: '8px',
                      fontSize: '1rem',
                      transition: 'all 0.3s ease',
                      background: '#ffffff'
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = '#5a7d5a';
                      e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                    }}
                    onBlur={(e) => {
                      if (errors.checkOutDate) {
                        e.target.style.borderColor = '#ef4444';
                        e.target.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.1)';
                      } else {
                        e.target.style.borderColor = '#e5e7eb';
                        e.target.style.boxShadow = 'none';
                      }
                    }}
                  />
                  {errors.checkOutDate && (
                    <div id="contact-checkOutDate-error" role="alert" style={{
                      color: '#dc2626',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem'
                    }}>{errors.checkOutDate}</div>
                  )}
                </div>
              </div>

              {bookedClash.length > 0 && (
                <div role="status" style={{ color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px', padding: '0.5rem 0.75rem', fontSize: '0.875rem' }}>
                  {t('property.bookedWarning', { dates: bookedClash.slice(0, 4).map(k => new Date(k + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })).join(', ') + (bookedClash.length > 4 ? t('property.bookedMore', { n: bookedClash.length - 4 }) : '') })}
                </div>
              )}
              {!chosen && !errors.checkInDate && !errors.checkOutDate && (siteContent?.properties ?? []).some(hasPricing) && <EstimateList list={freeFor()} checkIn={formData.checkInDate} checkOut={formData.checkOutDate} guests={formData.numberOfGuests}
                onPick={id => setFormData(f => ({ ...f, property: id }))} />}
              {chosen && !errors.checkInDate && !errors.checkOutDate && <Estimate hint p={chosen} checkIn={formData.checkInDate} checkOut={formData.checkOutDate} guests={formData.numberOfGuests} />}
              {/* the prices of the chosen property, as on its page. Hotel: its room categories */}
              {chosen && hasPricing(chosen) && (isHotelStay(chosen) ? <div><RateLine p={chosen} /><HostDeal p={chosen} /></div> : <RateCard key={chosen.id} inForm p={chosen} guests={formData.numberOfGuests} />)}

              <div>
                <label htmlFor="contact-message" style={{
                  display: 'block',
                  fontSize: '0.9rem',
                  fontWeight: '600',
                  color: '#374151',
                  marginBottom: '0.5rem'
                }}>{t('contact.formMessageLabel')}</label>
                <textarea
                  id="contact-message"
                  name="message"
                  rows={5}
                  value={formData.message}
                  onChange={handleChange}
                  style={{
                    width: '100%',
                    padding: '1rem',
                    border: '2px solid #e5e7eb',
                    borderRadius: '8px',
                    fontSize: '1rem',
                    transition: 'all 0.3s ease',
                    resize: 'vertical',
                    background: '#ffffff',
                    lineHeight: '1.5'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#5a7d5a';
                    e.target.style.boxShadow = '0 0 0 3px rgba(90, 125, 90, 0.15)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = '#e5e7eb';
                    e.target.style.boxShadow = 'none';
                  }}
                  placeholder={t('contact.formMessagePlaceholder')}
                />
              </div>

              {submitStatus === 'error' && (
                <div role="alert" style={{
                  color: '#dc2626',
                  fontSize: '0.875rem',
                  lineHeight: '1.5',
                  textAlign: 'center'
                }}>
                  {t('contact.formErrorText')}{' '}
                  <a href={`tel:${primaryContact.tel}`} style={{ color: '#b91c1c', fontWeight: 600, whiteSpace: 'nowrap' }}>{primaryContact.display}</a>
                  {' '}{t('contact.formErrorOr')}{' '}
                  <a href={primaryContact.whatsapp} target="_blank" rel="noopener noreferrer" style={{ color: '#b91c1c', fontWeight: 600 }}>{t('contact.formErrorWhatsapp')}</a>.
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  background: isSubmitting 
                    ? '#a0aec0' 
                    : '#5a7d5a',
                  color: 'white',
                  padding: '1rem 2rem',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: '600',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  transition: 'all 0.3s ease',
                  boxShadow: isSubmitting 
                    ? '0 4px 15px rgba(160, 174, 192, 0.3)' 
                    : '0 4px 15px rgba(90, 125, 90, 0.25)',
                  border: 'none',
                  alignSelf: 'center',
                  minWidth: '200px'
                }}
                onMouseOver={(e) => {
                  if (!isSubmitting) {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 25px rgba(90, 125, 90, 0.35)';
                  }
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = isSubmitting 
                    ? '0 4px 15px rgba(160, 174, 192, 0.3)' 
                    : '0 4px 15px rgba(90, 125, 90, 0.25)';
                }}
              >
                {isSubmitting ? (
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem' }}>
                    <span style={{
                      width: '20px',
                      height: '20px',
                      border: '2px solid rgba(255, 255, 255, 0.3)',
                      borderTop: '2px solid #fff',
                      borderRadius: '50%',
                      animation: 'spin 1s linear infinite'
                    }}></span>
                    {t('contact.formSending')}
                  </span>
                ) : (
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem' }}>
                    <span aria-hidden="true" style={{ fontSize: '1.1rem' }}>📧</span>
                    {contactText?.buttonText ?? 'Send Message'}
                  </span>
                )}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      {/* <section style={{
        padding: '4rem 0',
        background: '#ffffff'
      }}>
        <div style={{
          maxWidth: '1000px',
          margin: '0 auto',
          padding: '0 1rem'
        }}>
          <h2 style={{
            fontSize: 'clamp(2rem, 5vw, 3rem)',
            color: '#000000',
            textAlign: 'center',
            marginBottom: '1rem',
            fontWeight: '700'
          }}>
            Frequently Asked Questions
          </h2>
          <div style={{
            width: '80px',
            height: '3px',
            background: 'linear-gradient(90deg, #000000 0%, #666666 100%)',
            borderRadius: '2px',
            margin: '0 auto 3rem'
          }}></div>
          
          <div style={{
            display: 'grid',
            gap: '1rem',
            maxWidth: '800px',
            margin: '0 auto'
          }}>
            {[
              {
                question: "What are the check-in and check-out times?",
                answer: "Check-in time is 1:00 PM and check-out time is 10:00 AM. Early check-in or late check-out may be available if there is no prior-day booking, with no additional charges."
              },
              {
  question: "Are there any restrictions at the property, such as loud music at night ?",
  answer: "No, there are no restrictions at our property. You can play loud music until 4 AM."
},
                 {
                question: "Is the property pet-friendly?",
                answer: "Yes, we welcome well-behaved pets at our farmhouse. Please inform us in advance."
              },
                            {
                question: "Is there parking available?",
                answer: "Yes, we provide free parking space for up to 6 vehicles inside the FarmHouse. Additional parking arrangements can be made upon request for larger groups."
              },
                 {
                question: "Is WiFi available throughout the property?",
                answer: "Yes, we provide complimentary WiFi throughout the farmhouse. The connection is reliable and suitable for both leisure and business needs."
              },
              {
                question: "What is the maximum number of guests allowed?",
                answer: "Our farmhouse has a sleeping capacity of up to 15 guests Comfortably. We provide all essentials, including blankets, bed sheets, and pillows. However, 40–50 guests can still enjoy their time at the farmhouse. Please contact us to discuss special arrangements and availability.."
              },
                     {
                question: "What amenities are included in the farmhouse?",
                answer: "Our farmhouse includes a swimming pool, bonfire, barbecue, fully equipped kitchen, air-conditioned rooms, Wi-Fi, parking, outdoor seating areas, and access to a beautiful garden. All basic amenities are provided for your comfort.."
              },
              {
                question: "Do you provide catering services?",
                answer: "We can arrange catering services for your events and celebrations. Please discuss your requirements with us in advance, and we'll help you plan the perfect menu."
              },
          
            ].map((faq, index) => (
              <FAQItem key={index} question={faq.question} answer={faq.answer} />
            ))}
          </div>
        </div>
      </section> */}

      {/* About Our Properties */}
      <section style={{ padding: '4rem 0 0', background: '#f5f1eb' }}>
        <div style={{ maxWidth: '1000px', margin: '0 auto', padding: '0 1rem' }}>
          <div className="about-props-card" style={{
            background: 'white',
            borderRadius: '16px',
            padding: 'clamp(1.5rem, 4vw, 2.75rem)',
            boxShadow: '0 4px 15px rgba(0, 0, 0, 0.08)',
            border: '1px solid rgba(0, 0, 0, 0.05)'
          }}>
            <div style={{ textAlign: 'center', maxWidth: '680px', margin: '0 auto' }}>
              <h2 style={{
                fontSize: 'clamp(1.6rem, 4vw, 2.25rem)',
                color: '#000000',
                fontWeight: '700',
                margin: 0
              }}>
                {pageTexts.aboutTitle}
              </h2>
              <div aria-hidden="true" style={{ width: 56, height: 3, background: '#1f6b3a', borderRadius: 2, margin: '0.85rem auto 1.25rem' }} />
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.85rem', textAlign: 'left' }}>
                {pageTexts.aboutParagraphs.map((para, i) => (
                  <li key={i} style={{
                    display: 'flex',
                    gap: '0.85rem',
                    alignItems: 'flex-start',
                    background: '#faf8f4',
                    border: '1px solid #ece4d6',
                    borderRadius: '12px',
                    padding: '1rem 1.1rem'
                  }}>
                    <span aria-hidden="true" style={{
                      flex: '0 0 auto',
                      width: 26, height: 26, marginTop: 1, borderRadius: '50%',
                      background: '#1f6b3a', color: 'white',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '0.85rem', fontWeight: 700
                    }}>✓</span>
                    <span style={{ fontSize: '1.02rem', color: '#374151', lineHeight: '1.65' }}>{para}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>


      <Footer />
      <ScrollToTopButton />

      {/* Simplified Animations and Responsive Design */}
      <style jsx>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        
        /* Prevent horizontal overflow */
        * {
          box-sizing: border-box;
        }
        
        body {
          overflow-x: hidden;
        }
        
        /* Contact hero form bar - same look as Gallery search bar */
        .contact-hero-form-container {
          position: absolute;
          bottom: -56px;
          left: 50%;
          transform: translateX(-50%);
          width: 90%;
          max-width: 1200px;
          z-index: 20;
          background: white;
          border-radius: 12px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
          padding: 12px 14px;
          margin: 0 auto;
        }

        .contact-hero-form {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
          gap: 12px;
          align-items: end;
        }

        .contact-hero-form-field {
          display: flex;
          flex-direction: column;
          width: 100%;
        }

        .contact-hero-form-label {
          font-size: 0.8125rem;
          font-weight: 600;
          color: #333;
          margin-bottom: 6px;
          display: block;
        }

        .contact-hero-form-label .required {
          color: #e74c3c;
        }

        .contact-hero-input-wrapper {
          position: relative;
          width: 100%;
        }

        .contact-hero-form-input {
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

        .contact-hero-form-input:focus {
          border-color: #FFB700;
          box-shadow: 0 0 0 3px rgba(255, 183, 0, 0.1);
        }

        /* keyboard focus ring (the outline is reset above for mouse use) */
        .contact-hero-form-input:focus-visible {
          outline: 2px solid #1f3d2b;
          outline-offset: 2px;
        }

        /* date fields and the message box use the page font (browsers default them to monospace) */
        .contact-main-form input,
        .contact-main-form select,
        .contact-main-form textarea,
        .contact-main-form button {
          font-family: inherit;
        }

        .contact-hero-input-icon {
          position: absolute;
          right: 14px;
          top: 50%;
          transform: translateY(-50%);
          pointer-events: none;
          font-size: 1.1rem;
          color: #666;
        }

        .contact-hero-input-icon.contact-hero-chevron {
          font-size: 0.75rem;
          color: #6b7280;
        }

        .contact-hero-form-select {
          cursor: pointer;
          appearance: none;
          padding-right: 40px;
        }

        .contact-hero-form-button {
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
          padding: 0 28px;
        }

        .contact-hero-form-button:hover {
          background-color: #166534;
        }

        @media (max-width: 900px) {
          .contact-hero-form {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
          .contact-hero-form-button {
            grid-column: 1 / -1;
            width: 100%;
          }
        }

        @media (max-width: 768px) {
          .contact-hero-container {
            padding-left: 0.75rem !important;
            padding-right: 0.75rem !important;
          }
          .contact-hero-form-container {
            position: relative !important;
            bottom: auto !important;
            left: auto !important;
            transform: none !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 20px 0 24px 0 !important;
            border-radius: 12px !important;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15) !important;
            border: 1px solid rgba(0, 0, 0, 0.08) !important;
            padding: 20px 14px !important;
          }

          .contact-hero-form {
            display: flex !important;
            flex-direction: column !important;
            gap: 14px !important;
            align-items: stretch !important;
          }

          .contact-hero-form-field {
            width: 100% !important;
          }

          .contact-hero-form-input {
            padding: 14px 40px 14px 14px !important;
            font-size: 16px !important;
            min-height: 48px !important;
          }

          .contact-hero-form-button {
            width: 100% !important;
            padding: 16px !important;
            font-size: 1rem !important;
            font-weight: 600 !important;
            min-height: 48px !important;
          }
        }

        @media (max-width: 480px) {
          .contact-hero-container {
            padding-left: 0.5rem !important;
            padding-right: 0.5rem !important;
          }
          .contact-hero-form-container {
            width: 100% !important;
            margin: 16px 0 20px 0 !important;
            padding: 16px 12px !important;
          }
        }

        /* Contact hero - match Gallery header size at all breakpoints */
        @media (max-width: 900px) {
          .contact-hero-section {
            min-height: 38vh !important;
          }
          .contact-hero-container {
            padding-top: 120px !important;
            padding-bottom: 80px !important;
          }
        }

        @media (max-width: 768px) {
          .contact-hero-section {
            min-height: auto !important;
            padding-bottom: 0 !important;
            overflow: visible !important;
          }
          .contact-hero-container {
            padding-top: 100px !important;
            padding-bottom: 0 !important;
            padding-left: 1.25rem !important;
            padding-right: 1.25rem !important;
            min-height: auto !important;
          }
          .contact-hero-container h1 {
            font-size: clamp(2rem, 6vw, 2.75rem) !important;
            font-weight: 200 !important;
            margin-bottom: 0.25rem !important;
          }
          .contact-hero-container a {
            font-size: clamp(0.875rem, 2.5vw, 1rem) !important;
          }
        }

        @media (max-width: 480px) {
          .contact-hero-container {
            padding-top: 88px !important;
            padding-bottom: 0 !important;
            padding-left: 1rem !important;
            padding-right: 1rem !important;
          }
          .contact-hero-container h1 {
            font-size: clamp(1.75rem, 5.5vw, 2.25rem) !important;
            font-weight: 200 !important;
          }
          .contact-hero-container a {
            font-size: clamp(0.8125rem, 2vw, 0.9375rem) !important;
          }
        }

        /* Rest of page responsive styles */
        @media (max-width: 1024px) {
          div[style*="gridTemplateColumns: 1fr 1fr"] {
            grid-template-columns: 1fr !important;
            gap: 2rem !important;
          }
          div[style*="height: 280px"] {
            height: 250px !important;
          }
          div[style*="maxWidth: 400px"] {
            max-width: 350px !important;
          }
        }
        
        @media (max-width: 768px) {
          .why-booking-section {
            padding-top: 2.5rem !important;
            padding-bottom: 2.5rem !important;
          }
          .why-booking-section h2 {
            margin-bottom: 2rem !important;
          }
          div[style*="gridTemplateColumns: 1fr 1fr"] {
            grid-template-columns: 1fr !important;
            gap: 2rem !important;
          }
          div[style*="height: 280px"] {
            height: 200px !important;
          }
          div[style*="height: 250px"] {
            height: 180px !important;
          }
          h2[style*="fontSize: clamp(2rem, 5vw, 3rem)"] {
            font-size: clamp(1.5rem, 4vw, 2.5rem) !important;
          }
          div[style*="maxWidth: 1000px"] {
            max-width: 100% !important;
            padding: 0 0.5rem !important;
          }
          div[style*="maxWidth: 900px"] {
            max-width: 100% !important;
            padding: 0 0.5rem !important;
          }
          div[style*="maxWidth: 800px"] {
            max-width: 100% !important;
            padding: 0 0.5rem !important;
          }
        }
        
        @media (max-width: 480px) {
          .why-booking-section {
            padding-top: 1.75rem !important;
            padding-bottom: 1.75rem !important;
          }
          .why-booking-section h2 {
            margin-bottom: 1.5rem !important;
          }
          div[style*="height: 280px"] {
            height: 150px !important;
          }
          div[style*="height: 250px"] {
            height: 130px !important;
          }
          h2[style*="fontSize: clamp(2rem, 5vw, 3rem)"] {
            font-size: clamp(1.25rem, 3vw, 2rem) !important;
          }
          div[style*="padding: 3rem"] {
            padding: 2rem !important;
          }
        }
        
        @media (max-width: 360px) {
          .contact-hero-container {
            padding-top: 88px !important;
            padding-left: 0.5rem !important;
            padding-right: 0.5rem !important;
          }
          .contact-hero-container h1 {
            font-size: clamp(1.5rem, 4vw, 2rem) !important;
            font-weight: 200 !important;
          }
          div[style*="gridTemplateColumns: repeat(auto-fit, minmax(280px, 1fr))"] {
            grid-template-columns: 1fr !important;
            gap: 1rem !important;
            padding: 0 0.5rem !important;
          }
        }
      `}</style>
    </div>
  )
}
