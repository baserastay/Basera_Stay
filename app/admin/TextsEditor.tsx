'use client'
// Admin → Website Texts. Every page is split into places ("Top menu", "Search bar"…). Each place has a small picture of
// that part of the website with numbered texts: click a text in the picture → its box; type in the box → the picture changes.
import { useRef, useState } from 'react'
import { GROUPS as ALL_GROUPS, HIDE } from '@/lib/texts/groups'
import { fill, type TextDef } from '@/lib/texts/registry'

const G = '#1f3d2b'
// not used on any page at the moment, so there is nothing to see when they are changed
const UNUSED = /^explore\.|^property\.alt/
const GROUPS = ALL_GROUPS.map(g => ({ ...g, items: g.items.filter(i => !UNUSED.test(i.key)) })).filter(g => g.items.length)
type Frame = 'nav' | 'phone' | 'footer' | 'banner' | 'google' | 'share' | 'page' | 'form' | 'errors' | 'card' | 'section' | 'popup' | 'calendar' | 'review'
/** keys: short names in the order they stand on the website; find: the texts are always on that page, so a link can jump to them */
type Place = { title: string; help: string; frame: Frame; keys: string; find?: boolean }
type Page = { icon: string; title: string; where: string; url?: string; places: Place[] }

const PAGES: Record<string, Page> = {
  site: { icon: '🧭', title: 'Menu & footer', where: 'On every page of the website.', url: '/', places: [
    { title: 'Top menu', help: 'The green bar at the top of every page.', frame: 'nav', find: true, keys: 'navFarmhouse navAirbnb navHotel navCall' },
    { title: 'Phone menu', help: 'Opens on a phone when the guest taps ☰.', frame: 'phone', keys: 'menuTitle menuHome menuFarmhouses menuContact menuCall menuWhatsapp' },
    { title: 'Footer', help: 'The last part of every page.', frame: 'footer', find: true, keys: 'footerQuickLinks footerHome footerFarmhouse footerAirbnb footerHotel footerContact footerGetInTouch footerWhatsapp footerCall footerInstagram footerAdmin' },
    { title: 'Home page: line under the big title', help: 'On the first photo of the home page.', frame: 'banner', find: true, keys: 'heroH1Sub' },
    { title: 'Page not found', help: 'Shown when a guest opens a wrong link.', frame: 'page', keys: 'notFoundTitle notFoundText notFoundStays notFoundHome notFoundContact' },
    { title: 'When the website has a problem', help: 'Shown only if a page fails to open.', frame: 'page', keys: 'errorTitle errorText errorRetry errorHome errorContact' },
    { title: 'Google result of the home page', help: 'What people read on Google before they open your website.', frame: 'google', keys: 'seoTitle seoDescription seoKeywords' },
    { title: 'Home page link shared on WhatsApp or Facebook', help: 'The small preview under a shared link.', frame: 'share', keys: 'seoOgTitle seoOgDescription' },
    { title: 'Home page link shared on X (Twitter)', help: 'The small preview under a shared link.', frame: 'share', keys: 'seoTwitterTitle seoTwitterDescription' },
  ] },
  gallery: { icon: '🏡', title: 'Property lists & cards', where: 'On the Farmhouses, Hotels and Airbnb pages. The cards are on the home page too.', url: '/farmhouses-in-gurgaon', places: [
    { title: 'Line under the big title', help: 'At the top of the list page.', frame: 'banner', find: true, keys: 'h1Sub' },
    { title: 'Search bar', help: 'Where guests choose dates and number of people.', frame: 'form', find: true, keys: 'checkInLabel datePlaceholder checkOutLabel guestsLabel guestsPlaceholder typeLabel typeAll searchButton' },
    { title: 'Property card', help: 'One box per property, with photo, price and button.', frame: 'card', keys: 'badgeAvailable badgeUnavailable badgeTooSmall wordBedroom wordBedrooms wordBathroom wordBathrooms wordBed wordBeds wordGuest wordGuests bookedPrefix bookedMore tooSmallNote ctaCheck ctaUnavailable ctaTooSmall callUs' },
    { title: 'Headings and tabs above the cards', help: 'The tabs show when you have more than one kind of property.', frame: 'section', keys: 'listTitle tabAll tabAllSuffix sectionCount sectionNoneFit' },
    { title: 'Result after a search', help: 'The line guests see after they press Search.', frame: 'section', keys: 'countAvailable countFit countForGroup noneFit noneAvailable noneAvailableGroup clearSearch wordNight wordNights wordProperty wordProperties' },
    { title: 'Mistakes in the search bar', help: 'Shown in red when a date or number is missing or wrong.', frame: 'errors', keys: 'errNothingChosen errNoCheckIn errNoCheckOut errInvalidDates errPastCheckIn errCheckOutOrder errTooFarAhead errTooLong' },
    { title: 'When there is no property to show', help: 'Shown only if the list is empty.', frame: 'page', keys: 'emptyTitle emptyBefore emptyWhatsapp emptyAfter' },
    { title: 'Full-screen photos', help: 'Under a photo that is opened large.', frame: 'section', keys: 'viewerLoading viewerHint' },
  ] },
  property: { icon: '🛏️', title: 'Property page', where: 'On the page of every farmhouse, Airbnb and hotel.', url: 'PROPERTY', places: [
    { title: 'Photos and small tags', help: 'At the top of the page, under the photos.', frame: 'card', keys: 'back viewPhotos morePhotos bedrooms bedroomOne bathrooms bathroomOne washroomOne beds bedOne poolTag guestsTag perNight' },
    { title: 'Headings on the page', help: 'The title above each part.', frame: 'section', find: true, keys: 'aboutTitle amenitiesTitle houseRulesTitle locationTitle faqTitle' },
    { title: 'Prices', help: 'Shown when a price is entered in Admin → Pricing.', frame: 'section', keys: 'rateTitle rateAll rateWeekday rateWeekend rateNight ratePerson rateIncluded rateExtra rateMin estimate estimateNote hostDeal hostDealText' },
    { title: 'Hotel rooms', help: 'Only on hotel pages: the room categories.', frame: 'section', keys: 'roomsTitle roomsNote roomsLeft roomsLeftOne roomPerNight roomSelected roomEnquire roomCalendarFor labelRoom roomPickHint' },
    { title: 'Calendar', help: 'Shows which dates are open and which are booked.', frame: 'calendar', keys: 'calTitle calMonths calWeekdays calAvailable calBooked calPast' },
    { title: 'Booking form', help: 'The form a guest fills to send an enquiry.', frame: 'form', keys: 'selectedBadge labelProperty labelName phName labelPhone phPhone labelEmail phEmail labelGuests selectGuests maxGuests labelCheckIn phDate labelCheckOut labelMessage phMessage sending' },
    { title: 'Mistakes in the booking form', help: 'Shown in red under a box that is empty or wrong.', frame: 'errors', keys: 'errName errPhoneRequired errPhoneDigits errEmailRequired errEmailInvalid errCheckInRequired errCheckInPast errCheckOutRequired errCheckOutOrder bookedWarning bookedMore' },
    { title: 'Too many guests', help: 'Shown when the group is bigger than the property allows.', frame: 'errors', keys: 'notAvailableBadge notAvailableText callUs' },
    { title: 'When the form could not be sent', help: 'One sentence made of these parts, for example with no internet.', frame: 'errors', keys: 'sendFailedText sendFailedOr sendFailedWhatsapp' },
    { title: 'After the form is sent', help: 'The buttons in the “Message sent” box.', frame: 'popup', keys: 'successWhatsapp successClose' },
    { title: 'Location and map', help: 'Under the heading Location.', frame: 'section', keys: 'locationFallback openMaps mapSoon' },
    { title: 'Property does not exist', help: 'Shown when the property was removed.', frame: 'page', keys: 'notFoundTitle notFoundText notFoundButton' },
    { title: 'Page is loading or did not load', help: 'Shown on very slow or broken internet.', frame: 'page', keys: 'loading loadErrorTitle loadErrorText retry loadErrorCall loadErrorWhatsapp' },
  ] },
  contact: { icon: '✉️', title: 'Contact page', where: 'On the Contact Us page.', url: '/contact', places: [
    { title: 'Top of the page', help: 'The big title and its button.', frame: 'banner', find: true, keys: 'heroTitle h1Sub heroButton' },
    { title: 'Short form at the top', help: 'Name, email, phone and what the guest wants.', frame: 'form', keys: 'heroNameLabel heroNamePlaceholder heroEmailLabel heroEmailPlaceholder heroPhoneLabel heroPhonePlaceholder heroInterestLabel heroInterestSelect heroInterestBook heroInterestEvent heroInterestGeneral heroInterestOther heroSubmit heroSending' },
    { title: 'Why Basera', help: 'Four boxes with the reasons to choose you.', frame: 'section', find: true, keys: 'whyTitle why1Title why1Text why2Title why2Text why3Title why3Text why4Title why4Text' },
    { title: 'Long form', help: 'The full enquiry form with property and dates.', frame: 'form', keys: 'formNameLabel formNamePlaceholder formPhoneLabel formPhonePlaceholder formEmailLabel formEmailPlaceholder formGuestsLabel formGuestsSelect formGuestsMax formPropertyLabel formPropertySelect formCheckInLabel formCheckOutLabel formMessageLabel formMessagePlaceholder formSending' },
    { title: 'Mistakes in the short form', help: 'Shown in red when something is missing.', frame: 'errors', keys: 'heroErrName heroErrEmail heroErrPhone heroErrSend' },
    { title: 'Mistakes in the long form', help: 'Shown in red when something is missing.', frame: 'errors', keys: 'errNameRequired errPhoneRequired errPhoneInvalid errEmailRequired errEmailInvalid errCheckInRequired errCheckInPast errCheckOutRequired errCheckOutBefore' },
    { title: 'When the form could not be sent', help: 'One sentence made of these parts.', frame: 'errors', keys: 'formErrorText formErrorOr formErrorWhatsapp' },
    { title: 'After the form is sent', help: 'The buttons in the “Message sent” box.', frame: 'popup', keys: 'modalWhatsapp modalClose' },
  ] },
  reviews: { icon: '⭐', title: 'Guest reviews', where: 'In “What Our Guests Say” on the home page.', url: '/', places: [
    { title: 'Reviews', help: 'The line under the title, and the small line under each guest name.', frame: 'review', find: true, keys: 'subtitle via' },
  ] },
  guests: { icon: '👥', title: 'Number of guests', where: 'In the “guests” list of every form.', url: 'PROPERTY', places: [
    { title: 'Guests list', help: 'The choices a guest can pick.', frame: 'form', keys: 'choices one many limitError' },
  ] },
  seo: { icon: '🔎', title: 'Google & sharing', where: 'On Google and in shared links, not on the page itself (only the headings and paragraphs marked “on the page” are).', places: [
    { title: 'Farmhouses page on Google', help: 'What people read on Google before they open the page.', frame: 'google', keys: 'galleryTitle galleryDescription galleryKeywords' },
    { title: 'Farmhouses page link shared on WhatsApp', help: 'The small preview under a shared link.', frame: 'share', keys: 'galleryOgTitle galleryOgDescription' },
    { title: 'Farmhouses: paragraph on the page', help: 'Stands under the property cards. Google reads it too.', frame: 'section', keys: 'farmIntro' },
    { title: 'Hotels page on Google', help: 'What people read on Google.', frame: 'google', keys: 'hotelsTitle hotelsDescription hotelsKeywords' },
    { title: 'Hotels: heading and paragraph on the page', help: 'Big title, and the text under the hotel cards.', frame: 'section', keys: 'hotelsH1 hotelsIntro' },
    { title: 'Airbnb page on Google', help: 'What people read on Google.', frame: 'google', keys: 'airbnbTitle airbnbDescription airbnbKeywords' },
    { title: 'Airbnb: heading and paragraph on the page', help: 'Big title, and the text under the Airbnb cards.', frame: 'section', keys: 'airbnbH1 airbnbIntro' },
    { title: 'Contact page on Google', help: 'What people read on Google.', frame: 'google', keys: 'contactTitle contactDescription' },
    { title: 'Contact page link shared on WhatsApp', help: 'The small preview under a shared link.', frame: 'share', keys: 'contactOgTitle' },
    { title: 'Every property page on Google', help: 'The words in { } are filled in for each property.', frame: 'google', keys: 'propertyTitle propertyDescription' },
  ] },
}
// {phone} etc. in the pictures look like on the website
const SAMPLE = { kind: 'farmhouses', group: 10, place: 'Gurgaon', what: 'Farmhouse', type: 'Farmhouse', bhk: '3 BHK', rating: 5, phone: '98765 43210', n: 3, max: 15, count: 4, source: 'Google', number: 1, total: 5, guests: 10, title: 'Aravali Farm', name: 'Aravali Farm', location: 'Gurgaon', email: 'you@example.com', price: '₹10,000', days: 'Fri, Sat', dates: '25 Dec', date: '25 Dec', nights: 2, room: 'Deluxe', rooms: 3 }

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
/** "Footer: Home link" → "Home link" (the place already says Footer) */
const nameOf = (label: string) => cap(label.replace(/^[^:]{2,45}:\s+/, '').replace(/\s*\((part of the main heading Google reads|tooltip and legend|comma separated)\)/, '')
  .replace(/^tooltip on/i, 'Word on').replace(/^(.+?)(?: field)? label$/i, '$1: words above the box').replace(/^(.+?) placeholder$/i, '$1: grey words inside the box')
  .replace(/^(.+?)(?: dropdown)? empty choice$/i, '$1: words before something is chosen'))
type Role = 'title' | 'label' | 'input' | 'button' | 'badge' | 'link' | 'text' | 'error' | 'keywords'
function roleOf(i: TextDef, frame: Frame): Role {
  const k = i.key.split('.')[1]
  if (/Keywords$/.test(k)) return 'keywords'
  if (/badge|Badge$/.test(k)) return 'badge'
  if (frame === 'nav' || frame === 'phone' || frame === 'footer') return /Call$|Whatsapp$/.test(k) && frame !== 'footer' ? 'button' : /Title$|QuickLinks$|GetInTouch$/.test(k) ? 'title' : 'link'
  if (frame === 'errors') return /Whatsapp$|callUs/.test(k) ? 'link' : 'error'
  if (/ph[A-Z]|laceholder$|Select$|^select|typeAll|^choices/.test(k)) return 'input'
  if (/Label$|^label/.test(k)) return 'label'
  if (/button|enquire|retry|^cta|clear/i.test(i.label) || /[sS]ending$|Submit$|^success|^modal|callUs|loadErrorCall|loadErrorWhatsapp/.test(k)) return 'button'
  if (/Title$|H1$|^h1$/.test(k)) return 'title'
  if (/link/i.test(i.label)) return 'link'
  return frame === 'card' ? 'badge' : 'text'
}

/** Text box holding the words guests see. Emptied and left = back to the original. */
function Box({ i, value, id, onText, onFocus }: { i: TextDef; value?: string; id: string; onText: (v: string) => void; onFocus: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const p = {
    id, value: draft ?? (value?.trim() ? value : i.default), placeholder: i.default || 'Empty: nothing is shown', maxLength: 5000, onFocus, onBlur: () => setDraft(null),
    onChange: (e: { target: { value: string } }) => { setDraft(e.target.value); onText(e.target.value) },
  }
  return i.long || i.default.length > 70 ? <textarea {...p} rows={Math.min(8, Math.ceil(i.default.length / 60) + 1)} /> : <input {...p} />
}

export default function TextsEditor({ value, onChange, propertyUrl }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void; propertyUrl?: string }) {
  const [q, setQ] = useState(''), [onlyChanged, setOnlyChanged] = useState(false)
  const [page, setPage] = useState(GROUPS[0].id), [open, setOpen] = useState<string | null>('site0'), [active, setActive] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const set = (i: TextDef, v: string) => {
    const next = { ...value }
    if (v.trim() && v !== i.default) next[i.key] = v; else delete next[i.key]
    onChange(next)
  }
  const changed = (k: string) => !!value[k]?.trim()
  const shown = (i: TextDef) => (value[i.key] === HIDE ? '' : value[i.key]?.trim() ? value[i.key] : i.default)
  const needle = q.trim().toLowerCase(), filtering = !!needle || onlyChanged
  const hit = (i: TextDef, place = '') => (!onlyChanged || changed(i.key)) && (!needle || `${place} ${i.label} ${shown(i)} ${i.default}`.toLowerCase().includes(needle))
  const go = (k: string) => { setActive(k); const el = document.getElementById('tx-' + k); el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el?.focus({ preventScroll: true }) }

  const row = (i: TextDef, n: number | null, find?: string) => {
    const on = changed(i.key), hidden = value[i.key] === HIDE, canHide = /to hide/i.test(i.hint ?? '') && !!i.default, id = 'tx-' + i.key
    const hint = canHide ? i.hint!.replace(/\.?\s*Leave empty to hide[^.]*\.?/i, '').trim() : i.hint
    return (
      <div key={i.key} className={'tx-row' + (active === i.key ? ' act' : '')}>
        <div className="tx-top">
          {n !== null && <span className="tx-n" aria-hidden="true">{n}</span>}
          <label htmlFor={id}>{nameOf(i.label)}</label>
          {on && <span className="tx-badge">{hidden ? 'Hidden' : 'Changed'}</span>}
        </div>
        {!hidden && <Box i={i} id={id} value={value[i.key]} onText={v => set(i, v)} onFocus={() => setActive(i.key)} />}
        {hint && <p className="tx-hint">{hint}</p>}
        {(on || canHide || (find && active === i.key)) && <div className="tx-foot">
          {canHide && <label className="tx-hide"><input type="checkbox" role="switch" aria-label={`Show on the website: ${nameOf(i.label)}`} checked={!hidden} onChange={() => set(i, hidden ? '' : HIDE)} />{hidden ? 'Hidden' : 'Shown'}</label>}
          {on && !hidden && <button type="button" onClick={() => set(i, '')} title={`Original: ${i.default}`}>↺ Use the original: “{i.default.length > 40 ? i.default.slice(0, 40) + '…' : i.default || 'empty'}”</button>}
          {find && active === i.key && !on && i.default && !hidden && <a href={`${find}#:~:text=${encodeURIComponent(fill(i.default, {}).split(/\{|\|/)[0].trim().slice(0, 60)).replace(/-/g, '%2D')}`} target="_blank" rel="noreferrer">See it on the website ↗</a>}
        </div>}
      </div>
    )
  }

  const picture = (items: TextDef[], frame: Frame) => (
    <div className={`tx-pic f-${frame}`} role="group" aria-label="Picture of this place">
      {frame === 'google' && <span className="deco g-url">🌐 Basera Stay’s · www.baserastay.in</span>}
      {(frame === 'share' || frame === 'card') && <span className="deco photo" />}
      {frame === 'nav' && <span className="deco logo">Basera</span>}
      {frame === 'popup' && <span className="deco sent">✓<br />Message sent</span>}
      {frame === 'review' && <span className="deco stars">★★★★★</span>}
      {frame === 'errors' && <span className="deco box" />}
      {items.map((i, n) => {
        const t = fill(shown(i), SAMPLE).replace(/,(?=\S)/g, frame === 'calendar' ? ', ' : ',')
        return <button type="button" key={i.key} className={`t r-${roleOf(i, frame)}` + (active === i.key ? ' act' : '')} title={nameOf(i.label)} aria-label={`${n + 1}. ${nameOf(i.label)}: ${t || 'not shown'}. Edit`} onClick={() => go(i.key)}>
          <sup>{n + 1}</sup><span>{t ? (t.length > 150 ? t.slice(0, 150) + '…' : t) : <i>not shown</i>}</span></button>
      })}
      {frame === 'calendar' && <span className="deco cal">{Array.from({ length: 21 }, (_, d) => <i key={d} className={d === 9 || d === 10 ? 'b' : ''}>{d + 1}</i>)}</span>}
    </div>
  )

  const pages = GROUPS.map(g => {
    const p = PAGES[g.id], byKey = new Map(g.items.map(i => [i.key, i])), used = new Set<string>()
    const places = (p?.places ?? []).map((pl, n) => ({ ...pl, id: g.id + n, items: pl.keys.split(' ').map(k => byKey.get(`${g.id}.${k}`)).filter((i): i is TextDef => !!i && !used.has(i.key) && !!used.add(i.key)) }))
    return { id: g.id, icon: p?.icon ?? '📝', title: p?.title ?? g.title, where: p?.where ?? '', url: p?.url === 'PROPERTY' ? propertyUrl : p?.url, places, rest: g.items.filter(i => !used.has(i.key)), n: g.items.length, changed: g.items.filter(i => changed(i.key)).length }
  })
  const visible = pages.filter(p => filtering || p.id === page).map(p => ({ ...p, places: p.places.map(pl => ({ ...pl, rows: filtering ? pl.items.filter(i => hit(i, pl.title)) : pl.items })).filter(pl => pl.rows.length), rest: filtering ? p.rest.filter(i => hit(i)) : p.rest })).filter(p => p.places.length || p.rest.length)
  const total = Object.keys(value).filter(changed).length

  return (
    <div className="tx" ref={root}>
      <style>{CSS}</style>
      <div className="pg-head"><h1>Website Texts</h1><p>Change any fixed word on the website.</p></div>
      <ol className="tx-how">
        <li><b>Choose a page</b><span>For example “Property page”.</span></li>
        <li><b>Click the text in the picture</b><span>Its number shows you the right box.</span></li>
        <li><b>Type and press Save changes</b><span>Empty a box to get the original back.</span></li>
      </ol>
      <div className="tx-bar">
        <input type="search" placeholder="Or search a word you see on the website, e.g. Enquire" value={q} onChange={e => setQ(e.target.value)} aria-label="Search website texts" />
        <button type="button" className={'tx-chip' + (onlyChanged ? ' on' : '')} onClick={() => setOnlyChanged(v => !v)} aria-pressed={onlyChanged}>Only my changes ({total})</button>
      </div>
      {!filtering && <div className="tx-pages" role="group" aria-label="Page">
        {pages.map(p => <button type="button" key={p.id} aria-pressed={page === p.id} onClick={() => { setPage(p.id); setOpen(p.id + 0); setActive('') }}><span aria-hidden="true">{p.icon}</span><b>{p.title}</b><small>{p.changed ? `${p.changed} changed` : `${p.places.length} place${p.places.length === 1 ? '' : 's'}`}</small></button>)}
      </div>}
      {!visible.length && <p className="tx-none">{onlyChanged && !needle ? 'You have not changed any text yet.' : `No text matches “${q}”. Try one word only.`}</p>}
      {visible.map(p => (
        <section key={p.id} aria-label={p.title}>
          <div className="tx-where"><p><b>{p.icon} {p.title}</b> {p.where}</p>{p.url && <a href={p.url} target="_blank" rel="noreferrer">Open this page ↗</a>}</div>
          {p.places.map(pl => {
            const isOpen = filtering || open === pl.id, ch = pl.items.filter(i => changed(i.key)).length
            return (
              <div key={pl.id} className={'tx-place' + (isOpen ? ' open' : '')}>
                <button type="button" className="tx-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen && !filtering ? null : pl.id)}>
                  <span><b>{pl.title}</b><small>{pl.help}</small></span>
                  {ch > 0 && <em>{ch} changed</em>}
                  <span className="tx-cnt">{pl.items.length} text{pl.items.length === 1 ? '' : 's'}</span><i aria-hidden="true">{isOpen ? '▴' : '▾'}</i>
                </button>
                {isOpen && <div className="tx-body">
                  <div className="tx-side"><p>Example picture. Click a text to change it.</p>{picture(pl.items, pl.frame)}</div>
                  <div className="tx-rows">{pl.rows.map(i => row(i, pl.items.indexOf(i) + 1, pl.find && roleOf(i, pl.frame) !== 'input' && i.key !== 'site.footerAdmin' ? p.url : undefined))}</div>
                </div>}
              </div>
            )
          })}
          {p.rest.length > 0 && <details className="tx-place tx-rest" open={filtering || undefined}>
            <summary>Texts you do not see: read aloud to blind visitors ({p.rest.length}). Usually no need to change.</summary>
            <div className="tx-rows two">{p.rest.map(i => row(i, null))}</div>
          </details>}
        </section>
      ))}
    </div>
  )
}

const CSS = `
.tx-how{list-style:none;counter-reset:s;margin:0 0 20px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px}
.tx-how li{counter-increment:s;position:relative;background:#fff;border:1px solid #ece4d6;border-radius:12px;padding:14px 16px 14px 58px;font-size:14px}
.tx-how li::before{content:counter(s);position:absolute;left:16px;top:15px;width:28px;height:28px;background:${G};color:#fff;font-weight:700;display:grid;place-items:center}
.tx-how b{display:block;color:${G};font-size:15px}
.tx-how span{color:#6b5e4b}
.tx-bar{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px}
.tx-bar input{flex:1 1 260px;min-width:0}
.tx input:not([type=checkbox]),.tx textarea{width:100%;box-sizing:border-box;min-height:44px;padding:10px 14px;border:1px solid #ddd3c2;border-radius:10px;background:#fff;font:inherit;font-size:15px;line-height:1.45;color:#2b2b2b}
.tx textarea{resize:vertical}
.tx-bar input[type=search]{width:auto}
.tx-chip{min-height:44px;padding:0 16px;border:1px solid #ddd3c2;background:#fff;font:inherit;font-size:14px;font-weight:600;color:#3f3526;cursor:pointer}
.tx-chip.on{background:${G};border-color:${G};color:#fff}
.tx-pages{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin-bottom:22px}
.tx-pages button{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:12px 14px;border:1px solid #ddd3c2;background:#fff;font:inherit;text-align:left;cursor:pointer;color:#2b2b2b}
.tx-pages button>span{font-size:21px;line-height:1.2}
.tx-pages b{font-size:14px}
.tx-pages small{font-size:13px;color:#6b5e4b}
.tx-pages button:hover{border-color:#c9b48a}
.tx-pages button[aria-pressed=true]{background:${G};border-color:${G};color:#fff}
.tx-pages button[aria-pressed=true] small{color:#d6e2d9}
.tx-where{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:0 0 12px;font-size:14px;color:#5b4f3e}
.tx-where p{margin:0;flex:1 1 260px}
.tx-where b{color:${G};font-size:16px;margin-right:6px}
.tx a{color:${G};font-weight:600}
.tx-place{background:#fff;border:1px solid #ece4d6;border-radius:14px;margin-bottom:10px}
.tx-head{display:flex;align-items:center;gap:12px;width:100%;padding:15px 18px;border:0;background:none;font:inherit;text-align:left;cursor:pointer;color:#2b2b2b}
.tx-head>span:first-child{flex:1;min-width:0}
.tx-head b{display:block;font-size:16px;color:${G}}
.tx-head small{display:block;margin-top:2px;font-size:14px;color:#6b5e4b}
.tx-head em,.tx-badge{font-style:normal;font-size:12px;font-weight:700;padding:3px 9px;background:#f7e8c4;color:#6d4a08;white-space:nowrap}
.tx-cnt{font-size:13px;color:#6b5e4b;white-space:nowrap}
.tx-head i{font-style:normal;color:${G}}
.tx-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;padding:4px 18px 20px;align-items:start}
.tx-side{position:sticky;top:190px}
.tx-side>p{margin:0 0 8px;font-size:13px;color:#6b5e4b}
.tx-rows{display:grid;gap:6px}
.tx-rows.two{grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));padding:14px 18px}
.tx-row{padding:10px 12px;border:1px solid transparent;border-radius:12px;scroll-margin:200px 0}
.tx-row.act{background:#fffaf0;border-color:#c9a24a}
.tx-top{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.tx-top label{font-size:14px;font-weight:600;color:#3f3526}
.tx-n{flex:none;min-width:22px;height:22px;box-sizing:border-box;padding:0 5px;display:grid;place-items:center;background:#c9a24a;color:#2b1f05;font-size:12px;font-weight:700}
.tx-hint{margin:5px 0 0;font-size:13px;color:#6b5e4b}
.tx-foot{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;margin-top:6px;font-size:13px}
.tx-foot button{border:0;background:none;padding:4px 0;font:inherit;font-weight:600;color:#a3352a;cursor:pointer;text-align:left}
.tx-foot a{padding:4px 0}
.tx-hide{display:inline-flex;align-items:center;gap:8px;font-weight:600;cursor:pointer}
.tx-rest summary{padding:14px 18px;cursor:pointer;font-size:14px;color:#5b4f3e}
.tx-none{padding:28px;text-align:center;background:#fff;border:1px solid #ece4d6;border-radius:14px;color:#5b4f3e}
main.ed-sq:not(#_) .tx-how li::before{border-radius:50%!important}
main.ed-sq:not(#_) .tx-n{border-radius:11px!important}
main.ed-sq:not(#_) .tx-pic .t{border-radius:6px!important}
main.ed-sq:not(#_) .tx-pic .t sup{border-radius:9px!important}
main.ed-sq:not(#_) .f-phone{border-radius:26px!important}
main.ed-sq:not(#_) .f-calendar .cal i{border-radius:4px!important}
/* the pictures */
.tx-pic{border:1px solid #ddd3c2;border-radius:12px;padding:16px;background:#faf7f2;display:flex;flex-direction:column;align-items:flex-start;gap:8px;max-height:calc(100vh - 260px);min-height:60px;overflow-y:auto}
.tx-pic .t{position:relative;display:inline-block;max-width:100%;margin:0;padding:3px 7px;border:1px dashed #b9a57c;background:transparent;font:inherit;font-size:14px;line-height:1.4;color:#2b2b2b;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.tx-pic .t sup{display:inline-grid;place-items:center;min-width:17px;height:17px;padding:0 3px;box-sizing:border-box;margin-right:6px;vertical-align:1px;background:#c9a24a;color:#2b1f05;font-size:12px;font-weight:700;line-height:1}
.tx-pic .t span{display:inline}
.tx-pic .t i{opacity:.7}
.tx-pic .t:hover,.tx-pic .t.act{border:1px solid #c9a24a;box-shadow:0 0 0 3px rgba(201,162,74,.4)}
.tx-pic .t:focus-visible{outline:2px solid ${G};outline-offset:2px}
.tx-pic .r-title{font-size:17px;font-weight:700}
.tx-pic .r-label{font-size:13px;font-weight:600;margin-top:4px}
.tx-pic .r-input{width:100%;background:#fff;border-style:solid;border-color:#cfc3ae;padding:9px 10px;color:#5f5546}
.tx-pic .r-button{background:${G};color:#fff;border-color:${G};padding:7px 14px;font-weight:600}
.tx-pic .r-badge{background:#e8f0e9;border-color:#a9c2ae;font-size:13px}
.tx-pic .r-link{color:${G};text-decoration:underline;text-underline-offset:3px}
.tx-pic .r-link sup{text-decoration:none}
.tx-pic .r-error{color:#a3231a;background:#fdf1ef;border-color:#e2a9a2}
.tx-pic .r-keywords{font-size:12px;color:#5f5546}
.tx-pic .deco{pointer-events:none}
.f-nav{background:${G};flex-direction:row;flex-wrap:wrap;align-items:center}
.f-nav .t,.f-footer .t{color:#fff;border-color:rgba(255,255,255,.45)}
.f-nav .r-button{background:#fff;color:${G}}
.f-nav .logo{color:#e3c57f;font-weight:700;font-size:17px;margin-right:6px}
.f-phone{width:230px;max-width:100%;box-sizing:border-box;margin:0 auto;border:6px solid #2b2b2b;background:#fff;padding:18px 14px}
.f-footer{background:#16291d;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));align-items:start;justify-items:start}
.f-footer .r-title{grid-column:1/-1;margin-top:6px;color:#e3c57f}
.f-banner{background:linear-gradient(160deg,#3d6b52,#16291d);align-items:center;padding:34px 16px;text-align:center}
.f-banner .t{color:#fff;border-color:rgba(255,255,255,.55);text-align:center}
.f-banner .r-title{font-size:21px}
.f-banner .r-button{background:#fff;color:${G}}
.f-google{background:#fff}
.f-google .g-url{font-size:13px;color:#4d5156}
.f-google .r-title{color:#1a0dab;font-weight:400;font-size:18px}
.f-google .r-text{color:#4d5156}
.f-share{background:#dcf8c6;width:300px;max-width:100%;box-sizing:border-box}
.photo{display:block;width:100%;height:92px;background:linear-gradient(180deg,#a8c8dc 0 45%,#7ea37f 45% 70%,#4d92b3 70%)}
.f-page,.f-popup{background:#fff;align-items:center;text-align:center;padding:26px 16px}
.f-page .t{text-align:center}
.f-popup .sent{font-weight:700;color:#1f6b3b;font-size:17px;margin-bottom:6px;line-height:1.6}
.f-card{background:#fff;flex-direction:row;flex-wrap:wrap}
.f-errors{background:#fff}
.f-errors .box{width:100%;height:38px;box-sizing:border-box;border:1.5px solid #c0392b;}
.f-review{background:#fff}
.f-review .stars{color:#b7791f;letter-spacing:2px}
.f-calendar .cal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;width:100%}
.f-calendar .cal i{font-style:normal;font-size:12px;text-align:center;padding:5px 0;background:#e2f0e6;color:#1f5f35;}
.f-calendar .cal i.b{background:#f6d9d5;color:#a3231a}
@media (max-width:860px){.tx-body{grid-template-columns:minmax(0,1fr);gap:12px;padding:0 12px 14px}.tx-side{position:static}.tx-pic{max-height:360px}.tx-cnt{display:none}.tx-pages{grid-template-columns:repeat(2,minmax(0,1fr))}.tx-row{padding:10px 4px}}
`
