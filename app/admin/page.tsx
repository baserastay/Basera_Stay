'use client'
import { EmptyState, Skeleton } from '../components/Placeholder'
import { img as small } from '@/lib/img'
import { cleanUpi, isUpi, UPI_WRONG } from '@/lib/upi'
import { CARETAKER_WRONG, isPhoneText, phoneChars } from '@/lib/phones'
import { storedProblem, typedCount } from '@/lib/amounts'
import { Children, useEffect, useId, useRef, useState } from 'react'
import type { SiteContent, PropertyItem, Review, Reel, Slide, ContactSettings } from '@/lib/types'
import AvailabilityPanel from './AvailabilityPanel'
import OverviewBookings, { PropertiesCalendar, type BookingJump, type BookingStart } from './OverviewBookings'
import AddPropertyWizard from './AddPropertyWizard'
import DraftsPanel from './DraftsPanel'
import { draftSent, forgetOpen, reserveId, useDrafts, type PropertyDraft } from './drafts'
import { useTabFill, TAB_HINT, TAB_HINT_CSS } from './tabFill'
import CodeInput, { digitsOf, padDigits } from './CodeInput'
import { ALT_MAX, ALT_HINT, ALT_EXAMPLES } from '@/lib/altText'
import DuplicateDialog, { duplicateOf } from './DuplicateDialog'
import SortableRows, { LineBox } from './SortableRows'
import AdminMenu, { MENU_CSS } from './AdminMenu'
import { mayLeave } from './leaveGuard'
import { kindOptions, kindLabel, kindValue, stayKind, stayTypesOf, newTagId, kindChoices, isDefaultTag, defaultsOfKind, newTagColors, NEW_TAG_DEFAULTS, HEX, type StayKind, type StayView, HOTEL_TAG } from '@/lib/propertyTypes'
import type { StayTypes, StayKindSettings } from '@/lib/types'
import { ask as askUser, askOther, tell, viewerStop } from './askDialog'
import { UploadNotes, UploadStatus, UploadTiles, dropUploads, pickFromS3, uploadInBackground, uploadPhoto, uploadsDone, uploadsRunning, useUploadList, type PhotoList } from './s3Photos'
import { isViewer, setViewer } from '@/lib/viewer'
import RevenuePanel from './RevenuePanel'
import PricingPanel from './PricingPanel'
import { hasPricing, partKey, partProblem, pricingKey, pricingProblem, withPart, type PricePart } from '@/lib/pricing'
import FinancePanel, { useDueNotes } from './FinancePanel'
import ChannelPanel, { useChannelAlerts } from './ChannelPanel'
import { BookingsPanel, useBookingDates, nightsOf, type BookingDates, type PropertyUpdate } from './BookingsPanel'
import { DashboardPanel, UsersPanel, fmtDay, center } from './BackendPanels'
import EnquiriesPanel from './EnquiriesPanel'
import LeadsPanel, { useDueLeads } from './LeadsPanel'
import { maxGuestsOf, guestsLow, guestLabel } from '@/lib/guestOptions'
import { PlatformBadges } from '@/lib/platforms'
import { isMapLink } from '@/lib/mapLink'
import TextsEditor from './TextsEditor'
import { SITE_DEFAULTS, TEXT_DEFAULTS, CONTACT_PAGE_DEFAULTS, propertyCode, codeOfProperty, codeTakenBy } from '@/lib/contactInfo'
import { PLATFORM_PRESETS, PlatformLogo, isLink, isFullLink, listingsOf } from '@/lib/platforms'
import type { Listing, PaidExtra, RoomType } from "@/lib/types"
import { autoSlug, propertyPath, slugTakenBy, SLUG_RE, baseFor, isHotelStay } from '@/lib/urls'
import { commonStrictRules, FARM_EXTRAS } from '@/lib/strictRules'
import { nextCode, codeProblem, codeLetters } from '@/lib/propertyCodes'

const G = '#1f3d2b' // forest green
const S = {
  input: { width: '100%', minHeight: 44, padding: '10px 14px', border: '1px solid #ddd3c2', borderRadius: 10, fontSize: 14, boxSizing: 'border-box' as const, fontFamily: 'inherit', background: '#fff' },
  label: { display: 'block', fontSize: 13, fontWeight: 600, color: '#3f3526', margin: '18px 0 7px' },
  card: { background: 'white', border: '1px solid #ece4d6', borderRadius: 16, padding: 24, marginBottom: 18, boxShadow: '0 1px 3px rgba(60,45,20,0.06)' },
  btn: { minHeight: 38, padding: '8px 16px', borderRadius: 10, border: '1px solid #ddd3c2', background: 'white', cursor: 'pointer', fontSize: 13, color: '#2b2b2b' },
  primary: { padding: '9px 20px', borderRadius: 999, border: 'none', background: G, color: 'white', cursor: 'pointer', fontSize: 14, fontWeight: 600 },
  danger: { minHeight: 38, padding: '6px 14px', borderRadius: 10, border: '1px solid #f3d1cc', background: '#fdf3f1', color: '#a3352a', cursor: 'pointer', fontSize: 13 },
}

const IC = {
  copy: 'M8 8h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2ZM16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2ZM17 21v-8H7v8M7 3v5h8',
  ext: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3',
  up: 'm18 15-6-6-6 6', down: 'm6 9 6 6 6-6',
  back: 'M19 12H5M12 19l-7-7 7-7',
  chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12h.01',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  undoAll: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  calendar: 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM16 2v4M8 2v4M3 10h18',
  tag: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8ZM7.5 7.5h.01',
  wallet: 'M4 6h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12v2M16 13h.01',
  rupee: 'M6 3h12M6 8h12M6 13l8.5 8M6 13h3a6 5 0 0 0 0-10',
  sync: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  home: 'm3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM9 22V12h6v10',
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM21 15l-5-5L5 21',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1Z',
  video: 'm23 7-7 5 7 5ZM3 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM22 6l-10 7L2 6',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6M10 11v6M14 11v6',
}
const Icon = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const ACTION_CSS = `
.adm-viewer{flex:none;background:#fbe7c6;color:#6b4408;font-size:14px;font-weight:700;padding:5px 12px;border-radius:999px;white-space:nowrap}
/* every tick box in the admin is a slim switch: outlined = off, green = on */
input[type=checkbox]{-webkit-appearance:none;appearance:none;flex:none;box-sizing:border-box;width:40px!important;height:22px!important;margin:0!important;border:1.5px solid #8f826d;border-radius:11px!important;cursor:pointer;vertical-align:middle;background:#fff radial-gradient(circle at center,#8f826d 5.5px,rgba(143,130,109,0) 6.2px) 0 0/19px 19px no-repeat;transition:background-position .2s cubic-bezier(.3,.7,.4,1),background-color .2s,border-color .2s}
input[type=checkbox]:checked{border-color:#2c7a4b;background-color:#2c7a4b;background-image:radial-gradient(circle at center,#fff 7px,rgba(255,255,255,0) 7.7px);background-position:18px 0}
label:hover>input[type=checkbox]:not(:disabled){box-shadow:0 0 0 3px rgba(44,122,75,.14)}
input[type=checkbox]:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
input[type=checkbox]:disabled{opacity:.5;cursor:default}
/* switch with its word in one button-like box */
.tg-pill{display:inline-flex;align-items:center;gap:9px;min-height:46px;box-sizing:border-box;padding:0 14px 0 12px;border:1px solid #ddd3c2;border-radius:10px;background:#fff;font-size:14px;font-weight:600;color:#6b5e4b;cursor:pointer;user-select:none;transition:background .2s,border-color .2s,color .2s}
.tg-pill:has(input:checked){background:#eef6f0;border-color:#b5d2bf;color:#1f5f35}
.tg{display:inline-flex;align-items:center;gap:10px;cursor:pointer;user-select:none}
.tg:not(.off){color:#1f5f35}
.tg.off{color:#6b5e4b}
.ab-grp-main .tg.ab{gap:6px}
.sec-show{display:flex;align-items:center;gap:16px;cursor:pointer;transition:background .2s,border-color .2s}
.sec-show:not(.off){background:#f3f9f5!important;border-color:#b5d2bf!important}
.sec-show b{display:block;font-size:16px;color:#2b2b2b}
.sec-show small{display:block;margin-top:4px;font-size:14px;color:#6b5e4b;font-weight:400}
.sec-show>div{flex:1;min-width:0}
main .pg-head{margin:0 0 20px}
main .pg-head h1{display:inline-block;margin:0;font-size:26px;color:#1f3d2b;border-bottom:3px solid #c9a24a;padding-bottom:6px;border-radius:0!important}
main .pg-head p{margin:8px 0 0;font-size:14px;color:#6b5e4b}
main.adm-all:not(#_) h1{border-radius:0!important}
label.tg.ab{gap:8px;padding:0 10px}
.st-show{margin-top:14px;font-size:14px;font-weight:700}
.tb-add{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:14px}
.tb-add .up-btn{display:flex!important;align-items:center;justify-content:center;min-height:92px;border:2px dashed #cdbfa5!important;background:#fffdf9!important;font-size:15px!important;font-weight:600;color:#1f3d2b!important}
.tb-add .up-btn:hover{border-color:#1f3d2b!important;background:#f3f9f5!important}
.tb-item{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:4px 28px}
.up-btn{transition:background .15s,border-color .15s}
.ab,.adm-card,.up-btn{-webkit-tap-highlight-color:transparent}
.ab:active:not(:disabled){transform:scale(.97)}
@media (prefers-reduced-motion:reduce){input[type=checkbox],.sec-show{transition:none}.ab:active:not(:disabled){transform:none}}
.ab{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 14px;border-radius:9px;border:1px solid #e4dccf;background:#fff;color:#3b3328;font-family:inherit;font-size:13.5px;font-weight:500;line-height:1;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}
.ab:hover:not(:disabled){background:#f7f3ec;border-color:#d6cbb8}
.ab:disabled{opacity:.45;cursor:default}
.ab-primary{background:#1f3d2b;border-color:#1f3d2b;color:#fff;font-weight:600}
.ab-primary:hover:not(:disabled){background:#2a5139;border-color:#2a5139}
.ed-ch{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;margin:0 0 16px}
/* highlights on the edit page */
.ed-sq h3,.ed-sq .ed-ch h3{position:relative;padding-left:14px;color:#1f3d2b;font-size:19px}
.ed-sq h3::before{content:'';position:absolute;left:0;top:3px;bottom:3px;width:4px;background:#c9a24a}
.ed-sq .ed-ch span{background:#f7f1e4;color:#7a5c1e;padding:2px 8px;font-weight:600;font-size:12px}
.ed-sq .ed-head h1{border-bottom:3px solid #c9a24a;padding-bottom:6px;display:inline-block}
.adm-all div[style*="background: white"]>div:first-child>label:first-child{margin-top:0!important}
.adm-all>div>h1,.adm-all>div>div>div>h1,.adm-all>div>div>h1{display:inline-block;border-bottom:3px solid #c9a24a;padding-bottom:6px;border-radius:0 !important;color:#1f3d2b}
.ed-sq label,.ed-sq [style*="text-transform: uppercase"]{color:#3f3526 !important}
.ed-sq input:not([type=checkbox]):not([type=radio]):not([type=color]):focus,.ed-sq textarea:focus,.ed-sq select:focus{border-color:#1f3d2b !important;background:#fff !important;box-shadow:0 0 0 3px rgba(201,162,74,.28) !important;outline:none}
.ed-sq input:not([type=checkbox]):not([type=radio]):hover,.ed-sq textarea:hover,.ed-sq select:hover{border-color:#c9b48a}
.ed-sq code{font-weight:700}
/* breathing room on the edit page */
.ed-sq h3{margin-bottom:16px}
.ed-sq .ed-head{margin-bottom:24px}
.ed-sq label{line-height:1.5}
.ed-sq label>input,.ed-sq label>select,.ed-sq label>textarea{margin-top:6px}
.ed-sq p{line-height:1.6}
.ed-sq [role=group]+[role=group]{margin-top:20px}
.ed-ch h3{margin:0}
.ed-ch span{font-size:12.5px;color:#8a7d6a}
/* edit page: square corners everywhere (round dots / colour pickers excepted) */
.ed-sq *:not(.adm-dot):not(input[type=checkbox]):not(input[type=radio]){border-radius:10px !important}
.ed-sq *::before,.ed-sq *::after{border-radius:0 !important}
.ed-sq>div>div[style*="background: white"],.ed-sq>div[style*="background: white"],.ed-sq .ed-float{border-radius:18px !important}
.ed-sq span,.ed-sq code,.ed-sq td,.ed-sq th{border-radius:6px !important}
.ed-sq .ed-head,.ed-sq .ed-head h1,.ed-sq .ed-title{border-radius:0 !important}
/* property list: same look */
.pl-sq:not(#_) .adm-card{border-radius:18px !important;overflow:hidden}
.pl-sq .adm-card:hover{box-shadow:0 10px 26px rgba(60,45,20,.14) !important;border-color:#c9b48a !important}
.pl-sq:not(#_) .adm-card img{border-radius:0 !important}
.pl-sq h1,.pl-sq h2{color:#1f3d2b}
.pl-sq:not(#_) h1{display:inline-block;border-bottom:3px solid #c9a24a;padding-bottom:6px;border-radius:0 !important}
.pl-sq .pc-title{color:#1f3d2b !important}
.pl-sq .pc-title{padding-left:0 !important;font-size:17px !important}
.pl-sq .pc-title::before{display:none}
.pl-sq:not(#_) .adm-card .pc-img,.pl-sq:not(#_) .adm-card .pc-img>div{border-radius:0 !important}
.ed-sq input:not([type=checkbox]):not([type=radio]):not([type=color]):focus-visible,.ed-sq textarea:focus-visible,.ed-sq select:focus-visible{outline:2px solid #1f3d2b;outline-offset:-1px}
.ab-bar{display:flex;align-items:center;flex-wrap:wrap;gap:2px;margin-top:10px;padding:4px;border:1px solid #efe8dc;border-radius:11px;background:#faf7f2}
.ab-grp{display:flex;align-items:center;gap:2px;min-width:0}
.ab-grp-main{flex:1 1 100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
.ab-grp-main .ab{flex-direction:column;gap:4px;height:auto;min-height:52px;padding:7px 4px;font-size:12.5px}
.ab svg{flex-shrink:0}
.ab-grp-icons{flex:1 1 100%;justify-content:flex-end;margin-top:2px;padding-top:2px;border-top:1px solid #efe8dc}
.ab-ghost{border-color:transparent;background:transparent;height:34px;padding:0 10px;color:#5c5245}
.ab-ghost:hover:not(:disabled){background:#fff;border-color:#e4dccf}
.ab-icon{width:34px;padding:0}
.ab-on{background:#fbe7c6;color:#8a5a12}
.ab-danger:hover:not(:disabled){background:#fdf0ee;border-color:#f3d1cc;color:#b42318}
.ab-sep{flex:1}
.ab:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.adm-header{position:sticky;top:0;z-index:50;background:#1f3d2b;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.adm-top{max-width:1200px;margin:0 auto;padding:12px 20px;display:flex;align-items:center;gap:10px}
.adm-actions{display:flex;gap:6px}
.hb{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 12px;border-radius:9px;border:1px solid rgba(255,255,255,.28);background:transparent;color:#fff;font-family:inherit;font-size:13.5px;font-weight:500;cursor:pointer;text-decoration:none;white-space:nowrap}
.hb:hover:not(:disabled){background:rgba(255,255,255,.1)}
.hb:disabled{opacity:.4;cursor:default}
.hb-save{background:rgba(255,255,255,.12);border-color:transparent;font-weight:600;color:rgba(255,255,255,.6)}
.hb-save.on{background:#e8c77a;color:#1f3d2b}
.hb-save.on:hover{background:#f0d48f}
.adm-status{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:4px 10px;border-radius:999px;background:#fbe7c6;color:#8a5a12;white-space:nowrap;min-width:0;overflow:hidden}
.adm-status-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.adm-status.ok{background:#d9f2e0;color:#1f5f35}
.ed-float{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e9c98f;box-shadow:0 10px 30px rgba(0,0,0,.18);border-radius:999px;padding:8px 10px 8px 16px;max-width:calc(100vw - 24px);box-sizing:border-box}
.ed-float-t{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:#8a5a12;white-space:nowrap}
.ed-float .ab{white-space:nowrap}
@media (max-width:640px){.ed-float{left:12px;right:12px;transform:none;border-radius:16px;padding:8px;justify-content:space-between}.ed-float-t{display:none}.ed-float .ab{flex:1;justify-content:center;padding-left:6px;padding-right:6px}}
@media (max-width:360px){.hide-xs{display:none}.adm-top>.adm-status.adm-status-btn{flex:0 0 40px;min-width:40px;justify-content:center}.ed-float{gap:6px}.ed-float .ab{flex:1 1 auto;min-width:0;font-size:12px;gap:4px;padding-left:4px;padding-right:4px}}
.adm-status-btn{border:1px solid #e9c98f;cursor:pointer;font:inherit;font-size:12px}
.adm-status-btn .adm-undo{font-weight:700;border-left:1px solid #e0b878;padding-left:6px}
.adm-status-btn:hover{background:#f6d49c}
.adm-status.err{background:#fde2df;color:#a3352a;font-weight:600}
.adm-errbar{display:none;background:#fde2df;color:#8f2a20;font-size:13px;font-weight:600;line-height:1.4;padding:8px 16px;overflow-wrap:anywhere}
.up-btn:focus-visible{outline:2px solid #1f3d2b;outline-offset:2px}
.adm-dot{width:7px;height:7px;border-radius:50%;background:#d97706}
.adm-tabs{background:#f5f1eb;border-bottom:1px solid #e4dccf}
.adm-tabs-in{max-width:1200px;margin:0 auto;padding:0 20px;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.adm-tabs-in::-webkit-scrollbar{display:none}
.tab{display:inline-flex;align-items:center;gap:8px;padding:14px 12px 11px;border:none;border-bottom:3px solid transparent;background:transparent;cursor:pointer;font-family:inherit;font-size:14px;white-space:nowrap;color:#6b5e4b;flex-shrink:0}
.tab:hover{color:#1f3d2b}
.tab.on{color:#1f3d2b;font-weight:600;border-bottom-color:#1f3d2b}
.tab-short{display:none}
.adm-mark{width:38px;height:38px;border-radius:10px;background:#e8c77a;color:#1f3d2b;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.ab-del{color:#b42318;border-color:#f3d1cc;background:#fff}
.ab-del:hover:not(:disabled){background:#fdf0ee;border-color:#eeb8b0}
.ed-head{display:flex;align-items:center;gap:12px 14px;flex-wrap:wrap;margin-bottom:20px}
.ed-title{order:3;flex:1 1 100%;min-width:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ed-title h1{margin:0;font-size:24px;color:#1f3d2b;line-height:1.3;overflow-wrap:anywhere}
.ed-badge{font-size:12px;font-weight:600;padding:4px 10px;border-radius:999px;background:#fbe7c6;color:#8a5a12}
.ed-actions{order:2;margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
/* tablet / desktop: all sections stay visible (they wrap onto a second row instead of scrolling out of sight) */
@media (min-width:641px){.adm-tabs-in{flex-wrap:wrap;overflow:visible;column-gap:2px}.tab{padding-left:8px;padding-right:8px}}
@media (max-width:900px){.hb-l{display:none}.hb{padding:0;width:36px}.hb-save{width:auto;padding:0 14px}}
/* phones + tablets: a failed save is shown in full on its own line, so it never pushes Save off the screen */
@media (max-width:1024px){.adm-status.err{display:none}.adm-errbar{display:block}}
@media (max-width:640px){
  .pc-img{height:150px!important}
  .pc-body{padding:14px!important}
  .pc-title{font-size:16px!important}
  .pc-meta{margin-top:6px!important;font-size:13px!important;gap:12px!important}
  .pc-dates{margin-top:6px!important;font-size:12.5px!important}
  .pc-row{margin-top:12px!important}
  .pc-save{display:none!important}
  .pc-move{margin-top:8px!important}
  .pc-hint{display:none}
  .pc-add{width:100%}
  .kind-tabs > span{font-size:12px!important;margin-left:0!important;flex-basis:100%}
  .st-ed summary{font-size:14px;padding:12px 14px!important}
  .adm-top{padding:10px 12px;gap:6px}
  .adm-brand>span:last-child{display:none!important}
  .adm-top{min-width:0}
  .adm-top>*{flex-shrink:0}
  .adm-mark{width:34px;height:34px}
  .adm-actions{gap:4px}
  .hb{width:40px;height:40px}
  .hb-save{width:auto;padding:0 14px}
  .ed-head{gap:10px}
  .ed-title{min-width:100%;order:2}
  .ed-title h1{font-size:19px}
  .ed-actions{order:3;width:100%;display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
  .ed-actions>*{grid-column:span 2}
  .ed-actions>:nth-child(1),.ed-actions>:nth-child(2){grid-column:span 3}
  .ed-actions .ab{padding:0 8px}
  .ed-actions .ab-primary{grid-column:1/-1;height:44px}
  .ed-actions .ab-del{grid-column:1/-1}
  .hide-sm{display:none}
  .adm-status{padding:4px 7px}
  .adm-top>.adm-status{flex:0 1 auto;min-width:0}
  .adm-tabs-in{padding:8px 12px;gap:6px}
  .tab{padding:0 14px;min-height:40px;border:1px solid #e4dccf;border-radius:999px;background:#fff;font-size:14px}
  .tab.on{background:#1f3d2b;color:#fff;border-color:#1f3d2b}
  .tab-full{display:none}.tab-short{display:inline}
  /* iPhone zooms into inputs smaller than 16px — keep every field at 16px */
  input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:16px!important}
  main{padding:16px 12px 48px!important}
  .slug-box{flex-direction:column}
  .slug-box>span{padding:7px 14px!important;border-right:0!important}
  /* phones: every line of a table is a small card, so nothing has to be pushed sideways */
  .t-cards{min-width:0!important}.t-cards,.t-cards tbody{display:block}.t-cards thead{display:none}
  .t-cards tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;padding:14px 0}
  .t-cards td{display:block;padding:0!important;text-align:left!important;white-space:normal!important;overflow-wrap:anywhere}
  .t-cards td::before{content:attr(data-l);display:block;margin-bottom:2px;font-size:13px;font-weight:400;color:#6b5e4b}
  .t-cards td:is(.all,.row){grid-column:1/-1}.t-cards td.all::before{content:none}.t-cards td:empty,.t-cards td.act:not(:has(button)){display:none}
  .t-cards td.act{display:flex;gap:8px}.t-cards td.act .ab{flex:1}
  .adm-status-btn{min-height:40px;padding:0 8px!important;border-radius:9px}.adm-status-btn .adm-dot{display:none}.adm-status-btn .adm-undo{border-left:0;padding-left:0}
  /* number boxes: two side by side */
  .t2{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}
  .t2>div{padding:14px!important}
  .t2>div>div:nth-child(2){font-size:22px!important}
  main h1{font-size:22px!important}
}
/* comfortable touch targets — phones, tablets and any touch screen */
@media (max-width:1024px),(pointer:coarse){
  main button:not(.tab){min-height:40px!important}
  main .drag-h,main .img-ctl{min-width:40px!important}
  main :is(input:not([type=checkbox],[type=radio],[type=file],[type=color]),select){min-height:42px}
  main label:has(>input[type=checkbox]){min-height:40px;box-sizing:border-box}
  .up-btn{min-height:40px;display:inline-flex!important;align-items:center}
  .ab{height:42px}
  .ab-ghost{height:40px}
  .ab-icon{width:40px}
  .hb{min-width:40px;min-height:40px}
  .img-ctl{min-width:36px;min-height:34px;font-size:15px!important}
  main button:not(.img-ctl):not(.tab){min-height:40px}
  /* availability calendar: dates are tapped to block/unblock, so make them finger-sized */
  main button[title="Available"],main button[title="Booked"],main button[title="Past"]{min-height:40px;font-size:14px!important}
  main button[aria-label^="Prev"],main button[aria-label^="Next"],main button:is([title=""]){min-width:40px}
}
@media (max-width:480px){.adm-brand{display:none}}
`

function reorder<T>(arr: T[], from: number, to: number): T[] {
  const a = [...arr]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a
}
// Native HTML5 drag & drop: returns props to spread on each draggable item
/** Property cards: 3 in a row (tablet 2, phone 1), more cards go on in the next row */
const CARDS_CSS = `
.adm-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;padding:16px 0 18px}
.adm-row>.adm-card{min-width:0;box-sizing:border-box}
@media (max-width:1023px){.adm-row{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}}
@media (max-width:640px){
  .adm-row{grid-template-columns:minmax(0,1fr);gap:14px;padding:12px 0 14px}
  .adm-row .pc-img{height:180px!important}
  .adm-row .pc-title{overflow-wrap:anywhere}
  .adm-row .pc-row .ab{height:46px}
}
/* phones: all six actions in one line, so a card is shorter */
@media (min-width:350px) and (max-width:640px){
  .adm-row .ab-bar{flex-wrap:nowrap}
  .adm-row .ab-grp-main{flex:1 1 0}
  .adm-row .ab-grp-main .ab{padding:7px 2px;font-size:12px}
  .adm-row .ab-grp-icons{flex:0 0 auto;margin:0;padding:0 0 0 2px;border-top:0;border-left:1px solid #efe8dc;gap:0}
}
`
const CardGrid = ({ children }: { children: React.ReactNode }) => <><style dangerouslySetInnerHTML={{ __html: CARDS_CSS }} /><div className="adm-row">{children}</div></>

function useDragSortProps<T>(items: T[], onChange: (v: T[]) => void) {
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  return (i: number) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { setDrag(i); e.dataTransfer.effectAllowed = 'move' },
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (over !== i) setOver(i) },
    onDragEnd: () => { setDrag(null); setOver(null) },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (drag !== null && drag !== i) onChange(reorder(items, drag, i)); setDrag(null); setOver(null) },
    style: { opacity: drag === i ? 0.4 : 1, outline: over === i && drag !== i ? '3px dashed #1f3d2b' : 'none', outlineOffset: 2, cursor: 'grab' } as React.CSSProperties,
  })
}


function Field({ label, value, onChange, area, inputProps }: { label: string; value: string | number; onChange: (v: string) => void; area?: boolean; inputProps?: React.InputHTMLAttributes<HTMLInputElement> }) {
  const id = useId()
  return (
    <div>
      <label style={S.label} htmlFor={id}>{label}</label>
      {area
        ? <textarea id={id} style={{ ...S.input, minHeight: 110 }} value={value} onChange={e => onChange(e.target.value)} />
        : <input id={id} {...inputProps} style={{ ...S.input, ...inputProps?.style }} value={value} onChange={e => onChange(e.target.value)} />}
    </div>
  )
}

// multi-line box with grey placeholder (empty = website uses the default text)
function TextBox({ label, value, onChange, placeholder, max }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; max?: number }) {
  const id = useId()
  return (
    <div>
      <label style={S.label} htmlFor={id}>{label}</label>
      <textarea id={id} style={{ ...S.input, minHeight: 110 }} value={value} placeholder={placeholder} maxLength={max} onChange={e => onChange(e.target.value)} />
    </div>
  )
}

// whole number between 0 and max. 2.5 or -3 stays as typed with a message, and Save stops (checkBeforeSave)
const wholeNumber = (v: string, max = 100) => typedCount(v, max)
/** Message under a number box */
const Wrong = ({ v, money }: { v: unknown; money?: boolean }) => { const m = storedProblem(v, money); return m ? <span role="alert" style={{ display: 'block', color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>⚠ {m}</span> : null }
/** A price text needs a number, or says that guests should ask */
const PRICE_WRONG = 'the price needs a number, e.g. ₹10,000 (or “On request”)'
const FROM_PRICING = 'Made from the numbers in the Pricing section. Change them there.'
const okPrice = (v?: string) => !v?.trim() || /\d/.test(v) || /request|call|ask|contact|enquir/i.test(v)
const plural = (n: unknown, one: string) => `${n} ${one}${Number(n) === 1 ? '' : 's'}`

/** Rating can be cleared and retyped; it is clamped to 1–5 when the field is left */
function RatingField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [t, setT] = useState(String(value)), [note, setNote] = useState('')
  useEffect(() => { setT(String(value)) }, [value])
  const commit = () => {
    const n = t.trim() === '' || !Number.isFinite(Number(t)) ? value : Math.min(5, Math.max(1, Math.round(Number(t))))
    setT(String(n)); if (n !== value) onChange(n)
  }
  return <div><Field label="Rating (1–5)" value={t} inputProps={{ inputMode: 'numeric', onBlur: commit }}
    onChange={typed => { if (/[.,]/.test(typed)) return setNote(`Only whole stars from 1 to 5. “${typed.trim()}” is not used, the rating stays ${value}.`); setNote(''); const v = typed.replace(/[^1-5]/g, '').slice(-1); setT(v); const n = Number(v); if (v.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 5 && n !== value) onChange(n) }} />
    {note && <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>⚠ {note}</p>}</div>
}

function PageHead({ title, text }: { title: string; text: string }) {
  return <div className="pg-head"><h1>{title}</h1><p>{text}</p></div>
}
/** On/off switch with the word beside it */
function Toggle({ on, onChange, name, title, className = '', children }: { on: boolean; onChange: () => void; name: string; title?: string; className?: string; children: React.ReactNode }) {
  return <label className={`tg ${className}${on ? '' : ' off'}`} title={title}><input type="checkbox" role="switch" aria-label={name} checked={on} onChange={onChange} />{children}</label>
}
/** First card of a home page section: is it on the website? */
function ShowSection({ on, onChange, keeps }: { on: boolean; onChange: () => void; keeps: string }) {
  return <label className={'sec-show' + (on ? '' : ' off')} style={{ ...S.card, padding: '18px 22px' }}><div><b>Show this section on the website</b><small>{on ? 'Visible on the home page.' : `Hidden. ${keeps} stay saved here.`}</small></div><input type="checkbox" role="switch" aria-label="Show this section on the website" checked={on} onChange={onChange} /></label>
}

type Meta = { name?: string; code?: string }
function PhotoButtons({ label, accept, multiple, busy, onFiles, onPick }: { label: string; accept: string; multiple?: boolean; busy?: boolean; onFiles: (f: File[]) => void; onPick: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  // a <label> around a hidden file input: make it reachable and usable from the keyboard too
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8 }}>
      <label className="up-btn" role="button" tabIndex={0} aria-busy={busy} style={{ ...S.btn, display: 'inline-block' }}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ref.current?.click() } }}>
        {label}
        <input ref={ref} type="file" hidden disabled={busy} accept={accept} multiple={multiple} onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) onFiles(f) }} />
      </label>
      <button type="button" className="up-btn" style={S.btn} disabled={busy} onClick={onPick}>Choose from S3</button>
    </span>
  )
}

/** For a place that holds one photo or video */
function UploadButton({ label, accept = 'image/*', onUrl, property, meta }: { label: string; accept?: string; onUrl: (u: string) => void; property?: string; meta?: Meta }) {
  const [busy, setBusy] = useState('')
  const done = useRef(onUrl); done.current = onUrl // an upload takes seconds: put the photo into what is on the screen when it ends, not when it began
  const run = async (text: string, get: () => Promise<string>) => { setBusy(text); try { const u = await get(); if (u) done.current(u) } finally { setBusy('') } }
  return <PhotoButtons label={busy || label} accept={accept} busy={!!busy} onFiles={f => run('Uploading…', () => uploadPhoto(f[0], { property, meta }))}
    onPick={() => run(label, async () => (await pickFromS3({ property, meta, video: accept.startsWith('video') }))[0] ?? '')} />
}

/** For a list: photos are uploaded in the background, more can be added meanwhile. grid = show them here (a list with its own grid does that itself) */
function AddPhotos({ label, accept = 'image/*', grid, to }: { label: string; accept?: string; grid?: boolean; to: PhotoList }) {
  const jobs = useUploadList(to)
  const now = useRef(to); now.current = to
  return (
    <div>
      {grid && jobs.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, marginBottom: 10 }}><UploadTiles list={to.id} /></div>}
      <PhotoButtons label={label} accept={accept} multiple onFiles={f => uploadInBackground(f, now.current)}
        onPick={async () => { const u = await pickFromS3({ ...to, multiple: true, video: accept.startsWith('video') }); if (u.length) now.current.add(u) }} />
      <UploadNotes list={to.id} />
    </div>
  )
}

function SingleMedia({ label, value, onChange, video, property, meta }: { label: string; value: string; onChange: (v: string) => void; video?: boolean; property?: string; meta?: { name?: string; code?: string } }) {
  const id = useId()
  return (
    <div>
      <label style={S.label} htmlFor={id}>{label}</label>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {value && (video
          ? <video src={value} style={{ width: 120, height: 160, objectFit: 'cover', borderRadius: 8, background: '#000' }} muted />
          : <img src={small(value, 640)} alt="" loading="lazy" style={{ width: 120, height: 80, objectFit: 'cover', borderRadius: 8 }} />)}
        <UploadButton label={video ? 'Upload video' : 'Upload image'} accept={video ? 'video/*' : 'image/*'} property={property} meta={meta} onUrl={onChange} />
      </div>
      <input id={id} style={{ ...S.input, marginTop: 6 }} placeholder="…or paste a URL / path" value={value} onChange={e => onChange(e.target.value)} />
    </div>
  )
}

/** One photo's alt text box (what the photo shows, for Google) */
function AltField({ value, onChange, disabled, note, label = 'Photo description (alt text, for Google search)' }: { value: string; onChange: (v: string) => void; disabled?: boolean; note?: string; label?: string }) {
  const id = useId()
  return (
    <div style={{ marginTop: 8 }}>
      <label htmlFor={id} style={S.label}>{label}</label>
      <textarea id={id} rows={2} maxLength={ALT_MAX} value={value} disabled={disabled} title={ALT_HINT}
        placeholder={disabled ? 'Add a photo first' : `e.g. ${ALT_EXAMPLES[0]}`}
        onChange={e => onChange(e.target.value.replace(/\s*\n\s*/g, ' ').trimStart())}
        style={{ ...S.input, width: '100%', boxSizing: 'border-box', resize: 'vertical', borderColor: value.trim() || disabled ? undefined : '#f59e0b' }} />
      {note && <p style={{ fontSize: 12, color: '#6b5e4b', margin: '4px 0 0' }}>{note}</p>}
    </div>
  )
}

function ImageList({ id, add, title, label, images, onChange, property, meta, alts, onAltsChange, head }: { /** name of this list, the same whenever it is shown */ id: string; /** adds photos to the newest content, also when this list is not on the screen any more */ add: (u: string[]) => void; title?: string; head?: boolean; label: string; images: string[]; onChange: (v: string[]) => void; property?: string; meta?: { name?: string; code?: string }; alts?: Record<string, string>; onAltsChange?: (v: Record<string, string>) => void }) {
  const setAlt = (src: string, text: string) => { const next = { ...(alts ?? {}) }; if (text) next[src] = text; else delete next[src]; onAltsChange?.(next) }
  const missing = onAltsChange ? images.filter(s => !alts?.[s]?.trim()).length : 0
  const move = (i: number, d: number) => { const a = [...images]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange(a) }
  const dnd = useDragSortProps(images, onChange)
  return (
    <div>
      {head ? <CardHead title={`${label} (${images.length})`} hint="Drag to reorder · the first photo shows first" /> : <div style={S.label}>{label} ({images.length}) — drag photos to reorder, first photo shows first</div>}
      {onAltsChange && images.length > 0 && (
        <p style={{ fontSize: 13, color: '#555', margin: '0 0 10px' }} title={ALT_HINT}>
          ✍️ Under each photo, write what it shows (alt text, for Google search). {missing ? <b style={{ color: '#b45309' }}>{missing} photo{missing > 1 ? 's' : ''} without a description.</b> : <b style={{ color: G }}>All photos described ✓</b>}
        </p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${onAltsChange ? 170 : 130}px, 1fr))`, gap: 10 }}>
        {images.map((src, i) => (
          <div key={src + i} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div {...dnd(i)} style={{ ...dnd(i).style, border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', background: '#fafafa', position: 'relative' }}>
            <span style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(0,0,0,0.6)', color: 'white', fontSize: 12, padding: '1px 6px', borderRadius: 999 }}>{i + 1}</span>
            <img src={small(src, 640)} alt="" loading="lazy" draggable={false} style={{ width: '100%', height: 90, objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: 4 }}>
              <button className="img-ctl" style={{ ...S.btn, padding: '2px 8px' }} title="Move left" aria-label={`Move photo ${i + 1} left`} onClick={() => move(i, -1)}>←</button>
              <button className="img-ctl" style={{ ...S.danger, padding: '2px 8px' }} title="Remove" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(images.filter((_, k) => k !== i))}>✕</button>
              <button className="img-ctl" style={{ ...S.btn, padding: '2px 8px' }} title="Move right" aria-label={`Move photo ${i + 1} right`} onClick={() => move(i, 1)}>→</button>
            </div>
          </div>
            {/* outside the draggable card, so selecting text never starts a photo drag */}
            {onAltsChange && (
              <textarea rows={2} maxLength={ALT_MAX} value={alts?.[src] ?? ''} title={ALT_HINT}
                placeholder={`e.g. ${ALT_EXAMPLES[i % ALT_EXAMPLES.length]}`} aria-label={`Description of photo ${i + 1} (alt text)`}
                onChange={e => setAlt(src, e.target.value.replace(/\s*\n\s*/g, ' ').trimStart())}
                style={{ ...S.input, display: 'block', width: '100%', fontSize: 12, padding: '4px 6px', resize: 'vertical', boxSizing: 'border-box', borderColor: alts?.[src]?.trim() ? '#e5e7eb' : '#f59e0b' }} />
            )}
          </div>
        ))}
        <UploadTiles list={id} />
      </div>
      <div style={{ marginTop: 8 }}><AddPhotos label="+ Add photos" to={{ id, add, title, property, meta, have: images }} /></div>
    </div>
  )
}

/** A change to the room categories updates everything that depends on them, so the website never shows old info:
 *  starting price + card price (cheapest room), guests (most per room), 1 bedroom / 1 washroom,
 *  and the property's photos / amenities (a room's photo or amenity is added; one no room has any more is removed). */
const uniqStr = (a: string[]) => a.filter((x, i) => x && a.indexOf(x) === i)
/** New photos at the end; one that is in the list is not added again (what the list holds stays as it is) */
const plusPhotos = (now: string[], add: string[]) => [...now, ...uniqStr(add).filter(u => !now.includes(u))]
function syncRooms(p: PropertyItem, v: RoomType[]): PropertyItem {
  const old = p.roomTypes ?? []
  const was = (k: 'images' | 'amenities') => uniqStr(old.flatMap(r => r[k] ?? []))
  const now = (k: 'images' | 'amenities') => uniqStr(v.flatMap(r => r[k] ?? []))
  const merge = (cur: string[], k: 'images' | 'amenities') => {
    const gone = was(k).filter(x => !now(k).includes(x))
    return uniqStr([...cur.filter(x => !gone.includes(x)), ...now(k)])
  }
  const images = merge(p.images, 'images')
  const q: PropertyItem = { ...p, roomTypes: v, images, amenities: merge(p.amenities, 'amenities') }
  if (p.coverImage && !images.includes(p.coverImage) && was('images').includes(p.coverImage)) q.coverImage = images[0] ?? ''
  if (!p.coverImage && images[0]) q.coverImage = images[0]
  if (q.imageAlts) q.imageAlts = Object.fromEntries(Object.entries(q.imageAlts).filter(([src]) => images.includes(src) || src === q.coverImage))
  const prices = v.map(r => r.price).filter(n => Number.isInteger(n) && n > 0)
  if (prices.length) {
    q.price = `Starting From ₹${Math.min(...prices).toLocaleString('en-IN')}`
    q.cardPrice = `${q.price} / night`
  }
  if (v.length) {
    const g = Math.max(...v.map(r => (Number.isInteger(r.guests) && r.guests) || 2))
    q.guests = `${g} Guest${g === 1 ? '' : 's'}`; q.bedrooms = 1; q.bathrooms = 1; q.showPool = false
  }
  return q
}

const roomKey = (p?: PropertyItem) => JSON.stringify((p?.roomTypes ?? []).map(r => [r.price, r.count, r.guests]))
/** Price, number of rooms and guests of every room category: '' or what is missing. A new category may wait for its price (Admin → Pricing); one that had a price (old) keeps needing one */
const roomNumbers = (l: RoomType[], old: RoomType[] = []) => {
  for (const [i, r] of Array.from(l.entries())) for (const [v, what, money] of [[r.price, 'a price per night', true], [r.count, 'the number of rooms (1 or more)', false], [r.guests, 'the guests per room (1 or more)', false]] as const)
    if (storedProblem(v, money) || (!(v > 0) && (!money || (old.find(o => o.name === r.name) ?? (old.length === l.length ? old[i] : undefined))?.price))) return `Enter ${what} for “${r.name.trim() || 'the room category'}”.`
  return ''
}
/** Hotel room categories (Standard, Deluxe, …): price per night, number of rooms, guests, short features line */
// only: index of the room picked in the Availability tabs → just that room is shown (to edit); undefined/-1 = whole hotel: all rooms + add
/** Photos that arrive for a room category: by its place, or by its name when the categories were moved; gone → to the property */
function addToRoom(p: PropertyItem, i: number, name: string, u: string[]): PropertyItem {
  const rooms = p.roomTypes ?? [], at = rooms[i]?.name === name ? i : rooms.findIndex(r => r.name === name), k = at >= 0 ? at : i
  return rooms[k] ? syncRooms(p, rooms.map((r, x) => (x === k ? { ...r, images: plusPhotos(r.images ?? [], u) } : r))) : { ...p, images: plusPhotos(p.images, u) }
}
function RoomTypesEditor({ items, onChange, property, meta, only = -1, onShowAll, onPhotos, onPricing }: { items: RoomType[]; onChange: (v: RoomType[]) => void; onPhotos: (room: number, name: string, u: string[]) => void; property?: string; meta?: { name?: string; code?: string }; only?: number; onShowAll?: () => void; onPricing: () => void }) {
  const [open, setOpen] = useState<number | null>(null)
  const single = only >= 0 && only < items.length
  const up = (i: number, p: Partial<RoomType>) => onChange(items.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const num = typedCount
  const total = items.reduce((n, r) => n + (Number(r.count) || 0), 0)
  const row = (r: RoomType, i: number, handle: React.ReactNode) => (
          <div style={{ border: '1px solid #eee', borderRadius: 10, padding: 16, marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
              {handle}
              <input style={{ ...S.input, fontWeight: 600 }} aria-label={`Room category ${i + 1} name`} placeholder="e.g. Deluxe" maxLength={60} value={r.name} onChange={e => up(i, { name: e.target.value })} />
              {!single && <button style={S.danger} aria-label={`Remove room category ${i + 1}`} onClick={() => onChange(items.filter((_, k) => k !== i))}>✕</button>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12 }}>Price / night<div style={{ ...S.input, marginTop: 9, background: '#f7f3ec' }}>{typeof r.price === 'number' && r.price > 0 ? `₹${r.price.toLocaleString('en-IN')}` : 'Not set'}</div></div>
              <label style={{ fontSize: 12 }}>Number of rooms<input style={S.input} inputMode="numeric" value={r.count || ''} onChange={e => up(i, { count: num(e.target.value, 1000) })} /><Wrong v={r.count} /></label>
              <label style={{ fontSize: 12 }}>Guests per room<input style={S.input} inputMode="numeric" value={r.guests || ''} onChange={e => up(i, { guests: num(e.target.value, 50) })} /><Wrong v={r.guests} /></label>
            </div>
            <input style={S.input} aria-label={`Room category ${i + 1} features`} placeholder="Optional: King bed · City view · Bathtub" maxLength={300} value={r.features ?? ''} onChange={e => up(i, { features: e.target.value })} />
            <button style={{ ...S.btn, marginTop: 8 }} onClick={() => setOpen(open === i ? null : i)} disabled={single}>
              {open === i || single ? '▾' : '▸'} Photos ({(r.images ?? []).length}) & amenities ({(r.amenities ?? []).length}) of {r.name.trim() || 'this room'}
            </button>
            {(open === i || single) && (
              <div style={{ marginTop: 10, display: 'grid', gap: 12 }}>
                <ImageList label={`${r.name.trim() || 'Room'} photos (first = this room's cover)`} id={`p${property}:room${i}`} title={`${meta?.name ?? ''} · ${r.name}`} add={u => onPhotos(i, r.name, u)} images={r.images ?? []} property={property} meta={meta} onChange={v => up(i, { images: v })} />
                <StringList label={`${r.name.trim() || 'Room'} amenities`} items={r.amenities ?? []} onChange={v => up(i, { amenities: v })} />
              </div>
            )}
          </div>
)
  return (
    <div role="group" aria-label="Room categories">
      <CardHead title="Room categories" hint={[items.length ? `${total} room${total === 1 ? '' : 's'} in total` : '', items.length > 1 && !single ? 'drag ⠿ to reorder' : ''].filter(Boolean).join(' · ') || undefined} />
      <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 8px' }}>Shown on the property page as price cards, in the enquiry form and in the room calendars. Leave empty for farmhouses.</p>
      {single
        ? <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#eef5f0', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: G }}>
            Editing only <b>{items[only].name || `Room ${only + 1}`}</b> (picked in Availability above).
            {onShowAll && <button type="button" onClick={onShowAll} style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', fontWeight: 600 }}>🏨 Show all rooms / add a room</button>}
          </div>
          {row(items[only], only, null)}
        </>
        : <SortableRows items={items} onChange={onChange} name="Room category">{(r, i, handle) => row(r, i, handle)}</SortableRows>}
      <button style={{ ...S.btn, marginRight: 8 }} onClick={onPricing}>Change prices in Pricing</button>
      {!single && <button style={S.btn} onClick={() => { let n = 'New Room', k = 2; while (items.some(r => r.name.trim().toLowerCase() === n.toLowerCase())) n = `New Room ${k++}`; onChange([...items, { name: n, price: 0, count: 1, guests: 2, features: '', images: [], amenities: [], bookedDates: [] }]); setOpen(items.length) }}>+ Add room category</button>}
      {(() => {
        const names = items.map(r => r.name.trim().toLowerCase())
        const msg = names.some(n => !n) ? 'Every room category needs a name.' : names.some((n, i) => names.indexOf(n) !== i) ? 'Two room categories have the same name — give each a different name.' : roomNumbers(items)
        const open = items.filter(r => !r.price).map(r => r.name.trim())
        return msg ? <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '8px 0 0' }}>⚠ {msg}</p> : open.length ? <p style={{ color: '#8a5a00', fontSize: 13, margin: '8px 0 0' }}>No price yet: {open.join(', ')}. Guests see “Price on request” until you set it in the Pricing section.</p> : <p style={{ color: '#6b5e4b', fontSize: 12, margin: '8px 0 0' }}>Price, card price, guests, photos and amenities of the property update automatically from these rooms.</p>
      })()}
    </div>
  )
}

// card heading used on the edit page: big title + a small grey hint on the same line
function CardHead({ title, hint }: { title: React.ReactNode; hint?: React.ReactNode }) {
  return <div className="ed-ch"><h3>{title}</h3>{hint && <span>{hint}</span>}</div>
}

function StringList({ label, items, onChange, head }: { label: string; items: string[]; onChange: (v: string[]) => void; head?: boolean }) {
  return (
    <div role="group" aria-label={label}>
      {head ? <CardHead title={label} hint={items.length > 1 ? 'Drag ⠿ to reorder' : undefined} /> : <div style={S.label}>{label}{items.length > 1 ? ' — drag ⠿ to reorder' : ''}</div>}
      <SortableRows items={items} onChange={onChange} name={label}>
        {(it, i, handle) => (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center' }}>
            {handle}
            <LineBox style={S.input} aria-label={`${label} ${i + 1}`} value={it} onText={v => onChange(items.map((x, k) => k === i ? v : x))} />
            <button style={S.danger} aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(items.filter((_, k) => k !== i))}>✕</button>
          </div>
        )}
      </SortableRows>
      <button style={S.btn} onClick={() => onChange([...items, ''])}>+ Add</button>
    </div>
  )
}

/** Tags & sections: Farmhouse, Airbnb, Villa, Hotel and any tags the admin adds. Tag on the cards + section on the website — all editable */
function StayTypesEditor({ value, onChange, counts, onRemoveTag, onHideTag }: { onHideTag: (k: StayKind) => void; value: StayView; onChange: (v: StayTypes) => void; counts: Record<string, number>; onRemoveTag: (k: StayKind) => void }) {
  const [newName, setNewName] = useState(''), [note, setNote] = useState<{ bad: boolean; text: string } | null>(null)
  const plain = (v: StayView): StayTypes => ({ farm: v.farm, hotel: v.hotel, splitSections: v.splitSections, extra: v.extra, trash: v.trash ?? [] })
  const put = (k: StayKind, patch: Partial<StayKindSettings>) => {
    const base = plain(value)
    if (k === 'farm' || k === 'hotel') onChange({ ...base, [k]: { ...base[k], ...patch } })
    else onChange({ ...base, extra: value.extra.map(e => (e.id === k ? { ...e, ...patch } : e)) })
  }
  const addTag = () => {
    const name = newName.trim().replace(/\s+/g, ' '), same = (e: StayKindSettings) => [e.one, e.label].some(x => x.trim().toLowerCase() === name.toLowerCase())
    if (!name) return setNote({ bad: true, text: 'Type the name of the new tag first.' })
    if (value.list.some(same)) return setNote({ bad: true, text: `There is already a tag “${name}”. Choose another name.` })
    if ((value.trash ?? []).some(same)) return setNote({ bad: true, text: `“${name}” was deleted earlier. Restore it in Recovery, or choose another name.` })
    if (value.list.filter(e => e.custom).length >= 20) return setNote({ bad: true, text: 'At most 20 tags of your own. Delete one you do not need first.' })
    const id = newTagId(name, [...value.extra, ...(value.trash ?? [])].map(e => e.id)) // never the id of a deleted tag: that one could not be restored any more
    onChange({ ...plain(value), extra: [...value.extra, { id, ...NEW_TAG_DEFAULTS, ...newTagColors(value.list.map(e => e.color)), label: name, one: name }] })
    setNewName(''); setNote({ bad: false, text: `Tag “${name}” added ✓ Now click Save changes at the top to keep it.` })
  }
  const moveTag = (k: StayKind, d: number) => {
    const a = [...value.extra]; const i = a.findIndex(e => e.id === k); const j = i + d
    if (i < 0 || j < 0 || j >= a.length || isDefaultTag(a[j].id)) return
    ;[a[i], a[j]] = [a[j], a[i]]; onChange({ ...plain(value), extra: a })
  }
  const defaultsOf = defaultsOfKind
  const shownN = value.list.filter(k => !k.hidden).length
  const color = (k: StayKind, v: StayKindSettings, field: 'color' | 'soft', label: string) => (
    <div>
      <div style={S.label}>{label}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="color" aria-label={`${v.one} ${label.toLowerCase()} (picker)`} value={HEX.test(v[field]) ? v[field] : defaultsOf(k)[field]} onChange={e => put(k, { [field]: e.target.value })} style={{ width: 44, height: 40, padding: 2, border: '1px solid #e2d8c6', borderRadius: 8, background: 'white', cursor: 'pointer', flexShrink: 0 }} />
        <input style={S.input} aria-label={`${v.one} ${label.toLowerCase()} (code like #1f6b3a)`} value={v[field]} onChange={e => put(k, { [field]: e.target.value.trim() })} />
      </div>
      {!HEX.test(v[field]) && <p style={{ color: '#b91c1c', fontSize: 12, margin: '4px 0 0' }}>Use a colour like #1f6b3a (default is used until fixed)</p>}
    </div>
  )
  return (
    <details className="st-ed" style={{ ...S.card, padding: 0, marginBottom: 20 }}>
      <summary style={{ padding: '14px 18px', cursor: 'pointer', fontWeight: 700, color: G, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', listStyle: 'none' }}>
        🎨 Tags & sections
        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
          {value.list.map(k => <span key={k.key} style={{ background: HEX.test(k.color) ? k.color : defaultsOf(k.key).color, color: 'white', fontSize: 12, padding: '3px 10px', borderRadius: 999, opacity: k.hidden ? 0.5 : 1 }}>{k.icon} {k.one}{k.hidden ? ' (hidden)' : ''}</span>)}
        </span>
        <span style={{ marginLeft: 'auto', fontWeight: 400, fontSize: 13, color: '#6b5e4b' }}>Click to customise or add a tag ▾</span>
      </summary>
      <div style={{ padding: '0 18px 18px' }}>
        <label style={{ ...S.label, display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0, fontSize: 14, margin: '4px 0 14px' }}>
          <input type="checkbox" checked={value.splitSections} onChange={e => onChange({ ...plain(value), splitSections: e.target.checked })} />
          Show separate sections on the Gallery page (when properties have 2 or more different tags)
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', background: '#faf8f4', border: '1px dashed #d9cdb8', borderRadius: 12, padding: 14, marginBottom: 16 }}>
          <div style={{ flex: '1 1 220px' }}>
            <label style={S.label} htmlFor="new-tag-name">Add a new tag (e.g. Resort, Cottage, Homestay)</label>
            <input id="new-tag-name" style={S.input} value={newName} maxLength={40} placeholder="Tag name" aria-invalid={!!note?.bad} aria-describedby={note ? 'new-tag-note' : undefined} onChange={e => { setNewName(e.target.value); setNote(null) }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} />
          </div>
          <button style={{ ...S.primary, padding: '11px 18px' }} onClick={addTag}>+ Add tag</button>
          {note && <p id="new-tag-note" role={note.bad ? 'alert' : 'status'} style={{ flexBasis: '100%', margin: 0, fontSize: 14, fontWeight: 600, color: note.bad ? '#b91c1c' : '#1f5f35' }}>{note.text}</p>}
          <p style={{ flexBasis: '100%', margin: 0, fontSize: 13, color: '#6b5e4b' }}>Then open a property and choose this tag as its <b>Property type</b>, or use “Move to…” on a property card. It gets its own section and tab on the website.</p>
        </div>
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          {value.list.map(K => {
            const k = K.key, v: StayKindSettings = K
            const ci = value.extra.findIndex(e => e.id === k)
            return (
              <div key={k} className="st-kind" style={{ border: '1px solid #ece4d6', borderLeft: `5px solid ${HEX.test(v.color) ? v.color : defaultsOf(k).color}`, borderRadius: 12, padding: 14, background: HEX.test(v.soft) ? v.soft : defaultsOf(k).soft }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 15 }}>{K.custom ? 'Your tag' : 'Default tag'} <span style={{ fontWeight: 400, fontSize: 13, color: '#6b5e4b' }}>· {counts[k] ?? 0} {counts[k] === 1 ? 'property' : 'properties'}</span></b>
                  <span style={{ marginLeft: 'auto', background: HEX.test(v.color) ? v.color : defaultsOf(k).color, color: 'white', fontSize: 13, fontWeight: 700, padding: '5px 12px', borderRadius: 999 }}>{v.icon} {v.one}</span>
                </div>
                <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '90px 1fr' }}>
                  <Field label="Icon" value={v.icon} onChange={x => put(k, { icon: x })} />
                  <Field label="Tag text (on cards)" value={v.one} onChange={x => put(k, { one: x })} />
                </div>
                <div style={{ marginTop: 10 }}><Field label="Section title" value={v.label} onChange={x => put(k, { label: x })} /></div>
                <div style={{ marginTop: 10 }}><Field label="Section description" value={v.points} onChange={x => put(k, { points: x })} /></div>
                <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr', marginTop: 10 }}>
                  {color(k, v, 'color', 'Tag colour')}
                  {color(k, v, 'soft', 'Section background')}
                </div>
                <Toggle className="st-show" on={!v.hidden} name={`Show ${v.one} on the website`} onChange={() => onHideTag(k)} title={v.hidden ? 'Show this tag and its properties again' : shownN < 2 ? 'At least one tag must stay visible' : 'Hide this tag, its section and its properties from the website'}>{v.hidden ? 'Hidden from website' : 'Shown on website'}</Toggle>
                <label style={{ ...S.label, display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0, fontSize: 14, marginTop: 12 }}>
                  <input type="checkbox" checked={v.showTag} onChange={e => put(k, { showTag: e.target.checked })} /> Show tag text on website cards
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  {K.custom
                    ? <>
                        <button style={S.btn} disabled={ci <= 0 || isDefaultTag(value.extra[ci - 1].id)} onClick={() => moveTag(k, -1)} aria-label={`Move ${v.one} earlier`}>↑</button>
                        <button style={S.btn} disabled={ci >= value.extra.length - 1} onClick={() => moveTag(k, 1)} aria-label={`Move ${v.one} later`}>↓</button>
                        <button style={S.danger} onClick={() => onRemoveTag(k)}>Delete tag</button>
                      </>
                    : <button style={S.btn} onClick={() => put(k, { ...defaultsOf(k) })}>Reset to default</button>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </details>
  )
}

/** "Also on" links: Airbnb, MMT, Booking.com, … — any platform, own name/logo, show/hide, order */
function ListingsEditor({ p, onChange, onCopyAll }: { p: PropertyItem; onChange: (v: Listing[]) => void; onCopyAll?: (v: Listing[]) => void }) {
  // older properties stored 3 fixed fields; turn them into list rows the first time
  const items: Listing[] = Array.isArray(p.listings) ? p.listings
    : listingsOf({ ...p, listings: undefined }).map(l => ({ ...l }))
  const put = (i: number, patch: Partial<Listing>) => onChange(items.map((x, k) => k === i ? { ...x, ...patch } : x))
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; const a = [...items]; [a[i], a[j]] = [a[j], a[i]]; onChange(a) }
  const used = new Set(items.map(l => l.platform))
  const addable = PLATFORM_PRESETS.filter(pr => pr.key === 'custom' || !used.has(pr.key))
  return (
    <div className="lst">
      <style>{LISTINGS_CSS}</style>
      <h3 style={{ marginTop: 0, marginBottom: 4 }}>Also listed on</h3>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: '#6b7280' }}>Logos shown on this property’s card in Gallery. Guests click to open the property on that site (new tab).</p>
      {items.length === 0 && <p style={{ fontSize: 14, color: '#6b7280', margin: '0 0 10px' }}>No platforms yet. Add one below.</p>}
      <SortableRows items={items} onChange={onChange} name="platform">
      {(l, i, handle) => {
        const bad = badUrl(l.url)
        return (
          <div className="lst-card" style={{ background: l.hidden ? '#f9fafb' : '#fff', opacity: l.hidden ? 0.75 : 1 }}>
            <div className="lst-top">
              <div className="lst-who">
              {handle}
              <PlatformLogo l={l} size={32} />
              <select aria-label="Platform" style={S.input} value={l.platform} onChange={e => put(i, { platform: e.target.value })}>
                {PLATFORM_PRESETS.map(pr => <option key={pr.key} value={pr.key}>{pr.key === 'custom' ? 'Other (custom)' : pr.name}</option>)}
              </select>
              </div>
              <div className="lst-acts">
              <button type="button" className="lst-arrow" style={S.btn} title="Move up" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="lst-arrow" style={S.btn} title="Move down" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
              <Toggle on={!l.hidden} name={`Show ${l.name || PLATFORM_PRESETS.find(x => x.key === l.platform)?.name || 'this platform'} on the website`} onChange={() => put(i, { hidden: !l.hidden })}><span style={{ fontSize: 13, minWidth: 46 }}>{l.hidden ? 'Hidden' : 'Shown'}</span></Toggle>
              <button type="button" style={S.danger} onClick={async () => { if (await askUser({ title: `Remove ${l.name || PLATFORM_PRESETS.find(x => x.key === l.platform)?.name || 'this platform'}?`, yes: 'Remove', no: 'Keep' })) onChange(items.filter((_, k) => k !== i)) }}>Remove</button>
              </div>
            </div>
            <div onBlur={() => { const u = l.url.trim(); if (u && !isLink(u) && /^[\w-]+(\.[\w-]+)+/.test(u.replace(/^\/\//, ''))) put(i, { url: 'https://' + u.replace(/^\/\//, '') }) }}>
              <Field label="Property link (https://…)" value={l.url} onChange={v => put(i, { url: v.trim() })} inputProps={{ maxLength: 1000, inputMode: 'url', autoCapitalize: 'none', spellCheck: false }} />
            </div>
            {bad && <p style={{ color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>This is not a complete link (example: https://www.airbnb.co.in/rooms/123) — it is not saved and won’t show on the website until fixed (your other changes still save).</p>}
            {!l.url.trim() && <p style={{ color: '#92400e', fontSize: 13, margin: '4px 0 0' }}>No link yet — not shown on the website.</p>}
            <div className="lst-more">
              <Field label="Name on button (optional)" value={l.name} onChange={v => put(i, { name: v })} inputProps={{ maxLength: 60 }} />
              <div>
                <div style={S.label}>Own logo (optional)</div>
                <div className="lst-logo">
                  <UploadButton label={l.logo ? 'Change logo' : 'Upload logo'} onUrl={u => put(i, { logo: u })} />
                  {l.logo && <button style={S.danger} onClick={() => put(i, { logo: '' })}>Use default</button>}
                </div>
              </div>
            </div>
            {isLink(l.url) && <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 8, fontSize: 13, color: G }}>Test link ↗</a>}
          </div>
        )
      }}
      </SortableRows>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select aria-label="Add a platform" disabled={items.length >= 20} title={items.length >= 20 ? 'At most 20 platforms' : undefined} className="lst-add" style={S.input} value="" onChange={e => { const k = e.target.value; if (k) onChange([...items, { platform: k, name: '', url: '', logo: '', hidden: false }]) }}>
          <option value="">+ Add platform…</option>
          {addable.map(pr => <option key={pr.key} value={pr.key}>{pr.key === 'custom' ? 'Other (custom name + logo)' : pr.name}</option>)}
        </select>
        {onCopyAll && items.length > 0 && <button style={S.btn} onClick={async () => { if (await askUser({ title: 'Copy to all properties?', text: 'The platform links of every other property will be replaced with these.', yes: 'Copy to all' })) onCopyAll(items) }}>Copy to all properties</button>}
      </div>
    </div>
  )
}

/** One height and one line for every control; the labels of the add-property form (block, space below) do not apply to the switch and the upload button */
const LISTINGS_CSS = `
.lst-card{border:1px solid #e5e0d5;border-radius:12px;padding:16px;margin-bottom:12px}
.lst-top{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.lst-who{display:flex;align-items:center;gap:10px;flex:1 1 260px;min-width:0}
.lst-who>*{flex-shrink:0}
.lst-who select{flex:1 1 0;width:auto!important;min-width:0}
.lst-acts{display:flex;align-items:center;gap:8px}
.lst .lst-acts>*,.lst .lst-logo :is(button,label),.lst select,.lst .drag-h{box-sizing:border-box;height:44px!important;min-height:44px!important;margin:0!important}
.lst .lst-acts .lst-arrow{width:40px;padding:0!important;font-size:16px!important}
.lst .lst-arrow:disabled{opacity:.4;cursor:default}
.lst .lst-acts .tg{display:inline-flex;align-items:center;gap:8px;padding:0 4px}
.lst .lst-acts .tg input{margin:0}
.lst select{appearance:none;-webkit-appearance:none;padding-right:38px!important;text-overflow:ellipsis;cursor:pointer;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' fill='none' stroke='%236b5e4b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m1 1.5 5 5 5-5'/%3E%3C/svg%3E") no-repeat right 14px center!important}
.lst .lst-add{width:auto!important;min-width:190px;max-width:100%}
.lst-more{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:0 16px}
.lst-logo{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.lst .lst-logo :is(button,label){display:inline-flex!important;align-items:center;justify-content:center;padding:0 16px!important;font-size:14px!important;font-weight:600!important;line-height:1.2;white-space:nowrap}
.lst .lst-card label:not(.tg):not(.lst-logo label){margin:16px 0 7px!important}
.lst .lst-more>div>div:first-child:not(.lst-logo){margin:16px 0 7px!important}
.lst .lst-card input:not([type=checkbox]):not([type=file]){margin-top:0!important}
@media (max-width:640px){.lst-card{padding:12px}.lst-acts{flex:1 1 100%}.lst .lst-acts>:last-child{margin-left:auto!important}}
@media (max-width:380px){.lst-acts{gap:6px}.lst .lst-acts .lst-arrow{width:36px}.lst .lst-acts .tg{gap:6px;padding:0}.lst .lst-acts>:last-child{padding:0 10px!important}}
`

/** Admin-only rules: the common list of the property's type + this property's own list. Visitors never get them */
function StrictRulesEditor({ p, common, onCommon, onOwn }: { p: PropertyItem; common: string[]; onCommon: (v: string[]) => void; onOwn: (v: string[]) => void }) {
  const types = { FM: 'farmhouses', AB: 'Airbnbs', HL: 'hotels' }[codeLetters(p)]
  const note = { fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }
  return (
    <section aria-label="Strict rules">
      <CardHead title="Strict rules" hint={ADMIN_ONLY} />
      <StringList label={`Fixed rules for all ${types}`} items={common} onChange={onCommon} />
      <p style={{ ...note, marginTop: 10 }}>Changing this list changes it for all {types}. New {types} get it automatically.</p>
      <StringList label={`Rules only for ${p.code || 'this property'}`} items={p.strictRules ?? []} onChange={onOwn} />
    </section>
  )
}

const ADMIN_ONLY = 'Not shown on the website'
const inPdf: React.CSSProperties = { fontSize: 14, lineHeight: 1.5, color: '#6b5e4b', margin: '0 0 4px' }
const twoCols: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', columnGap: 16 }

function WifiEditor({ p, set }: { p: PropertyItem; set: (p: PropertyItem) => void }) {
  return (
    <section aria-label="Wi-Fi">
      <CardHead title="Wi-Fi" hint={ADMIN_ONLY} />
      <p style={inPdf}>Used in the next booking and its PDF. Change it here or in a booking: the last change is kept.</p>
      <div style={twoCols}>
      <Field label="Wi-Fi name" value={p.wifiName ?? ''} onChange={v => set({ ...p, wifiName: v })} inputProps={{ maxLength: 100, autoComplete: 'off' }} />
      <Field label="Wi-Fi password" value={p.wifiPassword ?? ''} onChange={v => set({ ...p, wifiPassword: v })} inputProps={{ maxLength: 100, autoComplete: 'off', autoCapitalize: 'none', spellCheck: false }} />
      </div>
    </section>
  )
}

function CaretakerEditor({ p, set }: { p: PropertyItem; set: (p: PropertyItem) => void }) {
  const badPhone = !!p.caretakerPhone && !isPhoneText(p.caretakerPhone)
  return (
    <section aria-label="Caretaker">
      <CardHead title="Caretaker" hint={ADMIN_ONLY} />
      <p style={inPdf}>Used in the next booking and its PDF. Change it here or in a booking: the last change is kept.</p>
      <div style={twoCols}>
      <Field label="Caretaker name" value={p.caretakerName ?? ''} onChange={v => set({ ...p, caretakerName: v })} inputProps={{ maxLength: 100, autoComplete: 'off' }} />
      <Field label="Caretaker number" value={p.caretakerPhone ?? ''} onChange={v => set({ ...p, caretakerPhone: phoneChars(v) })} inputProps={{ maxLength: 60, autoComplete: 'off', inputMode: 'tel', 'aria-invalid': badPhone }} />
      </div>
      {badPhone && <p role="alert" style={{ margin: '4px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>{CARETAKER_WRONG}.</p>}
    </section>
  )
}

function UpiEditor({ p, set }: { p: PropertyItem; set: (p: PropertyItem) => void }) {
  const bad = !!p.upiId && !isUpi(cleanUpi(p.upiId))
  return (
    <section aria-label="UPI for payment">
      <CardHead title="UPI for payment" hint={ADMIN_ONLY} />
      <p style={inPdf}>New bookings of this property start with it: guests get a Make Payment link by email and WhatsApp. A booking can use another one.</p>
      <div style={twoCols}>
      <Field label="UPI ID or UPI number" value={p.upiId ?? ''} onChange={v => set({ ...p, upiId: v })} inputProps={{ maxLength: 100, autoComplete: 'off', autoCapitalize: 'none', spellCheck: false, placeholder: 'name@okaxis', 'aria-invalid': bad }} />
      <Field label="Name on the UPI account" value={p.upiName ?? ''} onChange={v => set({ ...p, upiName: v })} inputProps={{ maxLength: 60, autoComplete: 'off' }} />
      </div>
      {bad && <p role="alert" style={{ margin: '4px 0 0', color: '#a3352a', fontSize: 14, fontWeight: 600 }}>{UPI_WRONG}.</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginTop: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.upiQr && <img src={p.upiQr} alt="QR code for payment" style={{ width: 130, height: 'auto', border: '1px solid #e4dccf', borderRadius: 10, background: '#fff' }} />}
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <b style={{ display: 'block', fontSize: 14 }}>Your own QR code (optional)</b>
          <p style={{ margin: '4px 0 10px', fontSize: 13, lineHeight: 1.5, color: '#6b5e4b' }}>Shown on the payment page and in the emails. In WhatsApp the reminder has the link to that page; “Copy QR” next to each reminder copies the picture, to paste into the chat. It must be the QR of the same account as the UPI ID above. Without a picture the page makes a QR from the UPI ID, with the amount filled in.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><UploadButton label={p.upiQr ? 'Change QR image' : 'Upload QR image'} property={p.id} onUrl={u => set({ ...p, upiQr: u })} />
            {p.upiQr && <button type="button" className="ab ab-del" onClick={() => set({ ...p, upiQr: '' })}>Remove QR</button>}</div>
        </div>
      </div>
    </section>
  )
}

/** Extra amenities guests pay for: name + charge (free text, e.g. "₹1,500 per night") */
function PaidExtrasEditor({ items, onChange, farm }: { farm: boolean; items: PaidExtra[]; onChange: (v: PaidExtra[]) => void }) {
  const missing = farm ? FARM_EXTRAS.filter(x => !items.some(y => y.name.trim().toLowerCase() === x.name.toLowerCase())) : []
  const edit = (i: number, patch: Partial<PaidExtra>) => onChange(items.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  return (
    <section aria-label="Extra amenities (paid)">
      <CardHead title="Extra amenities (paid)" hint={ADMIN_ONLY} />
      <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 12px' }}>Things you provide for an extra charge at this property.</p>
      <SortableRows items={items} onChange={onChange} name="extra amenity">
        {(it, i, handle) => (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center' }}>
            {handle}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, flex: 1, minWidth: 0 }}>
              <input style={{ ...S.input, width: 'auto', flex: '2 1 160px', minWidth: 0 }} aria-label={`Extra amenity ${i + 1}`} placeholder="Amenity, e.g. Bonfire" maxLength={200} value={it.name} onChange={e => edit(i, { name: e.target.value })} />
              <input style={{ ...S.input, width: 'auto', flex: '1 1 130px', minWidth: 0 }} aria-label={`Charge for extra amenity ${i + 1}`} placeholder="Charge, e.g. ₹500 per night" maxLength={100} value={it.price} onChange={e => edit(i, { price: e.target.value })} />
              <input style={{ ...S.input, width: 'auto', flex: '1 1 130px', minWidth: 0 }} aria-label={`Time for extra amenity ${i + 1}`} placeholder="Time (optional)" maxLength={60} value={it.time ?? ''} onChange={e => edit(i, { time: e.target.value })} />
            </div>
            <button style={S.danger} aria-label={`Remove extra amenity ${i + 1}`} onClick={() => onChange(items.filter((_, k) => k !== i))}>✕</button>
          </div>
        )}
      </SortableRows>
      <button style={S.btn} onClick={() => onChange([...items, { name: '', price: '' }])}>+ Add</button>
      {missing.length > 0 && <button style={{ ...S.btn, margin: '6px 0 0 10px' }} onClick={() => onChange([...items, ...missing.map(x => ({ ...x }))])}>+ Add usual: {missing.map(x => x.name).join(', ')}</button>}
    </section>
  )
}

function PropertyEditor({ p, set, change, onCopyAll, stayTypes, codePrefix, allProps, commonRules, onCommonRules, bookings, savedVersion, onPricing, onJump }: { onJump: (j: BookingJump) => void; onPricing: () => void; savedVersion?: string; bookings: BookingDates[]; commonRules: string[]; onCommonRules: (v: string[]) => void; p: PropertyItem; set: (p: PropertyItem) => void; /** changes this property as it is by then, also when another one is open */ change: (fn: (p: PropertyItem) => PropertyItem) => void; onCopyAll?: (v: Listing[]) => void; stayTypes?: StayTypes; codePrefix?: string; allProps?: PropertyItem[] }) {
  const f = <K extends keyof PropertyItem>(k: K, v: PropertyItem[K]) => set({ ...p, [k]: v })
  const priceLock = hasPricing(p) ? { readOnly: true, style: { background: '#f7f3ec' } } : undefined // the text follows Admin → Pricing
  // hotels: each room category has its own calendar (cal = its index); -1 = whole property (blocks every room)
  const rooms = p.roomTypes ?? []
  const [cal, setCal] = useState(-1)
  const uid = useId()
  const calIdx = cal < rooms.length ? cal : -1
  const dates = calIdx < 0 ? p.bookedDates : rooms[calIdx].bookedDates ?? []
  const isHotelProp = isHotelStay(p) // the Room categories box is for hotels (or a property that already has rooms)
  const calName = calIdx < 0 ? (rooms.length ? 'the whole hotel (all rooms)' : 'this property') : `${rooms[calIdx].name || 'this room'}`
  return (
    <div>
      <div style={S.card}>
        <h3 style={{ marginTop: 0, marginBottom: rooms.length ? 14 : undefined }}>Availability</h3>
        {rooms.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ ...S.label, marginTop: 0 }}>Show calendar &amp; details for</div>
            <div role="tablist" aria-label="Calendar for" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', background: '#f3ede3', padding: 4, borderRadius: 12, width: 'fit-content', maxWidth: '100%' }}>
              {[{ i: -1, name: '🏨 Whole hotel', n: p.bookedDates.length }, ...rooms.map((r, i) => ({ i, name: r.name || `Room ${i + 1}`, n: (r.bookedDates ?? []).length }))].map(o => {
                const on = calIdx === o.i
                return (
                  <button key={o.i} role="tab" aria-selected={on} onClick={() => setCal(o.i)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', borderRadius: 9, padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
                      background: on ? G : 'transparent', color: on ? '#fff' : '#3b3328', boxShadow: on ? '0 1px 3px rgba(0,0,0,.15)' : 'none' }}>
                    {o.name}
                    <span style={{ fontSize: 12, fontWeight: 600, borderRadius: 999, padding: '1px 7px', background: on ? 'rgba(255,255,255,.18)' : o.n ? '#fde2e2' : '#e7e0d4', color: on ? '#fff' : o.n ? '#b91c1c' : '#8a7d6a' }}>
                      {o.n ? `${o.n} ${o.n === 1 ? 'Day' : 'Days'} Blocked` : 'All days free'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {rooms.length > 0 && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Showing the calendar of <b>{calName}</b>.{calIdx < 0 ? ' Dates blocked for the whole hotel are booked for every room.' : ' Guests see these dates as booked when they pick this room.'}</p>}
        <AvailabilityPanel p={p} room={calIdx < 0 ? '' : rooms[calIdx].name} dates={dates} bookings={bookings} savedVersion={savedVersion} onJump={onJump} />
      </div>
      {/* room categories: right under the calendar; a room tab shows only that room */}
      {(isHotelProp || rooms.length > 0) && <div style={{ ...S.card, ...(calIdx >= 0 ? { borderColor: G } : {}) }}><RoomTypesEditor items={p.roomTypes ?? []} property={p.id} meta={{ name: p.title, code: p.code }} only={calIdx} onShowAll={() => setCal(-1)} onChange={v => set(syncRooms(p, v))} onPhotos={(i, name, u) => change(x => addToRoom(x, i, name, u))} onPricing={onPricing} /></div>}
      {/* everything about the whole property: shown on the Whole hotel tab only */}
      {calIdx < 0 && <>
      <div style={S.card}>
        <h3 style={{ marginTop: 0 }}>Home page card</h3>
        <Field label="Card title (shown on Gallery & Home page)" value={p.cardTitle} onChange={v => f('cardTitle', v)} />
        <Field label="Card location" value={p.cardLocation} onChange={v => f('cardLocation', v)} />
        <Field label="Card price" value={p.cardPrice} onChange={v => f('cardPrice', v)} inputProps={priceLock} />
        {priceLock && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '4px 0 0' }}>{FROM_PRICING}</p>}
        <SingleMedia label="Cover image" value={p.coverImage} property={p.id} meta={{ name: p.title, code: p.code }} onChange={v => f('coverImage', v)} />
        <AltField value={(p.imageAlts ?? {})[p.coverImage || p.images[0] || ''] ?? ''} disabled={!(p.coverImage || p.images[0])}
          note={!p.coverImage && p.images[0] ? 'No cover chosen: the first photo is used, so this is the same text as photo 1.' : p.images.includes(p.coverImage) ? 'Same photo as in Photos below: both show this text.' : undefined}
          onChange={v => { const src = p.coverImage || p.images[0]; if (!src) return; const n = { ...(p.imageAlts ?? {}) }; if (v) n[src] = v; else delete n[src]; f('imageAlts', n) }} />
      </div>
      <div style={S.card}>
        <h3 style={{ marginTop: 0 }}>Property page</h3>
        {(() => {
          // FM / HL / AB + number; "automatic" = the next free number of this property's type
          // suggestion: the next number after the highest one in use for this type (HL001, HL002 used → HL003)
          const auto = nextCode({ ...p, id: '' }, allProps ?? [p])
          const L = codeLetters(p)
          const digits = digitsOf(p.code, L)
          const full = L + padDigits(digits)
          return (
            <div style={{ marginBottom: 8 }}>
              <CodeInput label="Property code (shown on the property page)" letters={L} digits={digits} suggested={auto}
                takenBy={digits ? codeTakenBy(full, p, allProps ?? [], codePrefix) || undefined : undefined}
                onDigits={d => f('code', d ? L + d : '')} />
            </div>
          )
        })()}
        {(() => {
          // Web address of the property page: https://baserastay.in/farmhouse/<slug> (hotels: /hotel/<slug>)
          const all = allProps ?? [p]
          const autoS = autoSlug(p)
          // same list the live site uses (hidden properties are not on it), so the address shown is the real one
          const live = propertyPath(p, all.filter(x => x.id === p.id || !x.hidden).map(x => (x.id === p.id ? p : x)))
          const own = (p.slug ?? '').trim()
          const bad = own && !SLUG_RE.test(own)
          const taken = own ? slugTakenBy(own, p.id, all) : undefined
          return (
            <div style={{ marginBottom: 8 }}>
              <label style={S.label} htmlFor={`${p.id}-slug`}>Web address (URL) of this property page</label>
              <div className="slug-box" style={{ display: 'flex', alignItems: 'stretch', border: `1px solid ${bad || taken ? '#fca5a5' : '#e4dccf'}`, borderRadius: 10, background: '#fffdf9', overflow: 'hidden' }}>
                <span style={{ display: 'flex', alignItems: 'center', padding: '0 10px', background: '#f3ede3', color: '#8a7d6a', fontSize: 13, whiteSpace: 'nowrap', borderRight: '1px solid #e4dccf' }}>baserastay.in{baseFor(p)}/</span>
                <input id={`${p.id}-slug`} style={{ ...S.input, border: 'none', borderRadius: 0, minWidth: 0, flex: 1 }} value={p.slug ?? ''} placeholder={`${autoS} (automatic)`} maxLength={80} aria-invalid={!!(bad || taken)}
                  onChange={e => f('slug', e.target.value.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').slice(0, 80))} />
              </div>
              {bad || taken
                ? <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '8px 0 0' }}>⚠ {taken ? <>“{own}” is already used by “{taken.title || taken.cardTitle}”. Choose a different one — this can&apos;t be saved.</> : 'Use small letters, numbers and - only, and do not start or end with -.'}</p>
                : <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}>
                    <span style={{ color: '#6b5e4b' }}>Live address:</span>
                    <code style={{ background: '#eef5f0', color: G, borderRadius: 6, padding: '3px 8px', fontSize: 12.5, wordBreak: 'break-all' }}>baserastay.in{live}</code>
                    <span style={{ fontSize: 12, fontWeight: 600, color: own ? G : '#8a7d6a', background: own ? '#e8f3ec' : '#f3ede3', borderRadius: 999, padding: '2px 8px' }}>{own ? 'Custom' : 'Automatic · name + town'}</span>
                    {own && <button type="button" onClick={() => f('slug', '')} style={{ all: 'unset', color: G, cursor: 'pointer', textDecoration: 'underline', fontSize: 12.5 }}>use automatic ({autoS})</button>}
                  </div>
                  <p style={{ fontSize: 12, color: '#8a7d6a', margin: '6px 0 0', lineHeight: 1.5 }}>Tip: short words with the place work best, e.g. <i>aravali-farm-gurgaon</i>. Set it once and keep it — changing it later breaks the old link and Google has to learn the new one.</p>
                </>}
            </div>
          )
        })()}
        <Field label="Property name (shown on the property page, e.g. Aravali Farm – A Unit of Basera Stay's)" value={p.title} onChange={v => f('title', v)} inputProps={{ maxLength: 200 }} />
        {!p.title.trim() && <p style={{ color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>A title is needed before this property can be saved.</p>}
        <Field label="Location" value={p.location} onChange={v => f('location', v)} />
        <Field label="Price (shown with /night)" value={p.price} onChange={v => f('price', v)} inputProps={priceLock} />
        {priceLock && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '4px 0 0' }}>{FROM_PRICING}</p>}
        {!okPrice(p.price) && <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>⚠ {PRICE_WRONG[0].toUpperCase() + PRICE_WRONG.slice(1)}.</p>}
        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{ flex: 1 }}><Field label="Bedrooms" value={p.bedrooms} onChange={v => f('bedrooms', wholeNumber(v))} inputProps={{ inputMode: 'numeric' }} /><Wrong v={p.bedrooms} /></div>
          <div style={{ flex: 1 }}><Field label="Bathrooms" value={p.bathrooms} onChange={v => f('bathrooms', wholeNumber(v))} inputProps={{ inputMode: 'numeric' }} /><Wrong v={p.bathrooms} /></div>
          {!isHotelProp && <div style={{ flex: 1 }}><Field label="Beds (0 = not shown)" value={p.beds ?? 0} onChange={v => f('beds', wholeNumber(v, 200))} inputProps={{ inputMode: 'numeric' }} /><Wrong v={p.beds} /></div>}
        </div>
        <Field label="Description" area value={p.description} onChange={v => f('description', v)} />
      </div>
      <div style={S.card}>
        <h3 style={{ marginTop: 0 }}>Tags under the title</h3>
        <p style={{ fontSize: 13, color: '#6b5e4b', margin: 0 }}>Shown as: {kindLabel(p, stayTypes)} · {plural(p.bedrooms, 'Bedroom')} · {plural(p.bathrooms, 'Bathroom')}{p.showPool ? ` · ${p.poolLabel || 'Swimming Pool'}` : ''} · {p.guests ?? ''} · {p.price}/night</p>
        <label style={S.label} htmlFor={uid + 'type'}>Property type (tag &amp; section on the website)</label>
        <select id={uid + 'type'} style={S.input} value={p.propertyType ?? ''} onChange={e => f('propertyType', e.target.value)}>
          {p.propertyType && !kindOptions(stayTypes).some(o => o.value === p.propertyType) && <option value={p.propertyType}>{p.propertyType.startsWith('tag:') ? 'Deleted tag' : p.propertyType} (counts as {kindOptions(stayTypes)[0].label})</option>}
          {kindChoices(stayTypes, p.propertyType).map(t => <option key={t.value} value={t.value}>{t.icon} {t.label}</option>)}
        </select>
        <Field label="Guests" value={p.guests ?? ''} onChange={v => f('guests', v)} />
        <p style={{ fontSize: 13, margin: '8px 0 0', color: maxGuestsOf(p.guests) ? '#6b5e4b' : '#b91c1c' }}>
          {maxGuestsOf(p.guests)
            ? `👥 Max ${maxGuestsOf(p.guests)} guests: the website will not take enquiries for more people`
            : '⚠ Enter the maximum guests, e.g. “Up to 15 Guests” or “10-15 Guests” (required)'}
        </p>
        <label style={{ ...S.label, display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0, fontSize: 14 }}>
          <input type="checkbox" checked={!!p.showPool} onChange={e => f('showPool', e.target.checked)} /> Show pool tag
        </label>
        {p.showPool && <Field label="Pool tag text" value={p.poolLabel ?? ''} onChange={v => f('poolLabel', v)} />}
      </div>
      <div style={S.card}>
        <h3 style={{ marginTop: 0 }}>Location map</h3>
        <Field label="Address / place for Google Map (if empty, the Location above is used)" value={p.mapQuery ?? ''} onChange={v => f('mapQuery', v)} />
        <Field label="Google Maps link * (paste from Google Maps → Share → Copy link)" value={p.mapUrl ?? ''} onChange={v => f('mapUrl', v.trim())} inputProps={{ placeholder: 'https://maps.app.goo.gl/…', maxLength: 1000, required: true }} />
        {!p.mapUrl?.trim() && <p style={{ color: '#b91c1c', fontSize: 13, margin: '8px 0 8px' }}>Required. Guests get exactly this link in the WhatsApp message, email and PDF.</p>}
        {!!p.mapUrl?.trim() && !isMapLink(p.mapUrl) && <p style={{ color: '#b91c1c', fontSize: 13, margin: '8px 0 8px' }}>Link must start with https://</p>}
        {isMapLink(p.mapUrl) && <a href={p.mapUrl!.trim()} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: G }}>Test link ↗</a>}
        {p.mapQuery && <iframe title="map" src={`https://www.google.com/maps?q=${encodeURIComponent(p.mapQuery)}&output=embed`} style={{ width: '100%', height: 220, border: 0, borderRadius: 10, marginTop: 10 }} />}
      </div>
      <div style={S.card}><ListingsEditor p={p} onChange={v => f('listings', v)} onCopyAll={onCopyAll} /></div>
      <div style={S.card}><StringList head label="House rules" items={p.houseRules ?? []} onChange={v => f('houseRules', v)} /></div>
      <div style={S.card}><StrictRulesEditor p={p} common={commonRules} onCommon={onCommonRules} onOwn={v => f('strictRules', v)} /></div>
      <div style={S.card}><WifiEditor p={p} set={set} /></div>
      <div style={S.card}><CaretakerEditor p={p} set={set} /></div>
      <div style={S.card}><UpiEditor p={p} set={set} /></div>
      <div style={S.card}><PaidExtrasEditor farm={codeLetters(p) === 'FM'} items={p.paidExtras ?? []} onChange={v => f('paidExtras', v)} /></div>
      <div style={S.card}><ImageList head id={`p${p.id}`} title={p.title} add={u => change(x => ({ ...x, images: plusPhotos(x.images, u) }))} label="Photos" images={p.images} property={p.id} meta={{ name: p.title, code: p.code }} onChange={v => set({ ...p, images: v, imageAlts: Object.fromEntries(Object.entries(p.imageAlts ?? {}).filter(([src]) => v.includes(src) || src === p.coverImage)) })} alts={p.imageAlts ?? {}} onAltsChange={v => f('imageAlts', v)} /></div>
      <div style={S.card}><StringList head label="Amenities" items={p.amenities} onChange={v => f('amenities', v)} /></div>
      <div style={S.card}>
        <CardHead title="FAQs" hint={p.faqs.length > 1 ? 'Drag ⠿ to reorder' : undefined} />
        <SortableRows items={p.faqs} onChange={v => f('faqs', v)} name="FAQ">
        {(q, i, handle) => (
          <div style={{ borderBottom: '1px solid #eee', paddingBottom: 20, marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>{handle}<b style={{ fontSize: 13, color: '#6b5e4b' }}>FAQ {i + 1}</b></div>
            <Field label={`Question ${i + 1}`} value={q.question} onChange={v => f('faqs', p.faqs.map((x, k) => k === i ? { ...x, question: v } : x))} />
            <Field label="Answer" area value={q.answer} onChange={v => f('faqs', p.faqs.map((x, k) => k === i ? { ...x, answer: v } : x))} />
            <button style={{ ...S.danger, marginTop: 6 }} onClick={() => f('faqs', p.faqs.filter((_, k) => k !== i))}>Remove FAQ</button>
          </div>
        )}
        </SortableRows>
        <button style={S.btn} onClick={() => f('faqs', [...p.faqs, { question: '', answer: '' }])}>+ Add FAQ</button>
      </div>
      </>}
    </div>
  )
}

const newProperty = (id: string): PropertyItem => ({
  id, title: 'New Farmhouse', location: '', price: 'Starting From ₹10,000', bedrooms: 2, bathrooms: 2, images: [], description: '',
  amenities: [], faqs: [], cardTitle: 'New Farmhouse', cardLocation: '', cardPrice: 'Starting From ₹10,000 / night', coverImage: '', bookedDates: [],
  propertyType: 'Farmhouse', guests: '12-25 Guests', showPool: true, poolLabel: 'Swimming Pool', houseRules: [], paidExtras: FARM_EXTRAS.map(x => ({ ...x })), mapQuery: '', mapUrl: '',
})

// ---- helpers for Save ----
type Loaded = SiteContent & { nextPropertyId?: string } // nextPropertyId: sent by the server to admins (never reuse a deleted property's id)
const okContent = (d: unknown): d is SiteContent => !!d && typeof d === 'object' && !!(d as SiteContent).hero && typeof (d as SiteContent).hero === 'object' && Array.isArray((d as SiteContent).properties)
const maxPropId = (c: SiteContent) => Math.max(0, ...[...c.properties, ...(c.trash ?? [])].map(p => Number(p.id) || 0))
/** Hero button link: a page on this site ("/farmhouses-in-gurgaon") or a full http(s) link */
const okButtonLink = (v: string) => { const t = (v ?? '').trim(); return !/[\u0000-\u0020\\]/.test(t) && (/^\/(?!\/)/.test(t) || isLink(t)) }
const badUrl = (u?: string) => !!(u ?? '').trim() && !isFullLink(u ?? '')
/** What is sent to the server: an unfinished "Also listed on" link is sent empty (it stays in the editor to be fixed) so it cannot block the whole save */
function toPayload(c: SiteContent) {
  const fix = (p: PropertyItem): PropertyItem => {
    let q = p
    if (Array.isArray(p.listings) && p.listings.some(l => badUrl(l?.url))) q = { ...q, listings: p.listings.map(l => (badUrl(l?.url) ? { ...l, url: '' } : l)) }
    for (const k of ['airbnbUrl', 'mmtUrl', 'bookingUrl'] as const) if (badUrl(q[k])) q = { ...q, [k]: '' }
    return q
  }
  const { nextPropertyId: _skip, ...rest } = c as Loaded
  return { ...rest, properties: c.properties.map(fix), ...(c.trash ? { trash: c.trash.map(fix) } : {}) }
}
// the order of the fields does not matter (part of a property can be saved on its own)
const inOrder = (_: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)
const sameContent = (a: SiteContent, b: SiteContent) => a === b || JSON.stringify({ ...a, version: '' }, inOrder) === JSON.stringify({ ...b, version: '' }, inOrder)
const FIELD_LABELS: Record<string, string> = {
  title: 'Title', location: 'Location', price: 'Price', bedrooms: 'Bedrooms', bathrooms: 'Bathrooms', images: 'Photos', description: 'Description',
  amenities: 'Amenities', faqs: 'FAQs', cardTitle: 'Card title', cardLocation: 'Card location', cardPrice: 'Card price', coverImage: 'Cover image',
  propertyType: 'Property type', guests: 'Guests', poolLabel: 'Pool tag text', houseRules: 'House rules', strictRules: 'Strict rules', wifiName: 'Wi-Fi name', wifiPassword: 'Wi-Fi password', paidExtras: 'Extra amenities (paid)', caretakerName: 'Caretaker name', caretakerPhone: 'Caretaker number', upiId: 'UPI ID', upiName: 'Name on the UPI account', upiQr: 'Payment QR code', stayInfo: 'Guest details', roomTypes: 'Room categories', pricing: 'Pricing', mapQuery: 'Map address', mapUrl: 'Google Maps link',
  listings: 'Also listed on', airbnbUrl: 'Airbnb link', mmtUrl: 'MakeMyTrip link', bookingUrl: 'Booking.com link', bookedDates: 'Booked dates', id: 'ID',
}
const SECTION_LABELS: Record<string, string> = { hero: 'Hero / Slideshow', reviews: 'What Our Guests Say', trustedBy: 'Trusted By', contact: 'Send Us a Message', stayTypes: 'Farmhouse / Airbnb tags', strictRules: 'Strict rules' }
/** Turns a server reply like "properties.4.bedrooms: …" into words the admin understands */
function explainSaveError(d: { error?: unknown; details?: unknown }, sent: SiteContent): { text: string; propId?: string; tab?: Tab } {
  const first = Array.isArray(d?.details) && d.details[0] && typeof d.details[0] === 'object' ? d.details[0] as { field?: unknown; message?: unknown } : null
  const raw = String(first?.message || d?.error || '').trim()
  const path = String(first?.field || raw)
  const strip = (t: string) => t.replace(/^[A-Za-z]+(\.[A-Za-z0-9]+)+:?\s*/, '')
  const m = /^(properties|trash)\.(\d+)(?:\.([A-Za-z]+))?/.exec(path)
  if (m) {
    const n = Number(m[2]); const p = (m[1] === 'properties' ? sent.properties : sent.trash ?? [])[n]
    const name = (p && (p.cardTitle || p.title).trim()) || `property #${n + 1}`
    const label = m[3] ? FIELD_LABELS[m[3]] ?? m[3] : ''
    const what = [label, strip(raw)].filter(Boolean).join(' — ') || 'has a value the server does not accept'
    return { text: `“${name}”${m[1] === 'trash' ? ' (in Recovery)' : ''}: ${what}`, propId: m[1] === 'properties' ? p?.id : undefined, tab: m[1] === 'trash' ? 'recovery' : 'properties' }
  }
  const sec = /^(hero|reviews|trustedBy|contact|stayTypes|strictRules)\b/.exec(path)
  if (sec) return { text: `${SECTION_LABELS[sec[1]]}: ${strip(raw) || 'has a value the server does not accept'}` }
  return { text: raw || 'the server did not accept the changes' }
}

type Tab = 'overview' | 'properties' | 'drafts' | 'pricing' | 'hero' | 'reviews' | 'trusted' | 'contact' | 'texts' | 'enquiries' | 'leads' | 'bookings' | 'revenue' | 'finance' | 'channels' | 'users' | 'recovery'

export default function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [viewer, setViewerOn] = useState(false) // logged in as a Viewer: everything can be tried, nothing is saved or sent
  const role = (r?: string) => { setViewer(r === 'viewer'); setViewerOn(r === 'viewer') }
  const [user, setUser] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [showPw, setShowPw] = useState(false)
  // TEMPORARY (local only): server has ADMIN_OPEN_LOGIN=true → the Log in button needs no ID/password
  const [openLogin, setOpenLogin] = useState(false)
  const [caps, setCaps] = useState(false)
  const [loggingIn, setLoggingIn] = useState(false)
  const [lockUntil, setLockUntil] = useState(0)
  const [, tick] = useState(0)
  const [expired, setExpired] = useState(false)
  const [c, setC] = useState<SiteContent | null>(null)
  const [tab, setTab] = useState<Tab>('properties')
  const [dueNotes, setDueNotes] = useDueNotes(!!authed)
  const [dueLeads, setDueLeads] = useDueLeads(!!authed)
  const [channelAlerts, setChannelAlerts] = useChannelAlerts(!!authed)
  const [sel, setSel] = useState<string | null>(null)
  const [jump, setJump] = useState<BookingJump | null>(null)
  const pickTab = (k: Tab) => { if (k === tab) return; void leaveTo(() => { setTab(k); if (k === 'drafts') void drafts.load() }) }
  const toBookings = (j: BookingJump) => { void leaveTo(() => { setJump(j); setSel(null); setTab('bookings') }) }
  const [bookingDates] = useBookingDates(!!authed && (tab === 'properties' || tab === 'pricing') && tab)
  useTabFill()
  const [kindFilter, setKindFilter] = useState<'all' | StayKind>('all')
  const guestFilter: string = '' // the admin list has no guests filter: every property is shown
  const [dirty, setDirty] = useState(false)
  const dirtyNow = useRef(dirty); dirtyNow.current = dirty
  const [msg, setMsgText] = useState('')
  const [msgErr, setMsgErr] = useState(false)
  const msgTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // status text next to Save. Errors are red, stay ~8s and are cleared by the next edit; the rest fade after 2.5s
  const say = (text: string, err = false, ms = err ? 8000 : 2500) => {
    clearTimeout(msgTimer.current); setMsgText(text); setMsgErr(!!text && err)
    if (text) msgTimer.current = setTimeout(() => { setMsgText(''); setMsgErr(false) }, ms)
  }
  const [loadErr, setLoadErr] = useState('')
  const [priceFirst, setPriceFirst] = useState('') // Pricing opens with this property
  const [wizard, setWizard] = useState<{ newId: string /* reserved for the property being added */; draftId: string; draft?: PropertyDraft } | null>(null)
  const drafts = useDrafts(!!authed)
  // Draft Properties is only in the menu while there is a draft (or they could not be loaded). The last one is gone → back to Properties
  const noDrafts = !drafts.err && drafts.list?.length === 0
  useEffect(() => { if (tab === 'drafts' && noDrafts) { setSel(null); setTab('properties') } }, [tab, noDrafts])
  const fromDraft = useRef(new Map<string, string>()) // property created here → its draft, which goes when the property is saved
  const starting = useRef(false)
  // ids handed out in this session are never handed out again (even if that property is deleted + purged before a save)
  const idHigh = useRef(0)
  const delIdx = useRef<Record<string, number>>({}) // where a deleted property was in the list, so Undo / Restore can put it back
  const dlgRef = useRef<HTMLDivElement>(null)
  const [deleted, setDeleted] = useState<{ id: string; title: string; at?: number } | null>(null)
  const [toastHover, setToastHover] = useState(false)
  // "moved to Recovery" toast disappears after 5 seconds (paused while the mouse is over it)
  useEffect(() => {
    if (!deleted || toastHover) return
    const t = setTimeout(() => setDeleted(null), 5000)
    return () => clearTimeout(t)
  }, [deleted, toastHover])
  type Ask = { title: string; message: string; name: string; image?: string; icon?: string; confirmText: string; permanent?: boolean; onYes: () => void }
  const [ask, setAsk] = useState<Ask | null>(null)
  const [dupFrom, setDupFrom] = useState<string | null>(null) // property being duplicated (dialog open)
  const copiedFrom = useRef<Record<string, string>>({}) // new copy id → original's name (this session, for the banner)
  const askOpen = !!ask
  // remember what had focus outside the dialog (the button that opened it) so focus can go back there when it closes
  const lastFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const f = (e: FocusEvent) => { const t = e.target as HTMLElement | null; if (t && t !== document.body && !t.closest?.('[role="dialog"]')) lastFocus.current = t }
    document.addEventListener('focusin', f); return () => document.removeEventListener('focusin', f)
  }, [])
  useEffect(() => {
    if (!askOpen) return
    const before = lastFocus.current
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setAsk(null); return }
      if (e.key !== 'Tab') return
      // keep Tab inside the dialog
      const box = dlgRef.current; const els = box ? Array.from(box.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')) : []
      if (!box || !els.length) return
      const first = els[0], last = els[els.length - 1], a = document.activeElement
      if (!box.contains(a)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && a === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); if (before && document.contains(before)) before.focus() }
  }, [askOpen])

  // Always ask for ID + password when the admin page is opened: clear any old session first
  // Every new visit to /admin asks for ID + password. A refresh in the same tab keeps you logged in
  // (sessionStorage is per-tab), and other open admin tabs are not logged out.
  const TAB_KEY = 'fs_admin_tab'
  const tabFlag = (v?: boolean) => { try { if (v === undefined) return sessionStorage.getItem(TAB_KEY) === '1'; v ? sessionStorage.setItem(TAB_KEY, '1') : sessionStorage.removeItem(TAB_KEY) } catch {} return false }
  useEffect(() => {
    const status = fetch('/api/admin/login', { cache: 'no-store' }).then(r => r.json())
    status.then(d => setOpenLogin(!!d.openLogin)).catch(() => {})
    if (!tabFlag()) { setAuthed(false); return }
    // no real answer (server busy or restarting) does not mean logged out: loading the content then says what is wrong, with a Retry
    status.then(d => { if (d.loggedIn) role(d.role); setAuthed(d.loggedIn !== false) }).catch(() => setAuthed(true))
  }, [])
  // When coming back to the tab, check the session is still valid (12h expiry / password changed)
  useEffect(() => {
    if (!authed) return
    const check = () => fetch('/api/admin/login', { cache: 'no-store' }).then(r => r.json()).then(d => { if (d.loggedIn === false) { setExpired(true); setAuthed(false) } else if (d.loggedIn) role(d.role) }).catch(() => {}) // an error (busy, database down) is not a logout
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(check, 5 * 60_000)
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [authed])
  // A Viewer calls, mails and writes to nobody: these links show the message (also with the middle mouse button)
  useEffect(() => {
    if (!authed || !viewer) return
    const stop = (e: MouseEvent) => {
      const href = (e.target as HTMLElement | null)?.closest?.('a')?.getAttribute('href') ?? ''
      if (/^(mailto|tel|sms|upi|whatsapp):|^https?:\/\/(wa\.me|(api|web)\.whatsapp\.com)\//i.test(href)) { e.preventDefault(); e.stopPropagation(); viewerStop() }
    }
    document.addEventListener('click', stop, true); document.addEventListener('auxclick', stop, true)
    return () => { document.removeEventListener('click', stop, true); document.removeEventListener('auxclick', stop, true) }
  }, [authed, viewer])
  // countdown while locked out (kept in sessionStorage so a reload does not hide the lock)
  const LOCK_KEY = 'fs_admin_lock'
  useEffect(() => {
    try {
      const l = JSON.parse(sessionStorage.getItem(LOCK_KEY) || 'null')
      if (l && Number(l.until) > Date.now()) { setLockUntil(Number(l.until)); setErr(String(l.msg || 'Too many login attempts. Please wait and try again.')) }
      else sessionStorage.removeItem(LOCK_KEY)
    } catch {}
  }, [])
  useEffect(() => {
    if (lockUntil <= Date.now()) return
    const t = setInterval(() => { tick(x => x + 1); if (lockUntil <= Date.now()) { setLockUntil(0); setErr(''); try { sessionStorage.removeItem(LOCK_KEY) } catch {} } }, 1000)
    return () => clearInterval(t)
  }, [lockUntil])
  // Load the whole site content. A failure shows an error card with Retry (never a blank page / endless "Loading…")
  const loadContent = async () => {
    setLoadErr('')
    try {
      const r = await fetch('/api/content', { cache: 'no-store' })
      if (r.status === 401) { setExpired(true); setAuthed(false); return }
      const d = await r.json().catch(() => null)
      if (!r.ok || !okContent(d)) { setLoadErr(r.ok ? 'The server sent something unexpected.' : `The server answered with an error (${r.status}).`); return }
      setC(d); saved.current = d; history.current = []; setSel(null)
    } catch { setLoadErr('The server could not be reached — check your internet connection.') }
  }
  useEffect(() => { if (authed && !c) loadContent() }, [authed])
  // No "Leave site?" warning: refreshing the page simply undoes all unsaved changes (they live only in this page)

  // ---- Undo support ----
  const saved = useRef<SiteContent | null>(null)       // last version saved on the server
  const history = useRef<SiteContent[]>([])             // previous states, newest last
  const lastPush = useRef(0)
  const [, force] = useState(0)
  const update = (fn: (c: SiteContent) => SiteContent) => {
    setC(prev => {
      if (!prev) return prev
      // group rapid edits (typing) into one undo step
      const now = Date.now()
      // (guard against React dev mode calling this updater twice)
      if (now - lastPush.current > 800 && history.current[history.current.length - 1] !== prev) { history.current = [...history.current.slice(-99), prev]; force(x => x + 1) }
      lastPush.current = now
      return fn(prev)
    })
    setDirty(true)
    if (msgErr) say('') // a "save failed" message goes away as soon as the admin edits again
  }
  // closing or refreshing the page loses what is not saved (an uploaded photo too): the browser asks first
  useEffect(() => {
    if (!dirty || !authed || isViewer()) return
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay)
  }, [dirty, authed])
  const undo = () => {
    const prev = history.current.pop(); if (!prev) return
    lastPush.current = 0
    setC(prev); force(x => x + 1)
    setDirty(JSON.stringify(prev) !== JSON.stringify(saved.current))
    if (sel && !prev.properties.some(p => p.id === sel)) setSel(null)
  }
  // Logo click: reload latest data from the server and go back to the start screen (stays logged in)
  // keepTab: stay on the current screen (Overview "↻ Refresh" button) instead of going back to Properties
  // A booking saved its Wi-Fi / caretaker in the property: same change here, in what is on screen, in the last save and in Undo.
  // The version moves on only if nobody else saved in between (else the usual "changed elsewhere" check still works).
  const fromBooking = (u: PropertyUpdate) => {
    if (!u) return
    const fix = (x: SiteContent): SiteContent => ({ ...x, ...(x.version === u.from && { version: u.version }), ...(u.strictRules && { strictRules: { ...x.strictRules, ...u.strictRules } }), properties: x.properties.map(p => (p.id === u.id ? { ...p, ...u.fields, ...(u.unblocked && (u.room ? { roomTypes: p.roomTypes?.map(r => (r.name === u.room ? { ...r, bookedDates: r.bookedDates?.filter(d => !u.unblocked!.includes(d)) } : r)) } : { bookedDates: p.bookedDates.filter(d => !u.unblocked!.includes(d)) })) } : p)) })
    if (saved.current) saved.current = fix(saved.current)
    history.current = history.current.map(fix)
    setC(x => (x ? fix(x) : x))
  }
  const refreshAdmin = (keepTab = false) => {
    const go = async () => {
      try {
        const r = await fetch('/api/content', { cache: 'no-store' })
        if (r.status === 401) { setExpired(true); setAuthed(false); return }
        const d = await r.json().catch(() => null)
        if (!r.ok || !okContent(d)) { say(`Refresh failed — the server answered with an error${r.ok ? '' : ` (${r.status})`}. Nothing was changed.`, true); return }
        setC(d); saved.current = d; history.current = []; lastPush.current = 0
        setDirty(false); if (!keepTab || !d.properties.some((p: PropertyItem) => p.id === sel)) setSel(null); if (!keepTab) setTab('properties'); // “Undo all” keeps the open property open
        setDeleted(null); force(x => x + 1)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        say('Refreshed ✓', false, 2000)
      } catch { say('Refresh failed — is the server running?', true) }
    }
    // refresh = undo all unsaved changes and reload the saved data (no confirmation)
    go()
  }
  // Undo all: straight back to the last Save (no confirmation, same as the other undo buttons)
  const discardAll = () => {
    if (!saved.current) return
    setC(saved.current); history.current = []; lastPush.current = 0; setDirty(false); force(x => x + 1)
    if (sel && !saved.current.properties.some(p => p.id === sel)) setSel(null)
    say('All changes undone', false, 2000)
  }
  // opening a property (or going back to the list) starts at the top of the page
  useEffect(() => { window.scrollTo({ top: 0 }) }, [sel, tab])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) return // let text boxes use their own undo
      if (sel && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const latest = useRef<SiteContent | null>(null) // always the newest content on screen (edits can arrive while a save is in flight)
  latest.current = c
  // Things the server would refuse: say exactly what to fix (and open it) instead of a failed save
  const checkBeforeSave = (x: SiteContent): string => {
    // Title / Guests are only demanded of properties changed (or added) since the last save, so an
    // incomplete property elsewhere (e.g. a hidden one still being filled in) does not block saving this one.
    const before = new Map((saved.current?.properties ?? []).map(p => [p.id, JSON.stringify(p)]))
    const edited = (p: SiteContent['properties'][number]) => before.get(p.id) !== JSON.stringify(p)
    {
      // two properties with the same code (own code, or a code equal to another one's automatic code)
      const all = [...x.properties, ...(x.trash ?? [])]
      const clashes = all.filter(p => codeTakenBy(codeOfProperty(p, x.contact.codePrefix), p, all, x.contact.codePrefix))
      // stay on the property being edited if it is one of them
      const wrong = x.properties.find(p => p.id === sel && codeProblem(p)) ?? x.properties.find(p => edited(p) && codeProblem(p))
      if (wrong) { setTab('properties'); setSel(wrong.id); return `Not saved — property code of “${(wrong.title || wrong.cardTitle).trim()}”: ${codeProblem(wrong)}.` }
      const clash = clashes.find(p => p.id === sel) ?? clashes[0]
      if (clash) {
        const code = codeOfProperty(clash, x.contact.codePrefix)
        if (x.properties.some(p => p.id === clash.id)) { setTab('properties'); setSel(clash.id) }
        return `Not saved — property code ${code} is used twice (“${(clash.title || clash.cardTitle).trim()}” and “${codeTakenBy(code, clash, all, x.contact.codePrefix)}”). Give one of them a different code.`
      }
    }
    {
      // web address (URL): only a changed property is checked, so old data never blocks saving
      const all = [...x.properties, ...(x.trash ?? [])]
      const bad = x.properties.find(p => edited(p) && (p.slug ?? '').trim() && (!SLUG_RE.test(p.slug!.trim()) || slugTakenBy(p.slug!.trim(), p.id, all)))
      if (bad) {
        setTab('properties'); setSel(bad.id)
        const other = slugTakenBy(bad.slug!.trim(), bad.id, all)
        return other
          ? `Not saved — web address “${bad.slug}” is already used by “${(other.title || other.cardTitle).trim()}”. Choose a different one (Property page → Web address).`
          : `Not saved — web address “${bad.slug}”: use small letters, numbers and - only (Property page → Web address).`
      }
    }
    const n = x.properties.findIndex(p => edited(p) && !(p.title ?? '').trim())
    if (n >= 0) {
      const p = x.properties[n]
      setTab('properties'); setSel(p.id)
      return `Not saved — ${p.cardTitle?.trim() ? `“${p.cardTitle.trim()}”` : `property #${n + 1}`} needs a Title (Property page → Title).`
    }
    const em = x.contact.email?.trim(), ig = x.contact.instagram?.trim()
    if ((em && !/^\S+@\S+\.\S+$/.test(em)) || (ig && !/^https:\/\/\S+$/.test(ig))) {
      setSel(null); setTab('contact')
      return 'Not saved — fix the Email / Instagram link in “Send Us a Message → Footer & contact details”.'
    }
    const g = x.properties.findIndex(p => edited(p) && !!(p.guests ?? '').trim() && !maxGuestsOf(p.guests)) // empty = no limit
    if (g >= 0) {
      const p = x.properties[g]
      setTab('properties'); setSel(p.id)
      return `Not saved — “${(p.cardTitle || p.title || `property #${g + 1}`).trim()}” needs the maximum number of guests (Guests field, e.g. “Up to 15 Guests”), or leave it empty.`
    }
    // closing dates or hiding a property must never wait for its map link
    const onlyClosed = (p: SiteContent['properties'][number], old?: SiteContent['properties'][number]) => {
      const rest = (q: SiteContent['properties'][number]) => JSON.stringify({ ...q, hidden: false, bookedDates: [], roomTypes: q.roomTypes?.map(r => ({ ...r, bookedDates: [] })) })
      return !!old && (p.hidden || !old.hidden) && rest(p) === rest(old)
    }
    for (const p of x.properties.filter(edited)) {
      const old = saved.current?.properties.find(o => o.id === p.id), name = (p.cardTitle || p.title).trim(), rooms = (p.roomTypes ?? []).map(r => r.name.trim().toLowerCase())
      const wrong = p.caretakerPhone && p.caretakerPhone !== old?.caretakerPhone && !isPhoneText(p.caretakerPhone) ? `Caretaker number: ${CARETAKER_WRONG.toLowerCase()}`
        : p.upiId && p.upiId !== old?.upiId && !isUpi(cleanUpi(p.upiId)) ? UPI_WRONG
        : rooms.some(r => !r) ? 'every room category needs a name'
        : new Set(rooms).size !== rooms.length ? 'two room categories have the same name'
        : p.propertyType === HOTEL_TAG && !rooms.length && (!old || old.roomTypes?.length || old.propertyType !== p.propertyType) ? 'a hotel needs at least one room category'
        : [p.bedrooms, p.bathrooms, p.beds].some(v => storedProblem(v)) ? 'Bedrooms, Bathrooms and Beds must be whole numbers'
        // only what was changed: an older property with a gap can still be saved
        : roomKey(p) !== roomKey(old) && roomNumbers(p.roomTypes ?? [], old?.roomTypes) ? roomNumbers(p.roomTypes ?? [], old?.roomTypes).replace(/\.$/, '')
        : pricingKey(p) !== pricingKey(old) && pricingProblem(p) ? 'PRICING'
        : (hasPricing(p) || (old && hasPricing(old))) && (!old || partKey(p, 'default') !== partKey(old, 'default')) && partProblem(p, 'default') ? 'ROWS'
        : (!old || partKey(p, 'calendar') !== partKey(old, 'calendar')) && partProblem(p, 'calendar', old) ? 'NIGHTS'
        : (p.price !== old?.price && !okPrice(p.price)) || (p.cardPrice !== old?.cardPrice && !okPrice(p.cardPrice)) ? PRICE_WRONG
        : !p.mapUrl?.trim() && !onlyClosed(p, old) ? 'add the Google Maps link (Location map). Guests get it in the WhatsApp message, email and PDF'
        : p.mapUrl?.trim() && p.mapUrl !== old?.mapUrl && !isMapLink(p.mapUrl) ? 'the Google Maps link must start with https://' : ''
      if (wrong === 'PRICING') { setSel(null); setTab('pricing'); return `Not saved — “${name}”: ${pricingProblem(p)}.` }
      if (wrong === 'NIGHTS') { setSel(null); setTab('pricing'); return `Not saved — “${name}”: ${partProblem(p, 'calendar', old)}.` }
      if (wrong === 'ROWS') { setSel(null); setTab('pricing'); return `Not saved — “${name}”: ${partProblem(p, 'default')}.` }
      if (wrong.startsWith('Enter a price per night')) { setSel(null); setPriceFirst(p.id); setTab('pricing'); return `Not saved — “${name}”: ${wrong}.` }
      if (wrong) { setTab('properties'); setSel(p.id); return `Not saved — “${name}”: ${wrong}.` }
    }
    const oldReviews = new Map((saved.current?.reviews.items ?? []).map(r => [r.id, r]))
    const r0 = x.reviews.items.findIndex(r => { const o = oldReviews.get(r.id); return (!r.reviewer.trim() || !r.reviewText.trim()) && (!o || o.reviewer !== r.reviewer || o.reviewText !== r.reviewText) })
    if (r0 >= 0) {
      setSel(null); setTab('reviews')
      return `Not saved — Review ${r0 + 1} needs ${x.reviews.items[r0].reviewer.trim() ? 'the review text' : 'the reviewer name'}. Fill it in, or remove the review.`
    }
    if (!okButtonLink(x.hero.buttonLink)) {
      setSel(null); setTab('hero')
      return 'Not saved — Hero “Button link” must start with / (for example /farmhouses-in-gurgaon) or https://'
    }
    return ''
  }
  const save = async (override?: SiteContent): Promise<boolean> => { // true = saved
    if (savingRef.current) return false
    // photos still on their way belong to what is being saved: wait for them (the page stays usable)
    if (!override && uploadsRunning() && !isViewer()) {
      savingRef.current = true; setSaving(true); say('Saving when the photos are uploaded…')
      await uploadsDone(); await new Promise(r => setTimeout(r, 100)) // …and until they are in the page
      savingRef.current = false; setSaving(false); say('')
    }
    const c2 = override ?? latest.current
    if (!c2) return false
    const problem = checkBeforeSave(c2)
    if (problem) { say(problem, true); return false }
    if (viewerStop()) return false
    savingRef.current = true; setSaving(true); say('')
    try {
      const put = (body: unknown) => fetch('/api/content', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      let r = await put(toPayload(c2))
      let ver = r.ok ? (await r.json().catch(() => ({}))).version as string | undefined : undefined
      // "Delete, then Delete permanently" before saving: for safety the server never destroys a property that
      // was live in a single save (it moves it to Recovery). The admin already confirmed "delete forever",
      // so a second save finishes it; otherwise the property would silently come back after a refresh.
      const kept = new Set([...c2.properties, ...(c2.trash ?? [])].map(p => p.id))
      const purgedLive = (saved.current?.properties ?? []).some(p => !kept.has(p.id))
      if (r.ok && ver && purgedLive) {
        r = await put({ ...(toPayload(c2) as object), version: ver })
        if (r.ok) ver = (await r.json().catch(() => ({}))).version as string | undefined
      }
      if (r.ok) {
        // what the server has now = exactly what was sent (+ its new version)
        saved.current = ver ? { ...c2, version: ver } : c2
        if (ver) {
          setC(prev => (prev ? { ...prev, version: ver } : prev))
          history.current = history.current.map(h => ({ ...h, version: ver })) // an Undo must not bring back the old version (→ false "changed elsewhere")
        }
        // edits made while the request was in flight were NOT sent: keep them and keep "unsaved"
        const cur = latest.current
        if (cur && !sameContent(cur, c2)) { setDirty(true); say('') }
        else { setDirty(false); history.current = []; say('Saved ✓') }
        for (const [id, draftId] of Array.from(fromDraft.current)) if (kept.has(id)) { fromDraft.current.delete(id); void drafts.remove(draftId) } // it is a property now
        force(x => x + 1)
        return true
      }
      else if (r.status === 401) { setExpired(true); setAuthed(false) }
      else if (r.status === 409) { const d = await r.json().catch(() => ({})); say('Not saved — changed elsewhere', true); tell('Not saved: changed elsewhere', d.error || 'The content was changed in another tab. Refresh (click the Basera logo) and save again.') }
      else {
        const d = await r.json().catch(() => ({}))
        const why = r.status === 400 ? explainSaveError(d, c2) : { text: String(d.error || `the server answered with an error (${r.status})`) } as ReturnType<typeof explainSaveError>
        say('Save failed — ' + why.text, true)
        if (why.propId) { setTab('properties'); setSel(why.propId) }
      }
    } catch { say('Save failed — is the server running?', true) }
    finally { savingRef.current = false; setSaving(false) }
    return false
  }
  /** Admin → Pricing: saves only the default price or only the calendar of one property. Everything else that is not saved stays as it is */
  const savePart = async (id: string, part: PricePart): Promise<boolean> => {
    const base = saved.current, old = base?.properties.find(p => p.id === id), now = latest.current?.properties.find(p => p.id === id)
    if (!base || !old || !now) return save() // a new property: it can only be saved as a whole
    return save({ ...base, properties: base.properties.map(p => (p.id === id ? withPart(old, now, part) : p)) })
  }
  /** Going to another section (or away from the open property): what is not saved is asked about first */
  const leaveTo = async (move: () => void) => {
    if (!(await mayLeave())) return
    // "Save" was clicked a moment ago: see how it ends first (one that waits for photos goes on by itself)
    while (savingRef.current && !uploadsRunning()) await new Promise(r => setTimeout(r, 100))
    // the Overview is only for viewing: it never saves, the changes stay for the section they belong to
    if (tab !== 'overview' && dirtyNow.current && !savingRef.current && !isViewer()) {
      const a = await askOther({ title: 'Save your changes first?', yes: 'Save and continue', other: 'Continue without saving', no: 'Stay here',
        ...(!uploadsRunning() && { undo: { label: 'Undo all changes', hint: 'Go back to the last save and continue. What you changed since then is lost.' } }),
        text: <>You have changes that are not saved. {uploadsRunning() ? 'Photos are still uploading: they are saved with your changes as soon as they are ready.' : 'If you continue without saving, they are kept in this window, but the website does not show them until you save.'}</> })
      if (!a) return
      if (a === 'undo') discardAll()
      if (a === 'yes') { const ok = save(); if (!uploadsRunning() && !(await ok)) return } // not saved: stay, the reason is on the screen
    }
    move()
  }
  const login = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loggingIn || lockUntil > Date.now()) return
    if (!openLogin) {
      if (!user.trim() && !pw) return setErr('Please enter your email / username and password.')
      if (!user.trim()) return setErr('Please enter your email or username.')
      if (!pw) return setErr('Please enter your password.')
    }
    setLoggingIn(true); setErr('')
    try {
      const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.trim(), password: pw }) })
      const d = await r.json().catch(() => ({}))
      if (r.ok) { role(d.role); tabFlag(true); setPw(''); setShowPw(false); setExpired(false); setAuthed(true); return }
      if (r.status === 429) {
        const until = Date.now() + (Number(d.retryAfter) || 900) * 1000
        setLockUntil(until)
        try { sessionStorage.setItem(LOCK_KEY, JSON.stringify({ until, msg: d.error || '' })) } catch {}
      }
      setErr(d.error || 'Login failed. Please try again.')
      setPw('')
    } catch { setErr('Cannot reach the server. Check that the website is running and try again.') }
    finally { setLoggingIn(false) }
  }
  const logout = async () => {
    if ((dirty || uploadsRunning()) && !(await askUser({ title: 'Log out without saving?', text: 'Your unsaved changes will be lost.', yes: 'Log out', no: 'Stay', danger: true }))) return
    if (!(await mayLeave())) return
    dropUploads(); setDirty(false); tabFlag(false); await fetch('/api/admin/login', { method: 'DELETE' }).catch(() => {}); role(); setAuthed(false); setC(null); setLoadErr(''); say(''); setUser(''); setPw('') }

  const page = { minHeight: '100vh', background: '#f5f1eb', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', color: '#2b2b2b' }
  const Logo = ({ light, onClick }: { light?: boolean; onClick?: () => void }) => (
    <a href="/admin" title="Refresh admin" onClick={e => { if (onClick) { e.preventDefault(); onClick() } }} style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: light ? 'white' : G }}>
      {/* same logo as the website header (white + gold, so it sits on the brand green) */}
      <span style={{ display: 'flex', alignItems: 'center', background: light ? 'transparent' : G, borderRadius: 12, padding: light ? 0 : '8px 14px' }}>
        <img src="/Images/basera-stays-logo-white-v2.png" alt="Basera Stay's" style={{ height: light ? 54 : 64, width: 'auto', display: 'block' }} />
      </span>
      <span className="adm-brand" style={{ lineHeight: 1.1, borderLeft: `1px solid ${light ? 'rgba(255,255,255,0.35)' : '#d9cdb8'}`, paddingLeft: 10 }}>
        <span style={{ display: 'block', fontSize: 12, opacity: 0.85, letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 600, color: light ? '#d6b26a' : G }}>Admin<br />Portal</span>
      </span>
    </a>
  )

  const cardDnd = useDragSortProps(c?.properties ?? [], v => update(c => ({ ...c, properties: v })))

  if (authed === null) return <div style={page} />
  const lockLeft = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000))
  if (!authed) return (
    <div style={{ ...page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'linear-gradient(160deg, #2f3a33 0%, #1c2420 55%, #121714 100%)' }}>
      <style>{ACTION_CSS + MENU_CSS}</style>
      <form onSubmit={login} noValidate style={{ ...S.card, width: '100%', maxWidth: 380, padding: 32, borderRadius: 20, boxShadow: '0 20px 50px rgba(0,0,0,0.25)', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Logo /></div>
        <p style={{ textAlign: 'center', color: '#6b5e4b', fontSize: 14, margin: '4px 0 10px' }}>Sign in to manage your Basera properties</p>
        {expired && <div role="status" style={{ background: '#fbe7c6', color: '#8a5a12', fontSize: 13, padding: '10px 12px', borderRadius: 10, margin: '8px 0' }}>Your session expired. Please log in again{c && dirty ? ' — your unsaved changes are kept' : ''}.</div>}
        {openLogin ? (
          <div role="status" style={{ background: '#e8f3ec', color: '#1f6b3a', fontSize: 13, padding: '10px 12px', borderRadius: 10, margin: '12px 0 0' }}>Quick login is on — just click <b>Log in</b>. (Local only; turn off with ADMIN_OPEN_LOGIN in server/.env)</div>
        ) : <>
        <label style={S.label} htmlFor="adm-user">Email or Username</label>
        <input id="adm-user" style={S.input} placeholder="Email or username" value={user} maxLength={100} disabled={loggingIn || lockLeft > 0}
          onChange={e => { setUser(e.target.value); setErr('') }} autoFocus autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <label style={S.label} htmlFor="adm-pw">Password</label>
        <div style={{ position: 'relative' }}>
          <input id="adm-pw" type={showPw ? 'text' : 'password'} style={{ ...S.input, paddingRight: 64 }} placeholder="Password" value={pw} maxLength={200} disabled={loggingIn || lockLeft > 0}
            onChange={e => { setPw(e.target.value); setErr('') }} autoComplete="current-password"
            onKeyUp={e => setCaps(e.getModifierState?.('CapsLock') ?? false)} onKeyDown={e => setCaps(e.getModifierState?.('CapsLock') ?? false)} />
          <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
            style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: G, fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '10px 12px', minHeight: 40 }}>{showPw ? 'Hide' : 'Show'}</button>
        </div>
        </>}
        {caps && <div style={{ color: '#8a5a12', fontSize: 12, marginTop: 6 }}>⇪ Caps Lock is on</div>}
        {err && <div role="alert" style={{ color: '#b91c1c', fontSize: 13, marginTop: 10, background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 10px', borderRadius: 8 }}>{err}{lockLeft > 0 && <> ({Math.floor(lockLeft / 60)}:{String(lockLeft % 60).padStart(2, '0')})</>}</div>}
        <button type="submit" disabled={loggingIn || lockLeft > 0} style={{ ...S.primary, width: '100%', marginTop: 18, padding: '12px 20px', opacity: loggingIn || lockLeft > 0 ? 0.6 : 1, cursor: loggingIn || lockLeft > 0 ? 'default' : 'pointer' }}>
          {loggingIn ? 'Signing in…' : lockLeft > 0 ? 'Locked — please wait' : 'Log in'}
        </button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load: the website must not keep admin styles */}
        <a href="/" style={{ display: 'block', textAlign: 'center', marginTop: 8, padding: '12px 0', fontSize: 14, color: G, textDecoration: 'none', fontWeight: 500 }}>← Back to website</a>
      </form>
    </div>
  )
  if (!c) return loadErr ? (
    <div style={{ ...page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <style>{ACTION_CSS + MENU_CSS}</style>
      <div role="alert" style={{ ...S.card, width: '100%', maxWidth: 440, textAlign: 'center', padding: 32, boxSizing: 'border-box' }}>
        <div style={{ fontSize: 30, marginBottom: 8 }} aria-hidden="true">⚠️</div>
        <h1 style={{ margin: '0 0 8px', fontSize: 20, color: G }}>Couldn&apos;t load the website content</h1>
        <p style={{ margin: '0 0 18px', fontSize: 14, color: '#6b5e4b', lineHeight: 1.5 }}>{loadErr} Nothing has been changed. Please try again in a moment.</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="ab ab-primary" autoFocus onClick={loadContent}>↻ Retry</button>
          <button className="ab" onClick={logout}>Log out</button>
        </div>
      </div>
    </div>
  ) : <div style={{ ...page, padding: '40px 20px' }}><div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 16 }}><Skeleton kind="tile" count={4} /><Skeleton label="" /></div></div>

  // new ids: never below the server's counter, the highest id on screen, or anything already handed out in this session
  idHigh.current = Math.max(idHigh.current, maxPropId(c))
  const nextId = () => { const id = Math.max(Number((c as Loaded).nextPropertyId) || 0, idHigh.current + 1); idHigh.current = id; return String(id) }

  /** "+ Add New Property": the id comes from the server, so no other admin (or draft) ever gets the same */
  const newWizard = async (draft?: PropertyDraft) => {
    if (starting.current) return
    starting.current = true
    try {
      let id = nextId()
      if (!isViewer()) {
        const r = await reserveId()
        if (!r.ok) { await tell('A new property cannot be started now', `${r.error} Please try again in a moment.`); return }
        id = r.data.id; idHigh.current = Math.max(idHigh.current, Number(id) || 0)
      }
      setWizard({ newId: id, draftId: draft?.id ?? id, draft })
    } finally { starting.current = false }
  }
  /** Goes on with a draft, in its newest version */
  const resumeDraft = async (id: string) => {
    const d = (await drafts.load()).find(x => x.id === id)
    if (!d) return tell('This draft is not there any more', 'It was deleted, or the property was created in the meantime.')
    forgetOpen(id)
    if ([...c.properties, ...(c.trash ?? [])].some(p => p.id === id)) return newWizard(d) // its id was taken: the property gets another one
    setWizard({ newId: id, draftId: id, draft: d })
  }
  // one that was created a moment ago is not offered again while it is being saved
  const draftList = drafts.list && drafts.list.filter(d => !Array.from(fromDraft.current).some(([pid, id]) => id === d.id && c.properties.some(p => p.id === pid)))
  const draftN = draftList?.length ?? 0

  const prop = c.properties.find(p => p.id === sel)
  // a change of type (Farm ↔ Hotel ↔ Airbnb) gives the property the next free code of its new type (FM / HL / AB)
  // base = the property np was made from: only what differs is changed, so a photo that arrives late undoes nothing else
  const setProp = (next: PropertyItem, base?: PropertyItem) => update(c => ({ ...c, properties: c.properties.map(p => {
    if (p.id !== next.id) return p
    const np: PropertyItem = base ? { ...p, ...Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== base[k as keyof PropertyItem])) } : next
    return codeLetters(p) !== codeLetters(np) ? { ...np, code: nextCode(np, [...c.properties, ...(c.trash ?? [])]) } : np
  }) }))
  const addProp = () => {
    const id = nextId()
    update(c => ({ ...c, properties: [...c.properties, newProperty(id)] })); setSel(id)
  }
  // Duplicate: copy a property (new id, new name, hidden, no photos/bookings) and open it for editing
  const dupProp = (fromId: string, title: string) => {
    const src = c.properties.find(p => p.id === fromId); if (!src) { setDupFrom(null); return }
    const id = nextId()
    copiedFrom.current[id] = src.title
    update(c => {
      const list = [...c.properties]
      const at = list.findIndex(p => p.id === fromId)
      const copy = duplicateOf(src, id, title)
      list.splice(at < 0 ? list.length : at + 1, 0, { ...copy, code: nextCode(copy, [...c.properties, ...(c.trash ?? [])]) }) // right after the original; next free code of its type
      return { ...c, properties: list }
    })
    setDupFrom(null); setTab('properties'); setSel(id)
  }
  // ---- Tags in Recovery: deleting a tag moves it AND every property in it to Recovery; restoring brings both back
  const tagsOf = (x: SiteContent) => stayTypesOf(x.stayTypes, true)
  const plainTags = (v: StayView): StayTypes => ({ farm: v.farm, hotel: v.hotel, splitSections: v.splitSections, extra: v.extra, trash: v.trash ?? [] })
  const removeTag = (k: StayKind) => {
    const st = tagsOf(c); const tag = st.extra.find(e => e.id === k); if (!tag) return
    const inTag = c.properties.filter(p => p.propertyType === k)
    setAsk({
      title: `Delete the tag “${tag.one || tag.label}”?`,
      name: `${tag.icon} ${tag.label}${inTag.length ? ` · ${inTag.length} ${inTag.length === 1 ? 'property' : 'properties'}` : ''}`,
      image: inTag[0]?.coverImage || inTag[0]?.images[0], icon: '🏷️',
      message: inTag.length
        ? `The tag and its ${inTag.length} ${inTag.length === 1 ? 'property' : 'properties'} (${inTag.slice(0, 4).map(p => p.cardTitle || p.title).join(', ')}${inTag.length > 4 ? '…' : ''}) will be removed from the website and moved to Recovery. Restoring the tag brings them all back.`
        : 'The tag will be moved to Recovery. You can restore it from there anytime.',
      confirmText: '🗑 Yes, delete tag',
      onYes: () => {
        const at = new Date().toISOString()
        update(x => {
          const v = tagsOf(x)
          const moving = x.properties.filter(p => p.propertyType === k)
          return {
            ...x,
            stayTypes: { ...plainTags(v), extra: v.extra.filter(e => e.id !== k), trash: [{ ...tag, deletedAt: at }, ...(v.trash ?? []).filter(e => e.id !== k)] },
            properties: x.properties.filter(p => p.propertyType !== k),
            trash: [...moving.map(p => ({ ...p, deletedAt: at })), ...(x.trash ?? [])],
          }
        })
        if (kindFilter === k) setKindFilter('all')
        if (sel && c.properties.some(p => p.id === sel && p.propertyType === k)) setSel(null)
      },
    })
  }
  /** Show / hide a tag. Hiding it hides its live properties too (the same switch as on their cards); showing it brings back only those */
  const hideTag = (k: StayKind) => {
    const list = tagsOf(c).list, tag = list.find(e => e.key === k); if (!tag) return
    if (!tag.hidden && list.filter(e => !e.hidden).length < 2) return void tell('At least one tag must stay visible', 'Show another tag first, then hide this one.')
    const live = tag.hidden ? [] : c.properties.filter(p => !p.hidden && kindOfP(p) === k)
    const flip = () => update(x => {
      const v = tagsOf(x), t = v.list.find(e => e.key === k)!, mine = (p: PropertyItem) => stayKind(p, x.stayTypes ?? null) === k
      const ids = t.hidden ? t.hid ?? [] : x.properties.filter(p => !p.hidden && mine(p)).map(p => p.id)
      const put = <T extends StayKindSettings>(e: T): T => ({ ...e, hidden: !t.hidden, hid: t.hidden ? [] : ids }), base = plainTags(v)
      return { ...x, properties: x.properties.map(p => (ids.includes(p.id) && mine(p) ? { ...p, hidden: !t.hidden } : p)),
        stayTypes: k === 'farm' || k === 'hotel' ? { ...base, [k]: put(base[k]) } : { ...base, extra: v.extra.map(e => (e.id === k ? put(e) : e)) } }
    })
    if (!live.length) return flip()
    setAsk({
      title: `Hide “${tag.one}” from the website?`, name: `${tag.icon} ${tag.label} · ${live.length === 1 ? '1 property' : `${live.length} properties`}`,
      image: live[0].coverImage || live[0].images[0], icon: '🙈',
      message: `Its section and ${live.length === 1 ? 'this property' : `these ${live.length} properties`} will not be on the website until you show the tag again. Nothing is deleted, and bookings stay.`,
      confirmText: 'Hide tag', onYes: flip,
    })
  }
  /** Brings a deleted tag back (if it is in Recovery) — with withProps, also every Recovery property that is in it */
  const restoreTagIn = (x: SiteContent, k: string, withProps: boolean): SiteContent => {
    const v = tagsOf(x); const tag = (v.trash ?? []).find(e => e.id === k); if (!tag) return x
    const { deletedAt: _d, ...back } = tag
    let props = x.properties, trash = x.trash ?? []
    if (withProps) {
      const used = new Set(props.map(p => p.id))
      const coming = trash.filter(p => p.propertyType === k).map(({ deletedAt: _x, ...p }) => ({ ...p, id: used.has(p.id) ? nextId() : p.id }))
      props = [...props, ...coming]; trash = trash.filter(p => p.propertyType !== k)
    }
    return { ...x, properties: props, trash, stayTypes: { ...plainTags(v), extra: [...v.extra.filter(e => e.id !== k), back], trash: (v.trash ?? []).filter(e => e.id !== k) } }
  }
  const restoreTag = (k: string) => update(x => restoreTagIn(x, k, true))
  const purgeTag = (k: string) => {
    const tag = (tagsOf(c).trash ?? []).find(e => e.id === k); if (!tag) return
    const n = (c.trash ?? []).filter(p => p.propertyType === k).length
    setAsk({
      title: 'Delete this tag permanently?', name: `${tag.icon} ${tag.label}`, permanent: true,
      message: `The tag is deleted for good.${n ? ` Its ${n} ${n === 1 ? 'property stays' : 'properties stay'} in Recovery (restoring ${n === 1 ? 'it' : 'one'} puts it under ${tagsOf(c).farm.label}).` : ''}`,
      confirmText: 'Delete permanently',
      onYes: () => update(x => { const v = tagsOf(x); return { ...x, stayTypes: { ...plainTags(v), trash: (v.trash ?? []).filter(e => e.id !== k) } } }),
    })
  }
  const delProp = (id: string) => {
    const p = c.properties.find(x => x.id === id); if (!p) return
    const today = new Date().toLocaleDateString('en-CA'), ahead = bookingDates.filter(b => b.propertyId === id && b.checkOut >= today).length
    setAsk({
      title: 'Are you sure you want to delete this property?',
      name: p.cardTitle || p.title, image: p.coverImage || p.images[0],
      message: `${ahead ? `It has ${plural(ahead, 'current or upcoming booking')}. Deleting it does not cancel ${ahead === 1 ? 'it' : 'them'}: tell the guest${ahead === 1 ? '' : 's'} first. ` : ''}It will be removed from the website and moved to the Recovery section. You can restore it from there anytime.`,
      confirmText: '🗑 Yes, delete',
      onYes: () => {
        delIdx.current[id] = c.properties.findIndex(x => x.id === id)
        update(c => ({ ...c, properties: c.properties.filter(x => x.id !== id), trash: [{ ...p, deletedAt: new Date().toISOString() }, ...(c.trash ?? [])] })); setSel(null)
        setDeleted({ id, title: p.cardTitle || p.title, at: Date.now() }); setToastHover(false)
      },
    })
  }
  const restoreProp = (id: string) => {
    const p = (c.trash ?? []).find(x => x.id === id); if (!p) return
    const { deletedAt, ...rest } = p
    // if the id got reused meanwhile, give the restored property a fresh one
    const clash = c.properties.some(x => x.id === rest.id)
    const newId = clash ? nextId() : rest.id
    // back to where it was before it was deleted (when known in this session), otherwise at the end
    const at = delIdx.current[id]; delete delIdx.current[id]
    update(c => {
      const list = [...c.properties]
      list.splice(at === undefined || at < 0 ? list.length : Math.min(at, list.length), 0, { ...rest, id: newId })
      const next = { ...c, trash: (c.trash ?? []).filter(x => x.id !== id), properties: list }
      return rest.propertyType ? restoreTagIn(next, rest.propertyType, false) : next // its tag was deleted too → bring the tag back, not the other properties
    })
  }
  const purgeProp = (id: string) => {
    const p = (c.trash ?? []).find(x => x.id === id); if (!p) return
    setAsk({
      title: 'Delete this property permanently?',
      name: p.cardTitle || p.title, image: p.coverImage || p.images[0], permanent: true,
      message: 'This property, its photos list, details and booked dates will be gone forever. This cannot be undone.',
      confirmText: 'Delete forever',
      onYes: () => update(c => ({ ...c, trash: (c.trash ?? []).filter(x => x.id !== id) })),
    })
  }
  const toggleHide = (id: string) => update(c => ({ ...c, properties: c.properties.map(p => p.id === id ? { ...p, hidden: !p.hidden } : p) }))
  const moveProp = (id: string, d: number) => update(c => {
    const a = [...c.properties]; const i = a.findIndex(p => p.id === id); const j = i + d
    if (j < 0 || j >= a.length) return c; [a[i], a[j]] = [a[j], a[i]]; return { ...c, properties: a }
  })

  const tagTrash = stayTypesOf(c.stayTypes, true).trash ?? []
  const trashN = (c.trash ?? []).length + tagTrash.length
  const SK = stayTypesOf(c.stayTypes)
  const kindOfP = (p: PropertyItem) => stayKind(p, c.stayTypes ?? null)
  const kindCounts: Record<string, number> = Object.fromEntries(SK.list.map(k => [k.key, c.properties.filter(p => kindOfP(p) === k.key).length]))
  // [key, full label, short label for phones, icon]
  const tabs: [Tab, string, string, string][] = [
    ['overview', 'Overview', 'Overview', IC.chart],
    ['properties', 'Properties & Availability', 'Properties', IC.home],
    ['pricing', 'Pricing', 'Pricing', IC.tag],
    ['hero', 'Hero / Slideshow', 'Hero', IC.image],
    ['reviews', 'What Our Guests Say', 'Reviews', IC.star],
    ['trusted', 'Trusted By', 'Trusted By', IC.video],
    ['contact', 'Send Us a Message', 'Contact', IC.mail],
    ['texts', 'Website Texts', 'Texts', IC.edit],
    ['enquiries', 'Enquiries', 'Enquiries', IC.inbox],
    ['leads', `Leads${dueLeads ? ` (${dueLeads})` : ''}`, `Leads${dueLeads ? ` (${dueLeads})` : ''}`, IC.target],
    ['bookings', 'Bookings', 'Bookings', IC.calendar],
    ['revenue', 'Revenue', 'Revenue', IC.rupee],
    ['finance', `Notes & Finance${dueNotes ? ` (${dueNotes})` : ''}`, `Notes & Finance${dueNotes ? ` (${dueNotes})` : ''}`, IC.wallet],
    ['channels', `Channel Manager${channelAlerts ? ` (${channelAlerts})` : ''}`, `Channel Manager${channelAlerts ? ` (${channelAlerts})` : ''}`, IC.sync],
    ['users', 'Admin team', 'Admins', IC.users],
    ...(draftN || drafts.err || tab === 'drafts' ? [['drafts', `Draft Properties${draftN ? ` (${draftN})` : ''}`, `Drafts${draftN ? ` (${draftN})` : ''}`, IC.edit] as [Tab, string, string, string]] : []),
    ['recovery', `Recovery${trashN ? ` (${trashN})` : ''}`, `Recovery${trashN ? ` (${trashN})` : ''}`, IC.trash],
  ]

  return (
    <div style={page}>
      <header className="adm-header">
        <div className="adm-top">
          <Logo light onClick={async () => { if (tab === 'overview') pickTab('properties'); else if (await mayLeave()) refreshAdmin() }} />
          {viewer && <span className="adm-viewer" title="You can open and try everything. Nothing is saved, sent or deleted.">Viewer</span>}
          <div style={{ flex: 1 }} />
          {saving ? <span className="adm-status" role="status"><span className="adm-status-t">{msg || 'Saving…'}</span></span>
            : msg ? <span className={'adm-status ' + (msgErr ? 'err' : 'ok')} role={msgErr ? 'alert' : 'status'} title={msg}><span className="adm-status-t">{msg}</span></span>
            : dirty && tab === 'overview' ? <span className="adm-status" role="status" title="Go back to the section you changed to save or undo"><span className="adm-dot" /><span className="adm-status-t">Unsaved changes</span></span>
            : dirty ? (
              // click = undo all unsaved changes (back to what is saved), same as ↻ Refresh
              <button type="button" className="adm-status adm-status-btn" onClick={() => refreshAdmin(true)} title="Click to undo all unsaved changes" aria-label="Unsaved changes — click to undo all">
                <span className="adm-dot" /><span className="hide-sm">Unsaved changes</span><span className="adm-undo">↺<span className="hide-xs"> Undo all</span></span>
              </button>
            ) : null}
          <div className="adm-actions">
            <a className="hb" href="/" target="_blank" title="Open the website in a new tab" aria-label="View site"><Icon d={IC.ext} /><span className="hb-l">View site</span></a>
            <button className="hb" title="Log out" aria-label="Log out" onClick={logout}><Icon d={IC.logout} /><span className="hb-l">Log out</span></button>
          </div>
          {tab !== 'overview' && <button className={'hb hb-save' + (dirty && !saving ? ' on' : '')} onClick={() => save()} disabled={!dirty || saving}><Icon d={IC.save} /><span>{saving ? 'Saving…' : <>Save<span className="hide-sm"> changes</span></>}</span></button>}
        </div>
        {msg && msgErr && !saving && <div className="adm-errbar" role="alert">{msg}</div>}
        {/* Hidden while editing a single property: the page has its own "← All properties" button */}
        <UploadStatus />
        {!(tab === 'properties' && prop) && (
        <nav className="adm-tabs" aria-label="Admin sections">
          <AdminMenu current={tab} onPick={k => pickTab(k as Tab)} groups={([['Every day', ['overview', 'enquiries', 'leads', 'bookings', 'revenue', 'finance', 'channels', 'properties', 'pricing']], ['Website', ['hero', 'reviews', 'trusted', 'contact', 'texts']], ['Admin', ['users', 'drafts', 'recovery']]] as [string, Tab[]][])
            .map(([t, keys]) => [t, keys.flatMap(k => { const x = tabs.find(y => y[0] === k); return x ? [{ key: k, label: x[2], icon: <Icon d={x[3]} /> }] : [] })])} />
          <div className="adm-tabs-in">
            {tabs.map(([k, l, short, icon]) => (
              <button key={k} className={'tab' + (tab === k ? ' on' : '')} aria-current={tab === k ? 'page' : undefined}
                ref={tab === k ? center : undefined}
                onClick={() => pickTab(k)}>
                <Icon d={icon} /><span className="tab-full">{l}</span><span className="tab-short">{short}</span>
              </button>
            ))}
          </div>
        </nav>
        )}
      </header>

      {dupFrom && (() => {
        const src = c.properties.find(p => p.id === dupFrom)
        return src ? <DuplicateDialog source={src} all={[...c.properties, ...(c.trash ?? [])]} onCancel={() => setDupFrom(null)} onCreate={t => dupProp(src.id, t)} /> : null
      })()}
      {ask && (
        <div onClick={() => setAsk(null)} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(20,20,20,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div ref={dlgRef} role="dialog" aria-modal="true" aria-labelledby="adm-ask-title" onClick={e => e.stopPropagation()} style={{ background: 'white', borderRadius: 20, width: '100%', maxWidth: 440, overflow: 'hidden', boxShadow: '0 25px 60px rgba(0,0,0,0.3)' }}>
            <div style={{ padding: '26px 26px 8px', textAlign: 'center' }}>
              <div style={{ width: 60, height: 60, borderRadius: '50%', background: ask.permanent ? '#fde2df' : '#fbe7c6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, margin: '0 auto 14px' }} aria-hidden="true">{ask.permanent ? '⚠️' : ask.icon ?? '🗑'}</div>
              <h2 id="adm-ask-title" style={{ margin: 0, fontSize: 20, color: '#1f1f1f' }}>{ask.title}</h2>
            </div>
            <div style={{ margin: '14px 26px', display: 'flex', gap: 12, alignItems: 'center', background: '#f7f3ec', borderRadius: 12, padding: 10 }}>
              {ask.image ? <img src={small(ask.image, 640)} alt="" style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} /> : <div style={{ width: 64, height: 48, borderRadius: 8, background: '#e4dccf', flexShrink: 0 }} />}
              <b style={{ fontSize: 14, lineHeight: 1.35 }}>{ask.name}</b>
            </div>
            <p style={{ margin: '0 26px', fontSize: 14, color: '#6b5e4b', lineHeight: 1.5, textAlign: 'center' }}>{ask.message}</p>
            <div style={{ display: 'flex', gap: 10, padding: 22 }}>
              <button autoFocus style={{ ...S.btn, flex: 1, padding: '12px', fontSize: 15 }} onClick={() => setAsk(null)}>Cancel</button>
              <button style={{ ...S.primary, flex: 1, padding: '12px', fontSize: 15, background: ask.permanent ? '#b91c1c' : '#c2410c' }} onClick={() => { ask.onYes(); setAsk(null) }}>{ask.confirmText}</button>
            </div>
          </div>
        </div>
      )}

      {deleted && (c.trash ?? []).some(t => t.id === deleted.id) && (
        <div key={deleted.at} onMouseEnter={() => setToastHover(true)} onMouseLeave={() => setToastHover(false)} role="status" style={{ position: 'fixed', bottom: 24, left: 16, right: 16, margin: '0 auto', width: 'fit-content', maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box', zIndex: 100, background: '#1f1f1f', color: 'white', borderRadius: 14, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', boxShadow: '0 10px 30px rgba(0,0,0,0.3)' }}>
          <span>🗑 <b>{deleted.title}</b> moved to <b>Recovery</b></span>
          <button style={{ ...S.btn, background: '#e8c77a', border: 'none', fontWeight: 600 }} onClick={() => { restoreProp(deleted.id); setDeleted(null) }}>↩ Undo</button>
          <button style={{ ...S.btn, background: 'transparent', color: 'white', border: '1px solid rgba(255,255,255,0.4)' }} onClick={() => leaveTo(() => { setTab('recovery'); setDeleted(null) })}>Open Recovery</button>
          <button aria-label="Dismiss" title="Dismiss" style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.75)', cursor: 'pointer', fontSize: 18, minWidth: 40, minHeight: 40, marginLeft: 'auto' }} onClick={() => setDeleted(null)}>✕</button>
        </div>
      )}

      <style>{ACTION_CSS + MENU_CSS}</style>
      {wizard && (
        <AddPropertyWizard
          key={wizard.draftId}
          newId={wizard.newId}
          draftId={wizard.draftId}
          draft={wizard.draft}
          onDraft={drafts.put}
          onCancel={how => {
            setWizard(null)
            if (isViewer()) return
            if (how === 'empty') void drafts.remove(wizard.draftId)
            else { void draftSent(wizard.draftId).then(drafts.load); if (how === 'kept') say('Saved in Draft Properties ✓', false, 5000) }
          }}
          stayTypes={c.stayTypes}
          existing={[...c.properties, ...(c.trash ?? [])]}
          codePrefix={c.contact.codePrefix}
          renderListings={(items, onChange) => <ListingsEditor p={{ ...newProperty("new"), listings: items }} onChange={onChange} />}
          onCreate={p => {
            const next = { ...c, properties: [...c.properties, p] }
            history.current = [...history.current.slice(-99), c]; lastPush.current = 0
            fromDraft.current.set(p.id, wizard.draftId)
            setC(next); setDirty(true); setWizard(null)
            setSel(null); setPriceFirst(p.id); setTab('pricing') // its price is the next thing to fill in
            save(next) // save straight away so the new property is not lost
          }}
        />
      )}
      <main className="ed-sq adm-all" style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 20px 60px' }}>
        {tab === 'properties' && !prop && (
          <div className="ed-sq pl-sq">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 26, color: G }}>All Properties</h1>
                <p style={{ margin: '4px 0 0', color: '#6b5e4b', fontSize: 14 }}>{c.properties.length} {c.properties.length === 1 ? 'property' : 'properties'}{c.properties.some(p => p.hidden) ? ` (${c.properties.filter(p => p.hidden).length} hidden from website)` : ''}<span className="pc-hint"> · Drag cards to change the order on the website · Click a property to edit it</span></p>
              </div>
              <button className="pc-add" style={{ ...S.primary, padding: '12px 22px', fontSize: 15 }} onClick={() => void newWizard()}>+ Add New Property</button>
            </div>
            <PropertiesCalendar content={c} />
            {(() => {
              const usedN = SK.list.filter(k => kindCounts[k.key] > 0).length
              return (
                <div className="kind-tabs" role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
                  {([['all', 'All', c.properties.length], ...SK.list.filter(k => !k.hidden || kindCounts[k.key]).map(k => [k.key, `${k.icon} ${k.label}`, kindCounts[k.key]])] as [string, string, number][]).map(([k, l, cnt]) => (
                    <button key={k} role="tab" aria-selected={kindFilter === k} onClick={() => setKindFilter(k)}
                      style={{ border: '1px solid ' + (kindFilter === k ? G : '#e2d8c6'), background: kindFilter === k ? G : 'white', color: kindFilter === k ? 'white' : '#3b3326', borderRadius: 999, padding: '8px 14px', minHeight: 38, fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                      {l} <span style={{ opacity: 0.75, marginLeft: 4 }}>{cnt}</span>
                    </button>
                  ))}
                  <span style={{ fontSize: 13, color: '#6b5e4b', marginLeft: 4 }}>
                    {usedN > 1 ? 'Website shows each tag as its own section.' : 'Give properties different tags (Property type) to show separate sections on the website.'}
                  </span>
                </div>
              )
            })()}
            {kindFilter !== 'all' && !c.properties.some(p => kindOfP(p) === kindFilter) && (
              <EmptyState icon="🏡" title={`No ${SK.get(kindFilter).label.toLowerCase()} yet.`}>Open a property and change its type, or use “Move to…” on a card.</EmptyState>
            )}
            <StayTypesEditor value={stayTypesOf(c.stayTypes, true)} counts={kindCounts} onRemoveTag={removeTag} onHideTag={hideTag} onChange={v => { update(x => ({ ...x, stayTypes: v })); if (kindFilter !== 'all' && !stayTypesOf(v).list.some(k => k.key === kindFilter)) setKindFilter('all') }} />
            {(() => {
              // same layout as the website: one section per type, 3 cards in a row, the rest below
              const g = guestsLow(guestFilter)
              const fitsGuests = (p: PropertyItem) => { const cap = maxGuestsOf(p.guests); return !g || cap === null || g <= cap }
              const card = (p: PropertyItem, idx: number) => {
                const img = p.coverImage || p.images[0]
                  const upcomingBooked = Array.from(new Set([...p.bookedDates, ...(isHotelStay(p) ? [] : bookingDates.filter(b => b.propertyId === p.id).flatMap(b => nightsOf(b.checkIn, b.checkOut).filter(d => !b.openDates.includes(d))))])).filter(d => d >= new Date().toLocaleDateString('en-CA')).length
                  return (
                    <div key={p.id} className="adm-card" {...cardDnd(idx)} style={{ ...cardDnd(idx).style, background: 'white', borderRadius: 16, overflow: 'hidden', border: '1px solid #ece4d6', boxShadow: '0 4px 14px rgba(60,45,20,0.07)', display: 'flex', flexDirection: 'column' }}>
                      <div className="pc-img" onClick={() => setSel(p.id)} style={{ position: 'relative', height: 190, background: '#eee6d8', cursor: 'pointer' }}>
                        {img ? <img src={small(img, 640)} alt="" loading="lazy" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                          : <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b5e4b' }}>No photo yet</div>}
                        <span style={{ position: 'absolute', bottom: 12, left: 12, background: 'rgba(0,0,0,0.75)', color: 'white', fontSize: 13, padding: '5px 10px', borderRadius: 6 }}>{p.cardPrice || p.price}</span>
                        {p.hidden && <div style={{ position: 'absolute', inset: 0, background: 'rgba(40,35,30,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ background: 'white', color: '#8a5a12', fontWeight: 700, fontSize: 14, padding: '6px 14px', borderRadius: 999 }}>🙈 Hidden from website</span></div>}
                      </div>
                      <div className="pc-body" style={{ padding: 18, flex: 1, display: 'flex', flexDirection: 'column' }}>
                        <h3 className="pc-title" onClick={() => setSel(p.id)} style={{ margin: 0, fontSize: 17, lineHeight: 1.35, color: '#1f1f1f', cursor: 'pointer' }}><span style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#6b5e4b', marginBottom: 2 }}>{codeOfProperty(p, c.contact.codePrefix)}</span>{p.title || p.cardTitle}{(() => { const k = SK.get(kindOfP(p)); return <span style={{ display: 'inline-block', marginLeft: '0.45em', padding: '0.12em 0.6em', fontSize: '0.72em', fontWeight: 600, lineHeight: 1.5, color: k.color, background: k.soft, border: `1px solid ${k.color}33`, borderRadius: 999, whiteSpace: 'nowrap', verticalAlign: '0.12em' }}>{k.icon}{k.icon && k.one ? ' ' : ''}{k.one}</span> })()}</h3>
                        {p.cardTitle && p.cardTitle !== p.title && <div style={{ color: '#8a7a62', fontSize: 13, marginTop: 4 }}>Gallery card: {p.cardTitle}</div>}
                        <div style={{ color: '#6b5e4b', fontSize: 14, marginTop: 6 }}>📍 {p.cardLocation || p.location || 'No location'}</div>
                        <div className="pc-meta" style={{ display: 'flex', gap: 14, fontSize: 14, color: '#444', marginTop: 10 }}>
                          <span>🛏️ {plural(p.bedrooms, 'Bedroom')}</span><span>🛁 {plural(p.bathrooms, 'Bath')}</span>
                        </div>
                        <div style={{ fontSize: 14, marginTop: 8, color: maxGuestsOf(p.guests) ? '#444' : '#b91c1c' }}>👥 {maxGuestsOf(p.guests) ? `Up to ${maxGuestsOf(p.guests)} guests` : 'Max guests not set'}</div>
                        <PlatformBadges property={p} title={p.cardTitle || p.title} style={{ marginTop: 10 }} />
                        <div className="pc-dates" style={{ fontSize: 13, marginTop: 10, color: upcomingBooked ? '#a3352a' : '#1f5f35' }}>📅 {upcomingBooked ? `${plural(upcomingBooked, 'upcoming date')} booked` : 'All upcoming dates available'}</div>
                        <div style={{ flex: 1 }} />
                        <div className="pc-row" style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                          <button className="ab ab-primary" style={{ flex: 1 }} onClick={() => setSel(p.id)}><Icon d={IC.edit} />Edit property</button>
                          <button className="ab pc-save" disabled={!dirty || saving} onClick={() => save()} title={dirty ? 'Save all changes' : 'No unsaved changes'}><Icon d={IC.save} />{saving ? 'Saving…' : 'Save'}</button>
                        </div>
                        <select className="ab pc-move" aria-label={`Tag / section of ${p.title || p.cardTitle}`} title="Choose which section this property shows in on the website"
                          style={{ marginTop: 10, width: '100%', cursor: 'pointer' }} value={kindOfP(p)}
                          onChange={e => setProp({ ...p, propertyType: kindValue(e.target.value) })}>
                          {SK.list.filter(k => !k.hidden || k.key === kindOfP(p)).map(k => <option key={k.key} value={k.key}>{k.key === kindOfP(p) ? `${k.icon} In: ${k.label}` : `Move to… ${k.icon} ${k.label}`}</option>)}
                        </select>
                        <div className="ab-bar">
                          <div className="ab-grp ab-grp-main">
                          <Toggle className="ab ab-ghost" on={!p.hidden} name={`Show ${p.code || p.title} on the website`} onChange={() => toggleHide(p.id)} title={p.hidden ? 'Show this property on the website' : 'Hide from the website without deleting'}>{p.hidden ? 'Hidden' : 'Live'}</Toggle>
                          <a className="ab ab-ghost" href={`/property/${p.id}`} target="_blank" title="Open the property page in a new tab"><Icon d={IC.ext} />View</a>
                          <button className="ab ab-ghost" disabled={!!dupFrom} onClick={() => setDupFrom(p.id)} title="Make a new property from a copy of this one"><Icon d={IC.copy} />Duplicate</button>
                          </div>
                          <div className="ab-grp ab-grp-icons">
                          <button className="ab ab-ghost ab-icon" disabled={idx === 0} onClick={() => moveProp(p.id, -1)} title="Move up" aria-label="Move up"><Icon d={IC.up} /></button>
                          <button className="ab ab-ghost ab-icon" disabled={idx === c.properties.length - 1} onClick={() => moveProp(p.id, 1)} title="Move down" aria-label="Move down"><Icon d={IC.down} /></button>
                          <button className="ab ab-ghost ab-icon ab-danger" onClick={() => delProp(p.id)} title="Delete (moves to Recovery)" aria-label="Delete"><Icon d={IC.trash} /></button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
              }
              return SK.list.filter(K => kindFilter === 'all' || kindFilter === K.key).map(K => {
                const k = K.key
                const all = c.properties.map((p, idx) => ({ p, idx })).filter(x => kindOfP(x.p) === k)
                if (!all.length) return null
                const list = all.filter(x => fitsGuests(x.p))
                return (
                  <section key={k} style={{ marginTop: 18 }}>
                    <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '12px 16px', background: K.soft, border: `1px solid ${K.color}33`, borderRadius: 14 }}>
                      <span aria-hidden="true" style={{ flexShrink: 0, width: 44, height: 44, display: 'grid', placeItems: 'center', fontSize: 24, background: '#fff', borderRadius: 12, boxShadow: `inset 0 0 0 1px ${K.color}33` }}>{K.icon}</span>
                      <div style={{ minWidth: 0 }}>
                        <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 18, fontWeight: 700, lineHeight: 1.3, color: '#1f2a22' }}>
                          {K.label}
                          <span style={{ fontSize: 12, fontWeight: 600, color: K.color, background: '#fff', border: `1px solid ${K.color}40`, borderRadius: 99, padding: '2px 10px', lineHeight: 1.5 }}>{list.length}{g ? ` of ${all.length}` : ''} {all.length === 1 ? 'property' : 'properties'}</span>
                        </h2>
                        {K.points && <p style={{ margin: '3px 0 0', color: '#5c5245', fontSize: 13.5, lineHeight: 1.45 }}>{K.points}</p>}
                      </div>
                    </div>
                    {list.length
                      ? <CardGrid>{list.map(x => card(x.p, x.idx))}</CardGrid>
                      : <EmptyState icon="🔎" title={`No ${K.label} property takes ${guestLabel(guestFilter).toLowerCase()}.`} />}
                  </section>
                )
              })
            })()}
          </div>
        )}

        {tab === 'properties' && prop && (
          <div className="ed-sq" data-tabfill>
            <style>{TAB_HINT_CSS}</style>
            <div className="ed-head">
              <button className="ab ab-back" onClick={() => leaveTo(() => setSel(null))}><Icon d={IC.back} />All properties</button>
              <div className="ed-title">
                <h1>{prop.cardTitle || prop.title}</h1>
                {prop.hidden && <span className="ed-badge">Hidden from website</span>}
              </div>
              <div className="ed-actions">
                <button className="ab" title="Undo last change (Ctrl/Cmd + Z)" disabled={!history.current.length} onClick={undo}><Icon d={IC.undo} />Undo</button>
                <button className="ab" title="Undo all changes since the last Save" disabled={!dirty} onClick={discardAll}><Icon d={IC.undoAll} />Undo all</button>
                <a className="ab" href={`/property/${prop.id}`} target="_blank" title="Open the property page in a new tab"><Icon d={IC.ext} />View</a>
                <Toggle className="ab" on={!prop.hidden} name="Show this property on the website" onChange={() => toggleHide(prop.id)} title={prop.hidden ? 'Show this property on the website' : 'Hide from the website without deleting'}>{prop.hidden ? 'Hidden' : 'Live'}</Toggle>
                <button className="ab" disabled={!!dupFrom} onClick={() => setDupFrom(prop.id)} title="Make a new property from a copy of this one"><Icon d={IC.copy} />Duplicate</button>
                <button className="ab ab-del" onClick={() => delProp(prop.id)} title="Delete (moves to Recovery)"><Icon d={IC.trash} />Delete</button>
                <button className="ab ab-primary" disabled={!dirty || saving} onClick={() => save()}><Icon d={IC.save} />{saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</button>
              </div>
            </div>
            <p className="tab-hint">{TAB_HINT}</p>
            {copiedFrom.current[prop.id] && (
              <div role="note" style={{ background: '#eef4ff', border: '1px solid #b9cdf5', borderRadius: 12, padding: '12px 16px', margin: '0 0 16px', fontSize: 14, color: '#1e3a6b', lineHeight: 1.5 }}>
                ⧉ <b>Copy of “{copiedFrom.current[prop.id]}”.</b> Change what is different, add this property’s photos{prop.images.length ? ' ✓' : ''}
                {' '}and booking links, then <b>Save</b>. It stays hidden from the website until you turn its <b>Hidden</b> switch to <b>Live</b>.
              </div>
            )}
            {dirty && (
              <div className="ed-float" role="region" aria-label="Unsaved changes">
                <span className="ed-float-t"><span className="adm-dot" />Unsaved changes</span>
                <button className="ab" title="Undo last change (Ctrl/Cmd + Z)" disabled={!history.current.length} onClick={undo}><Icon d={IC.undo} />Undo</button>
                <button className="ab" title="Undo all changes since the last Save" onClick={discardAll}><Icon d={IC.undoAll} />Undo all</button>
                <button className="ab ab-primary" disabled={saving} onClick={() => save()}><Icon d={IC.save} />{saving ? 'Saving…' : 'Save changes'}</button>
              </div>
            )}
            <PropertyEditor key={prop.id} p={prop} set={np => setProp(np, prop)} change={fn => update(c => ({ ...c, properties: c.properties.map(x => (x.id === prop.id ? fn(x) : x)) }))} bookings={bookingDates.filter(b => b.propertyId === prop.id && b.checkOut >= new Date().toLocaleDateString('en-CA'))} savedVersion={c.version} onJump={toBookings} onPricing={() => { void leaveTo(() => { setSel(null); setPriceFirst(prop.id); setTab('pricing'); window.scrollTo({ top: 0 }) }) }} commonRules={commonStrictRules(c.strictRules)[codeLetters(prop)]}
              onCommonRules={v => { const k = codeLetters(prop); update(c => ({ ...c, strictRules: { ...commonStrictRules(c.strictRules), [k]: v } })) }} stayTypes={c.stayTypes} codePrefix={c.contact.codePrefix} allProps={[...c.properties, ...(c.trash ?? [])]} onCopyAll={v => update(c => ({ ...c, properties: c.properties.map(x => ({ ...x, listings: v.map(l => ({ ...l })) })) }))} />
            {dirty && <div style={{ height: 90 }} aria-hidden="true" />}{/* room so the floating bar never covers the last fields */}
          </div>
        )}

        {tab === 'hero' && (
          <div>
            <PageHead title="Hero / Slideshow" text="The first screen of the home page: its title, button and slides." />
            <div style={S.card}>
              <Field label="Hero title" value={c.hero.title} onChange={v => update(c => ({ ...c, hero: { ...c.hero, title: v } }))} />
              <Field label="Button text" value={c.hero.buttonText} onChange={v => update(c => ({ ...c, hero: { ...c.hero, buttonText: v } }))} />
              <Field label="Button link" value={c.hero.buttonLink} onChange={v => update(c => ({ ...c, hero: { ...c.hero, buttonLink: v } }))} inputProps={{ maxLength: 500, 'aria-invalid': !okButtonLink(c.hero.buttonLink) }} />
              {okButtonLink(c.hero.buttonLink)
                ? <p style={{ color: '#6b5e4b', fontSize: 13, margin: '4px 0 0' }}>A page on this website (starts with /, for example /farmhouses-in-gurgaon) or a full link starting with https://</p>
                : <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '4px 0 0' }}>{c.hero.buttonLink.trim() ? 'This link must start with / (for example /farmhouses-in-gurgaon) or with https://' : 'Enter a link, for example /farmhouses-in-gurgaon'} — changes cannot be saved until this is fixed.</p>}
            </div>
            <div style={S.card}>
              <h3 style={{ marginTop: 0 }}>Small texts on the website</h3>
              <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Leave a box empty to use the text shown in grey.</p>
              {([
                ['scrollText', 'Homepage: text above the scroll line'],
                ['galleryTitle', 'Gallery page: big heading'],
                ['tagline', 'Gallery page + footer: line under the heading'],
                ['taglineNote', 'Gallery page + footer: note in brackets'],
              ] as const).map(([k, label]) => (
                <Field key={k} label={label} value={c.hero[k] ?? ''} onChange={v => update(c => ({ ...c, hero: { ...c.hero, [k]: v } }))} inputProps={{ placeholder: TEXT_DEFAULTS[k], maxLength: 120 }} />
              ))}
            </div>
            {c.hero.slides.length === 0 && <p role="status" style={{ background: '#fbe7c6', color: '#8a5a12', borderRadius: 12, padding: '10px 14px', fontSize: 13, margin: '0 0 16px' }}>No slides — the homepage hero has no photo. Add at least one below.</p>}
            {c.hero.slides.length > 1 && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Drag ⠿ to change the order of the slides.</p>}
            <SortableRows items={c.hero.slides} onChange={v => update(c => ({ ...c, hero: { ...c.hero, slides: v } }))} name="slide">
            {(s, i, handle) => {
              const setS = (ns: Slide) => update(c => ({ ...c, hero: { ...c.hero, slides: c.hero.slides.map((x, k) => k === i ? ns : x) } }))
              return (
                <div style={S.card}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{handle}<strong>Slide {i + 1}</strong></div>
                  <SingleMedia label="Image" value={s.image} onChange={v => setS({ ...s, image: v })} />
                  <AltField label="Photo description (alt text, for Google search)" value={s.alt ?? ''} onChange={v => setS({ ...s, alt: v })} />
                  <button style={{ ...S.danger, marginTop: 10 }} onClick={async () => {
                    if (c.hero.slides.length === 1 && !(await askUser({ title: 'Remove the last slide?', text: 'Without it the top of the home page will have no photo.', yes: 'Remove', no: 'Keep' }))) return
                    update(c => ({ ...c, hero: { ...c.hero, slides: c.hero.slides.filter((_, k) => k !== i) } }))
                  }}>Remove slide</button>
                </div>
              )
            }}
            </SortableRows>
            <AddPhotos grid label="+ Add slides (upload images)" to={{ id: 'hero', title: 'Hero slides', have: c.hero.slides.map(s => s.image), add: u => update(c => ({ ...c, hero: { ...c.hero, slides: [...c.hero.slides, ...u.map(image => ({ image, alt: '' }))] } })) }} />
          </div>
        )}

        {tab === 'reviews' && (
          <div>
            <PageHead title="What Our Guests Say" text="Guest reviews on the home page." />
            <ShowSection on={!c.reviews.hidden} keeps="Your reviews" onChange={() => update(c => ({ ...c, reviews: { ...c.reviews, hidden: !c.reviews.hidden } }))} />
            <div style={S.card}><Field label="Section title" value={c.reviews.title} onChange={v => update(c => ({ ...c, reviews: { ...c.reviews, title: v } }))} /></div>
            {c.reviews.items.length > 1 && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Drag ⠿ to change the order of the reviews.</p>}
            <SortableRows items={c.reviews.items} onChange={v => update(c => ({ ...c, reviews: { ...c.reviews, items: v } }))} name="review" keyOf={x => x.id}>
            {(r, i, handle) => {
              const setR = (nr: Review) => update(c => ({ ...c, reviews: { ...c.reviews, items: c.reviews.items.map((x, k) => k === i ? nr : x) } }))
              return (
                <div style={S.card}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{handle}<strong>Review {i + 1}</strong></div>
                  <Field label="Reviewer name" value={r.reviewer} onChange={v => setR({ ...r, reviewer: v })} />
                  <Field label="Source (Google, Airbnb…)" value={r.source} onChange={v => setR({ ...r, source: v })} />
                  <RatingField value={r.rating} onChange={v => setR({ ...r, rating: v })} />
                  <Field label="Review text" area value={r.reviewText} onChange={v => setR({ ...r, reviewText: v })} />
                  <SingleMedia label="Source logo" value={r.image} onChange={v => setR({ ...r, image: v })} />
                  <ImageList id={`review${r.id}`} title="Guest review" add={u => update(c => ({ ...c, reviews: { ...c.reviews, items: c.reviews.items.map(x => (x.id === r.id ? { ...x, photos: plusPhotos(x.photos, u) } : x)) } }))} label="Guest photos" images={r.photos} onChange={v => setR({ ...r, photos: v, photoAlts: Object.fromEntries(Object.entries(r.photoAlts ?? {}).filter(([src]) => v.includes(src))) })} alts={r.photoAlts ?? {}} onAltsChange={v => setR({ ...r, photoAlts: v })} />
                  <button style={{ ...S.danger, marginTop: 10 }} onClick={() => update(c => ({ ...c, reviews: { ...c.reviews, items: c.reviews.items.filter((_, k) => k !== i) } }))}>Remove review</button>
                </div>
              )
            }}
            </SortableRows>
            <button style={S.primary} onClick={() => update(c => ({ ...c, reviews: { ...c.reviews, items: [...c.reviews.items, { id: Math.max(0, ...c.reviews.items.map(x => x.id)) + 1, source: 'Google', reviewer: '', reviewText: '', image: '', rating: 5, photos: [] }] } }))}>+ Add review</button>
          </div>
        )}

        {tab === 'overview' && <DashboardPanel report={(ids, label) => <OverviewBookings content={c} ids={ids} label={label} />} unsaved={dirty} stayTypes={c.stayTypes} />}
        {tab === 'texts' && <TextsEditor value={c.texts ?? {}} onChange={v => update(c => ({ ...c, texts: v }))} propertyUrl={(() => { const v = c.properties.find(x => !x.hidden); return v ? propertyPath(v, c.properties) : undefined })()} />}
        {tab === 'enquiries' && <EnquiriesPanel properties={c.properties} />}
        {tab === 'leads' && <LeadsPanel properties={c.properties} onDue={setDueLeads} />}
        {tab === 'bookings' && <BookingsPanel content={c} onProperty={fromBooking} jump={jump} onJumped={() => setJump(null)} />}
        {tab === 'revenue' && <RevenuePanel content={c} onJump={toBookings} />}
        {tab === 'pricing' && <PricingPanel first={priceFirst} onFirst={() => setPriceFirst('')} saved={saved.current?.properties ?? []} saving={saving} onSave={savePart} bookings={bookingDates} content={c}
          onChange={(id, fn) => update(c => ({ ...c, properties: c.properties.map(p => (p.id === id ? fn(p) : p)) }))}
          // a price is not a change of the photos or amenities: “Update” could not save those, and the page stayed unsaved
          onRooms={(id, v) => update(c => ({ ...c, properties: c.properties.map(p => (p.id === id ? { ...syncRooms(p, v), images: p.images, coverImage: p.coverImage, imageAlts: p.imageAlts, amenities: p.amenities } : p)) }))} />}
        {tab === 'channels' && <ChannelPanel content={c} onJump={toBookings} onAlerts={setChannelAlerts} />}
        {tab === 'finance' && <FinancePanel content={c} onJump={toBookings} onDue={setDueNotes} />}
        {tab === 'users' && <UsersPanel />}

        {tab === 'drafts' && <DraftsPanel list={draftList} err={drafts.err} stayTypes={c.stayTypes} onOpen={async id => { await resumeDraft(id) }} onNew={() => void newWizard()} onRetry={() => void drafts.load()} onDelete={drafts.remove} />}
        {tab === 'recovery' && (
          <div>
            <h1 style={{ margin: 0, fontSize: 26, color: G }}>Recovery</h1>
            <p style={{ margin: '4px 0 20px', color: '#6b5e4b', fontSize: 14 }}>Deleted properties stay here. Restore them back to the website, or delete them permanently.</p>
            {trashN === 0 && <div style={{ ...S.card, textAlign: 'center', color: '#6b5e4b', padding: 40 }}>Nothing here. Deleted properties and tags will appear in this section.</div>}
            {tagTrash.length > 0 && (
              <div style={{ marginBottom: 26 }}>
                <h2 style={{ fontSize: 18, margin: '0 0 10px', color: '#3b3326' }}>🏷️ Deleted tags</h2>
                <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
                  {tagTrash.map(t => {
                    const props = (c.trash ?? []).filter(p => p.propertyType === t.id)
                    return (
                      <div key={t.id} style={{ background: 'white', borderRadius: 16, border: '1px solid #ece4d6', borderLeft: `5px solid ${t.color}`, padding: 18, boxShadow: '0 4px 14px rgba(60,45,20,0.07)' }}>
                        <h3 style={{ margin: 0, fontSize: 16 }}>{t.icon} {t.label}</h3>
                        <div style={{ color: '#6b5e4b', fontSize: 13, marginTop: 6 }}>Deleted {t.deletedAt ? new Date(t.deletedAt).toLocaleString() : ''}</div>
                        <div style={{ color: '#3b3326', fontSize: 13, marginTop: 6 }}>{props.length ? `${props.length} ${props.length === 1 ? 'property' : 'properties'}: ${props.map(p => p.cardTitle || p.title).join(', ')}` : 'No properties in Recovery with this tag'}</div>
                        <button style={{ ...S.primary, width: '100%', marginTop: 14 }} onClick={() => restoreTag(t.id)}>↩ Restore tag{props.length ? ` + ${props.length} ${props.length === 1 ? 'property' : 'properties'}` : ''}</button>
                        <button style={{ ...S.danger, width: '100%', marginTop: 8, padding: '9px 12px', fontSize: 13 }} onClick={() => purgeTag(t.id)}>Delete tag permanently</button>
                      </div>
                    )
                  })}
                </div>
                {(c.trash ?? []).length > 0 && <h2 style={{ fontSize: 18, margin: '26px 0 0', color: '#3b3326' }}>🏠 Deleted properties</h2>}
              </div>
            )}
            <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
              {(c.trash ?? []).map(p => {
                const img = p.coverImage || p.images[0]
                return (
                  <div key={p.id} style={{ background: 'white', borderRadius: 16, overflow: 'hidden', border: '1px solid #ece4d6', boxShadow: '0 4px 14px rgba(60,45,20,0.07)' }}>
                    <div style={{ height: 160, background: '#eee6d8', filter: 'grayscale(0.6)' }}>{img && <img src={small(img, 640)} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}</div>
                    <div style={{ padding: 18 }}>
                      <h3 style={{ margin: 0, fontSize: 16 }}>{p.cardTitle || p.title}</h3>
                      <div style={{ color: '#6b5e4b', fontSize: 13, marginTop: 6 }}>Deleted {p.deletedAt ? new Date(p.deletedAt).toLocaleString() : ''}</div>
                      {(() => { const t = tagTrash.find(x => x.id === p.propertyType); return t ? <div style={{ fontSize: 12, marginTop: 6, color: '#8a5a12' }}>🏷️ In deleted tag “{t.label}” (restoring brings the tag back too)</div> : null })()}
                      <button style={{ ...S.primary, width: '100%', marginTop: 14 }} onClick={() => restoreProp(p.id)}>↩ Restore property</button>
                      <button style={{ ...S.danger, width: '100%', marginTop: 8, padding: '9px 12px', fontSize: 13 }} onClick={() => purgeProp(p.id)}>Delete permanently</button>
                    </div>
                  </div>
                )
              })}
            </div>
            {trashN > 0 && <p style={{ fontSize: 13, color: '#8a5a12', marginTop: 16 }}>Remember to click <b>Save changes</b> after restoring or deleting.</p>}
          </div>
        )}

        {tab === 'contact' && (() => {
          const ct: ContactSettings = c.contact
          const setCt = (n: Partial<ContactSettings>) => update(c => ({ ...c, contact: { ...c.contact, ...n } }))
          return (
            <div>
            <PageHead title="Send Us a Message" text="The enquiry form, footer and contact page." />
              <div style={S.card}>
                <h3 style={{ marginTop: 0 }}>Enquiry form on every property page</h3>
                <Field label="Form title" value={ct.formTitle} onChange={v => setCt({ formTitle: v })} />
                <Field label="Form subtitle" value={ct.formSubtitle} onChange={v => setCt({ formSubtitle: v })} />
                <Field label="Submit button text" value={ct.buttonText} onChange={v => setCt({ buttonText: v })} />
              </div>
              <div style={S.card}>
                <h3 style={{ marginTop: 0 }}>Footer & contact details</h3>
                <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Leave a box empty to use the value shown in grey.</p>
                <Field label="Brand name in footer" value={ct.footerBrand ?? ''} onChange={v => setCt({ footerBrand: v })} inputProps={{ placeholder: SITE_DEFAULTS.footerBrand, maxLength: 80 }} />
                <Field label="Email (footer + contact page)" value={ct.email ?? ''} onChange={v => setCt({ email: v })} inputProps={{ placeholder: SITE_DEFAULTS.email, type: 'email', maxLength: 120 }} />
                {!!ct.email?.trim() && !/^\S+@\S+\.\S+$/.test(ct.email.trim()) && <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '-6px 0 8px' }}>Enter a valid email address</p>}
                <Field label="Instagram link" value={ct.instagram ?? ''} onChange={v => setCt({ instagram: v })} inputProps={{ placeholder: SITE_DEFAULTS.instagram, maxLength: 300 }} />
                {!!ct.instagram?.trim() && !/^https:\/\/\S+$/.test(ct.instagram.trim()) && <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '-6px 0 8px' }}>Instagram link must start with https://</p>}
                <Field label="Copyright line (bottom of footer)" value={ct.copyright ?? ''} onChange={v => setCt({ copyright: v })} inputProps={{ placeholder: SITE_DEFAULTS.copyright, maxLength: 200 }} />
              </div>
              <div style={S.card}>
                <h3 style={{ marginTop: 0 }}>Contact page: About Our Properties</h3>
                <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Leave a box empty to use the text shown in grey.</p>
                <Field label="Section title" value={ct.aboutTitle ?? ''} onChange={v => setCt({ aboutTitle: v })} inputProps={{ placeholder: CONTACT_PAGE_DEFAULTS.aboutTitle, maxLength: 120 }} />
                <TextBox label="About points (each line = one point)" value={ct.aboutText ?? ''} placeholder={CONTACT_PAGE_DEFAULTS.aboutText} max={3000} onChange={v => setCt({ aboutText: v })} />
                <Field label="Text shown under the name on property pages" value={ct.unitSuffix ?? ''} onChange={v => setCt({ unitSuffix: v })} inputProps={{ placeholder: CONTACT_PAGE_DEFAULTS.unitSuffix, maxLength: 80 }} />
              </div>
              <div style={S.card}>
                <h3 style={{ marginTop: 0 }}>Property code (shown on every property page)</h3>
                <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 6px' }}>Each property has its own code by type: <b>FM</b> farm (FM001), <b>HL</b> hotel (HL001), <b>AB</b> Airbnb (AB001). A new property gets the next free number; you can change it on the property&apos;s page. Two properties can never share a code.</p>
                <Field label="Label before the code" value={ct.codeLabel ?? ''} onChange={v => setCt({ codeLabel: v })} inputProps={{ placeholder: CONTACT_PAGE_DEFAULTS.codeLabel, maxLength: 60 }} />
                <p style={{ fontSize: 13, color: '#6b5e4b', margin: '6px 0 0' }}>Preview: {(ct.codeLabel?.trim() || CONTACT_PAGE_DEFAULTS.codeLabel)}: <b>FM001</b></p>
              </div>
              <div style={S.card}>
                <h3 style={{ marginTop: 0 }}>After the message is sent</h3>
                <Field label="Success title" value={ct.successTitle} onChange={v => setCt({ successTitle: v })} />
                <Field label="Success message" area value={ct.successMessage} onChange={v => setCt({ successMessage: v })} />
                <div style={S.label}>Phone / WhatsApp numbers</div>
                <SortableRows items={ct.phones} onChange={v => setCt({ phones: v })} name="phone number">
                {(ph, i, handle) => (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {handle}
                    <input style={{ ...S.input, flex: 1, minWidth: 160 }} aria-label={`Phone ${i + 1}: number shown to guests`} maxLength={30} placeholder="Shown number e.g. +91 92112 55393" value={ph.number} onChange={e => setCt({ phones: ct.phones.map((x, k) => k === i ? { ...x, number: e.target.value.replace(/[^\d\s+().-]/g, '') } : x) })} />
                    <input style={{ ...S.input, flex: 1, minWidth: 160 }} aria-label={`Phone ${i + 1}: WhatsApp number, digits with country code`} inputMode="numeric" placeholder="WhatsApp e.g. 919211255393" value={ph.whatsapp} onChange={e => setCt({ phones: ct.phones.map((x, k) => k === i ? { ...x, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 15) } : x) })} />
                    <button style={S.danger} aria-label={`Remove phone ${i + 1}`} onClick={() => setCt({ phones: ct.phones.filter((_, k) => k !== i) })}>✕</button>
                    {!ph.whatsapp && <p style={{ flexBasis: '100%', color: '#92400e', fontSize: 13, margin: 0 }}>No WhatsApp number — the WhatsApp button will be hidden for this number. Add it with the country code (e.g. 919211255393) to show the button.</p>}
                  </div>
                )}
                </SortableRows>
                <button style={S.btn} onClick={() => setCt({ phones: [...ct.phones, { number: '', whatsapp: '' }] })}>+ Add number</button>
              </div>
            </div>
          )
        })()}

        {tab === 'trusted' && (
          <div>
            <PageHead title="Trusted By" text="Guest photos and videos on the home page." />
            <ShowSection on={!c.trustedBy.hidden} keeps="Your photos and videos" onChange={() => update(c => ({ ...c, trustedBy: { ...c.trustedBy, hidden: !c.trustedBy.hidden } }))} />
            <div style={S.card}><Field label="Section title" value={c.trustedBy.title} onChange={v => update(c => ({ ...c, trustedBy: { ...c.trustedBy, title: v } }))} /></div>
            {!c.trustedBy.hidden && !c.trustedBy.reels.some(r => r.videoUrl || r.image) && <p style={{ fontSize: 14, color: '#6b5e4b', margin: '0 0 12px' }}>Nothing added yet, so the website shows your property photos here. Add a photo or video and it takes their place.</p>}
            {c.trustedBy.reels.length > 1 && <p style={{ fontSize: 13, color: '#6b5e4b', margin: '0 0 10px' }}>Drag ⠿ to change the order. Photos and videos can be mixed.</p>}
            <SortableRows items={c.trustedBy.reels} onChange={v => update(c => ({ ...c, trustedBy: { ...c.trustedBy, reels: v } }))} name="item" keyOf={x => x.id}>
            {(r, i, handle) => {
              const setR = (nr: Reel) => update(c => ({ ...c, trustedBy: { ...c.trustedBy, reels: c.trustedBy.reels.map((x, k) => k === i ? nr : x) } }))
              return (
                <div style={S.card}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{handle}<strong>{r.image !== undefined ? 'Photo' : 'Video'} {i + 1}</strong></div>
                  <div className="tb-item"><div>
                  {r.image !== undefined ? <SingleMedia label="Photo" value={r.image} onChange={v => setR({ ...r, image: v })} /> : <SingleMedia video label="Video" value={r.videoUrl} onChange={v => setR({ ...r, videoUrl: v })} />}
                  </div><div>
                  <Field label="Title" value={r.title} onChange={v => setR({ ...r, title: v })} />
                  <Field label="Subtitle" value={r.subtitle} onChange={v => setR({ ...r, subtitle: v })} />
                  </div></div>
                  <button style={{ ...S.danger, marginTop: 10 }} onClick={() => update(c => ({ ...c, trustedBy: { ...c.trustedBy, reels: c.trustedBy.reels.filter((_, k) => k !== i) } }))}>Remove {r.image !== undefined ? 'photo' : 'video'}</button>
                </div>
              )
            }}
            </SortableRows>
            <div className="tb-add">
              <AddPhotos grid label="+ Add photos" accept="image/*" to={{ id: 'reel-photos', title: 'Trusted by: photos', have: c.trustedBy.reels.map(r => r.image ?? ''), add: u => update(c => ({ ...c, trustedBy: { ...c.trustedBy, reels: [...c.trustedBy.reels, ...u.map((image, k) => ({ id: Date.now() + k, title: 'Guest photo', subtitle: 'Guest moment', videoUrl: '', image }))] } })) }} />
              <AddPhotos grid label="+ Add videos" accept="video/*" to={{ id: 'reel-videos', title: 'Trusted by: videos', have: c.trustedBy.reels.map(r => r.videoUrl), add: u => update(c => ({ ...c, trustedBy: { ...c.trustedBy, reels: [...c.trustedBy.reels, ...u.map((videoUrl, k) => ({ id: Date.now() + k, title: 'Guest reel', subtitle: 'Guest moment', videoUrl }))] } })) }} />
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
