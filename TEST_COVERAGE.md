# Test coverage

All tests ran in Chrome through Playwright or against the API, on throwaway databases without your mail, WhatsApp or Drive keys.
**This is not 100% coverage:** see "Not tested".

| Suite | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|
| API (`npm run test:api`) | 144 | 142 | 0 | 2 (need a Redis server) |
| Browser suite (`npm run test:e2e`, 33 files) | 90 | 90 | 0 | 0 |
| Audit checks, functions | 64 | 64 | 0 | 0 |
| Audit checks, screen sizes | 95 | 95 | 0 | 0 |

"Passed" is the last result of each test. Some failed before the fixes, and some audit scripts had mistakes of their own that were corrected and run again.
The browser suite ran in five parts, several at a time, not in one uninterrupted go. The phone test failed at first when parts ran side by side, because it read the screen too early; it now waits for the redraw and passed on every later run.

## Pages

| Admin page | Opened at 5 sizes | What was exercised |
|---|---|---|
| Overview | Yes | cards by mouse and keyboard, calendar, monthly report |
| Properties & Availability | Yes | add, edit, undo, duplicate, hide, delete, restore, blocked dates, platform bookings, tags, order |
| Hero / Slideshow | Yes | texts, slides, upload |
| What Our Guests Say | Yes | edit, validation, hide section, order |
| Trusted By | Yes | photos, videos, edit, order |
| Send Us a Message | Yes | texts, phone numbers |
| Website Texts | Yes | search, edit, original back |
| Enquiries | Yes | list, pages, search, filters, status, note, delete |
| Bookings | Yes | create, edit, payments, cancel, no-show, delete, search, calendar, PDF, guest ID, UPI, messages |
| Revenue | Yes | months, types, one property |
| Notes & Finance | Yes | expense, diesel, revenue, notes: add, edit, delete |
| Channel Manager | Yes | not connected, connect a calendar, errors, log (with a local test calendar) |
| Admin team | Yes | viewer: add, edit, block, unblock, password, delete |
| Recovery | Yes | restore |

Public pages (home, lists, property, contact, guest ID, payment page, 404) are covered by the browser suite.
Sizes: 1920×1080, 1440×900, 768×1024, 390×844, 320×568. Five forms were opened and filled in at each size: booking, platform booking, property editor, add property, expense.

## Audit checks

### Bookings

| ID | Check | Result |
|---|---|---|
| BK-01 | Empty form: Save refused, nothing created | Passed |
| BK-02 | Filled form: Back warns before discarding | Passed |
| BK-03 | Filled form: switching tab warns before discarding | Passed |
| BK-04 | Create: double click on Save makes one booking | Passed |
| BK-05 | Server stored the right money and dates | Passed |
| BK-06 | Website shows the nights as booked | Passed |
| BK-07 | Detail: refresh and back to list keep the booking | Passed |
| BK-08 | API: payment above the balance refused | Passed |
| BK-10 | Search: finds, clears, no result | Passed |
| BK-11 | Cancel booking: keep first, then confirm; dates open again | Passed |
| BK-12 | Deleted elsewhere: opening it explains it is gone | Passed |
| BK-13 | Total ₹0: progress bar has a valid width | Passed |

### Security

| ID | Check | Result |
|---|---|---|
| SE-01 | Anonymous reads refused on every admin route | Passed |
| SE-02 | Anonymous writes refused | Passed |
| SE-03 | Session cookie is HttpOnly and SameSite | Passed |
| SE-04 | Viewer can read, every write is 403 on the server | Passed |
| SE-05 | Self sign-up gets no admin access | Passed |
| SE-06 | Cross-site write blocked | Passed |
| SE-07 | Public content has no private property data | Passed |
| SE-08 | Bad ids and injection text answer 4xx, not 500 | Passed |
| SE-09 | Admin cannot demote, block or delete themselves | Passed |
| SE-10 | Upload: script disguised as image, SVG, traversal name refused | Passed |
| SE-11 | Logout ends the session on the server | Passed |
| SE-12 | Stored XSS text in enquiry is kept as text | Passed |

### Enquiries

| ID | Check | Result |
|---|---|---|
| EN-01 | List loads, unread first, pager works | Passed |
| EN-02 | Search + clear filters | Passed |
| EN-03 | Script text is shown, not run | Passed |
| EN-04 | Mark read, contacted, close, reopen are saved | Passed |
| EN-05 | Note is saved and survives a reload | Passed |
| EN-06 | Delete: Keep first, then confirm | Passed |

### Properties

| ID | Check | Result |
|---|---|---|
| PR-01 | Wizard: empty step 1 shows errors and stays | Passed |
| PR-02 | Wizard hotel: a price typed while a photo uploads is kept | Passed |
| PR-03 | Wizard: Esc asks before discarding | Passed |
| PR-04 | Wizard farmhouse: create, save, on the website | Passed |
| PR-05 | Edit title: Undo, Undo all, save, reload | Passed |
| PR-06 | Duplicate: banner names a control that exists | Passed |
| PR-07 | Copy saved hidden, not on the website | Passed |
| PR-08 | Delete: Cancel keeps it; dialog mentions upcoming bookings | Passed |
| PR-09 | Delete → Recovery → Restore | Passed |
| PR-10 | Save with a price in letters is refused with a reason | Passed |

### Finance and notes

| ID | Check | Result |
|---|---|---|
| FI-01 | Expense: empty refused, saved, listed | Passed |
| FI-02 | Notes: saves by itself, survives reload; delete keep/confirm | Passed |
| FI-03 | Expense: edit, delete keep/confirm, totals follow | Passed |

### Admin team

| ID | Check | Result |
|---|---|---|
| US-01 | Add viewer: validation, then created | Passed |
| US-02 | Duplicate login ID refused | Passed |
| US-03 | Viewer UI: save is stopped with a clear message | Passed |
| US-04 | Block: viewer is out at once; unblock | Passed |
| US-05 | Edit details saved | Passed |
| US-06 | Delete: cancel, then confirm | Passed |
| US-07 | Session expiry while editing keeps the edit | Passed |

### Home page sections

| ID | Check | Result |
|---|---|---|
| HS-01 | What Our Guests Say: a changed text reaches the website, then is put back | Passed |
| HS-02 | Trusted By: a changed text reaches the website, then is put back | Passed |
| HS-03 | Send Us a Message: a changed text reaches the website, then is put back | Passed |
| HS-04 | Reviews: add empty review is refused with a reason; removing it saves | Passed |
| HS-05 | Hide section: home page loses it, then shown again | Passed |

### Dialogs

| ID | Check | Result |
|---|---|---|
| DL-01 | Wizard: Esc asks before discarding (dialog stays open) | Passed |
| DL-02 | Wizard: ✕ asks | Passed |
| DL-03 | Finance form: Esc asks before discarding | Passed |
| DL-04 | Delete-property dialog: Esc closes it | Passed |

### Website texts, two tabs

| ID | Check | Result |
|---|---|---|
| TX-01 | Search, change, public, original back | Passed |
| TX-02 | Two tabs: the older save is refused, nothing overwritten | Passed |

### Overview

| ID | Check | Result |
|---|---|---|
| OV-01 | Overview kind cards answer to Space as well as Enter | Passed |

### Retests

| ID | Check | Result |
|---|---|---|
| RT-06 | Duplicate banner names the Live/Hidden switch | Passed |
| RT-ENQ | Enquiry read: full border, no React style error | Passed |

### Screen sizes

`RS-<width>-<0…13>`: the 14 pages at 5 sizes (70 checks). `RS-<width>-D<0…4>`: the 5 forms at 5 sizes (25 checks). Each looks for content outside the screen.

## Not tested

| What | Why |
|---|---|
| Real emails, WhatsApp messages, Google Drive | Blocked: the keys in `server/.env` are live, so using them could reach real guests |
| Amazon S3 photos, Redis | Blocked: no test account or server |
| Real Airbnb, Booking.com, MakeMyTrip, Channex connections | Blocked: need real partner accounts |
| Your real data and the live website | Left alone on purpose |
| Safari, Firefox and real phones | Only Chrome, with phone sizes simulated |
| Screen readers, many users at once, slow networks | Not part of this run |
| Every single button at every size | Pages were checked at all sizes; not each control was pressed at each size |
| Deleting forever from Recovery through the screen | Not pressed in the audit checks |
