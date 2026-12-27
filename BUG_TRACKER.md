# Bug tracker: Basera Stays admin

Audit of 26 December 2026. 16 confirmed bugs: 15 fixed and retested, 1 blocked.

| ID | Severity | Category | Module | Bug | Retest |
|---|---|---|---|---|---|
| BAS-QA-001 | High | Functional | Properties, Hero, all photo uploads | Text typed while a photo was uploading was put back to its old value when the upload ended. | Passed |
| BAS-QA-002 | High | Functional | Properties | Prices typed in the wizard during a photo upload were lost. | Passed |
| BAS-QA-003 | Medium | UI | Bookings | A filled booking form was thrown away by Back, Cancel, another tab or Log out, without a question. | Passed |
| BAS-QA-004 | Medium | UI | Bookings | Opening a booking that somebody else had deleted said "Backend not connected", with instructions about MongoDB. | Passed |
| BAS-QA-005 | Medium | Logic | Properties | The delete question said nothing about current or upcoming bookings. | Passed |
| BAS-QA-006 | Medium | Functional | Login | Reloading while the server was busy or restarting showed the login page, as if logged out. | Passed |
| BAS-QA-007 | Low | UI | Overview | The cards react to Enter but not to Space (keyboard users). | Passed |
| BAS-QA-008 | High | API | Bookings / payments | A payment could vanish when somebody saved the same booking at the same moment. | Passed |
| BAS-QA-009 | Low | UI | Properties | Pressing Esc in the wizard opened the "Discard?" question and closed it again at once. | Passed |
| BAS-QA-010 | Low | UI | Enquiries | React error in the console, and a border that could go missing, when an enquiry became read. | Passed |
| BAS-QA-011 | Low | UI | Property editor | On very narrow phones the Save button ran off the screen and "Undo all" was cut to "Un". | Passed |
| BAS-QA-012 | Low | UI | Properties | The texts told the admin to press "Unhide", a button that does not exist. | Passed |
| BAS-QA-013 | Low | Logic | Properties | From midnight to 05:30 in India, yesterday still counted as an "upcoming" booked date. | Passed |
| BAS-QA-014 | Low | Functional | Project | Lint could not run: no configuration, it stopped at a question. | Passed |
| BAS-QA-015 | Medium | Functional | Project | The full browser suite could not pass. | Passed |
| BAS-QA-016 | Low | UI | Website | 13 photo paths in the sample content point to files that are not in `public/Images`. | Blocked |

## BAS-QA-001

- **Module:** Properties, Hero, all photo uploads
- **Page:** Property editor; Hero / Slideshow
- **Category:** Functional
- **Severity:** High
- **Description:** Text typed while a photo was uploading was put back to its old value when the upload ended.
- **Steps to reproduce:** 1. Open a property. 2. Add a photo. 3. While it says "Uploading…", change the name. 4. Wait for the upload to end.
- **Expected:** The new name stays.
- **Actual:** The name went back to the old one ("TYPED DURING UPLOAD" became "QA Palm Farm"). Same on Hero ("HERO TYPED" became "Basera").
- **Evidence:** Browser check r1; e2e test BAS-QA-001 fails on the original code, passes now
- **Root cause:** `UploadButton` finished with the copy of the page it had when the upload began, and wrote that whole copy back.
- **Fix applied:** It now adds the photo to what is on the screen when the upload ends, and an editor change only touches the fields that differ. `app/admin/page.tsx`
- **Retest status:** Passed

## BAS-QA-002

- **Module:** Properties
- **Page:** Add new property (hotel)
- **Category:** Functional
- **Severity:** High
- **Description:** Prices typed in the wizard during a photo upload were lost.
- **Steps to reproduce:** 1. Add new property, Hotel. 2. Photos: upload. 3. Go back to Basics and type a room price before the upload ends.
- **Expected:** The price stays.
- **Actual:** The price was empty again.
- **Evidence:** PR-02; e2e test BAS-QA-002 fails before, passes now
- **Root cause:** Same cause as BAS-QA-001, in the wizard.
- **Fix applied:** Photos are added to the form as it is at the end of the upload. `app/admin/AddPropertyWizard.tsx`
- **Retest status:** Passed

## BAS-QA-003

- **Module:** Bookings
- **Page:** New / edit booking
- **Category:** UI
- **Severity:** Medium
- **Description:** A filled booking form was thrown away by Back, Cancel, another tab or Log out, without a question.
- **Steps to reproduce:** 1. New booking. 2. Type a guest name. 3. Click "← Back" or another tab.
- **Expected:** A question first, as in the other forms.
- **Actual:** Everything typed was gone at once.
- **Evidence:** BK-02, BK-03; e2e test BAS-QA-003 fails before, passes now
- **Root cause:** The form had no check for unsaved text.
- **Fix applied:** New "Leave without saving?" question (`app/admin/leaveGuard.ts`), also when closing or reloading the page. Choosing only a property does not count as typing.
- **Retest status:** Passed

## BAS-QA-004

- **Module:** Bookings
- **Page:** Booking detail
- **Category:** UI
- **Severity:** Medium
- **Description:** Opening a booking that somebody else had deleted said "Backend not connected", with instructions about MongoDB.
- **Steps to reproduce:** 1. Show the list. 2. Delete the booking in another window. 3. Click it.
- **Expected:** A message that this booking no longer exists.
- **Actual:** "Backend not connected … Start it (cd server && npm run dev)".
- **Evidence:** BK-12; e2e test BAS-QA-004 fails before, passes now
- **Root cause:** Every 404 was treated as "no server".
- **Fix applied:** Only a missing server or route says so; other 404s show "Not found" and the reason. Old MongoDB text removed. `app/admin/BackendPanels.tsx`
- **Retest status:** Passed

## BAS-QA-005

- **Module:** Properties
- **Page:** Delete property
- **Category:** Logic
- **Severity:** Medium
- **Description:** The delete question said nothing about current or upcoming bookings.
- **Steps to reproduce:** 1. Make a booking in the future. 2. Delete that property.
- **Expected:** A warning that guests are booked.
- **Actual:** Only "It will be removed from the website and moved to Recovery".
- **Evidence:** PR-08; e2e test BAS-QA-005 fails before, passes now
- **Root cause:** The dialog did not look at the bookings.
- **Fix applied:** It now names the number of bookings and says that they are not cancelled. Deleting works as before. `app/admin/page.tsx`
- **Retest status:** Passed

## BAS-QA-006

- **Module:** Login
- **Page:** Any page, on reload
- **Category:** Functional
- **Severity:** Medium
- **Description:** Reloading while the server was busy or restarting showed the login page, as if logged out.
- **Steps to reproduce:** 1. Log in. 2. Let the server answer 429 or 500. 3. Reload.
- **Expected:** An error with Retry; the session is kept.
- **Actual:** The login form.
- **Evidence:** r429; e2e test BAS-QA-006 fails before, passes now
- **Root cause:** An error answer was read as "not logged in".
- **Fix applied:** Only a clear "not logged in" logs out. The server still checks every request. `app/admin/page.tsx`
- **Retest status:** Passed

## BAS-QA-007

- **Module:** Overview
- **Page:** Property type cards
- **Category:** UI
- **Severity:** Low
- **Description:** The cards react to Enter but not to Space (keyboard users).
- **Steps to reproduce:** 1. Tab to "Farmhouses". 2. Press Space.
- **Expected:** The card opens.
- **Actual:** Nothing happened.
- **Evidence:** OV-01; e2e test BAS-QA-007 fails before, passes now
- **Root cause:** Only Enter was handled.
- **Fix applied:** Space added. `app/admin/BackendPanels.tsx`
- **Retest status:** Passed

## BAS-QA-008

- **Module:** Bookings / payments
- **Page:** Booking API
- **Category:** API
- **Severity:** High
- **Description:** A payment could vanish when somebody saved the same booking at the same moment.
- **Steps to reproduce:** Send "add payment" and "save booking" for one booking at the same time.
- **Expected:** One of them is refused, or both are kept.
- **Actual:** Both answered "saved", and the payment was gone: 15 of 15 tries.
- **Evidence:** race.mjs: 15/15 lost before, 0/15 after; API test "a payment and an edit sent at the same moment"
- **Root cause:** The "changed by someone else" check ran before the save was locked.
- **Fix applied:** The booking is locked and checked again inside the same transaction. `booking.service.js`, `booking.repository.js`
- **Retest status:** Passed

## BAS-QA-009

- **Module:** Properties
- **Page:** Add new property
- **Category:** UI
- **Severity:** Low
- **Description:** Pressing Esc in the wizard opened the "Discard?" question and closed it again at once.
- **Steps to reproduce:** 1. Type a name. 2. Press Esc.
- **Expected:** The question stays until it is answered.
- **Actual:** Nothing seemed to happen. (Nothing was lost.)
- **Evidence:** DL-01; second half of e2e test BAS-QA-002
- **Root cause:** The same key press also answered the new question.
- **Fix applied:** The question opens a moment after the key press. `app/admin/askDialog.tsx`
- **Retest status:** Passed

## BAS-QA-010

- **Module:** Enquiries
- **Page:** Enquiry card
- **Category:** UI
- **Severity:** Low
- **Description:** React error in the console, and a border that could go missing, when an enquiry became read.
- **Steps to reproduce:** 1. Open Enquiries. 2. Mark one as read.
- **Expected:** No error, normal border.
- **Actual:** Console error about `border` and `borderLeft`.
- **Evidence:** RT-ENQ: border 1px on all sides, no error
- **Root cause:** Two border styles that conflict were mixed.
- **Fix applied:** One consistent style. `app/admin/EnquiriesPanel.tsx`
- **Retest status:** Passed

## BAS-QA-011

- **Module:** Property editor
- **Page:** Save bar at 320 px
- **Category:** UI
- **Severity:** Low
- **Description:** On very narrow phones the Save button ran off the screen and "Undo all" was cut to "Un".
- **Steps to reproduce:** 1. 320 × 568. 2. Edit a property and type.
- **Expected:** Everything fits.
- **Actual:** Save ended at 322 px of 320.
- **Evidence:** RS-320-D2 failed before, passes now; phone e2e test
- **Root cause:** Fixed paddings.
- **Fix applied:** Smaller spacing below 360 px; Undo becomes a 40 px icon button. `app/admin/page.tsx`
- **Retest status:** Passed

## BAS-QA-012

- **Module:** Properties
- **Page:** Duplicate property
- **Category:** UI
- **Severity:** Low
- **Description:** The texts told the admin to press "Unhide", a button that does not exist.
- **Steps to reproduce:** Duplicate a property and read the banner.
- **Expected:** The name of the real control.
- **Actual:** "until you press Unhide"; the control is a Live/Hidden switch.
- **Evidence:** PR-06, RT-06
- **Root cause:** Old wording.
- **Fix applied:** Both texts name the switch. `page.tsx`, `DuplicateDialog.tsx`
- **Retest status:** Passed

## BAS-QA-013

- **Module:** Properties
- **Page:** Property card
- **Category:** Logic
- **Severity:** Low
- **Description:** From midnight to 05:30 in India, yesterday still counted as an "upcoming" booked date.
- **Steps to reproduce:** Block one date and look at the card at 01:00 the next day.
- **Expected:** "All upcoming dates available".
- **Actual:** "1 upcoming date booked".
- **Evidence:** e2e test BAS-QA-013 (clock set to 01:00 IST) fails before, passes now
- **Root cause:** "Today" was taken in UTC.
- **Fix applied:** The day of the admin's own clock. `app/admin/page.tsx`
- **Retest status:** Passed

## BAS-QA-014

- **Module:** Project
- **Page:** `npm run lint`
- **Category:** Functional
- **Severity:** Low
- **Description:** Lint could not run: no configuration, it stopped at a question.
- **Steps to reproduce:** Run `npm run lint`.
- **Expected:** A result.
- **Actual:** An interactive prompt.
- **Evidence:** Lint now ends with no errors
- **Root cause:** `.eslintrc.json` was missing (the packages were installed).
- **Fix applied:** Configuration added and 11 lint errors resolved. Warnings remain (mostly plain `<img>`).
- **Retest status:** Passed

## BAS-QA-015

- **Module:** Project
- **Page:** `npm run test:e2e`
- **Category:** Functional
- **Severity:** Medium
- **Description:** The full browser suite could not pass.
- **Steps to reproduce:** Run the whole suite.
- **Expected:** All pass.
- **Actual:** Many failures.
- **Evidence:** Every test file passes now
- **Root cause:** (a) The API limit of 600 calls per 15 minutes ran out part way. (b) The files shared one database, so bookings of one file broke the next.
- **Fix applied:** Limit configurable (`API_LIMIT`, still 600 by default); each test file gets a new database and API. `env.js`, `rateLimit.js`, `tests/e2e/run.mjs`
- **Retest status:** Passed

## BAS-QA-016

- **Module:** Website
- **Page:** Sample content `data/content.json`
- **Category:** UI
- **Severity:** Low
- **Description:** 13 photo paths in the sample content point to files that are not in `public/Images`.
- **Steps to reproduce:** Seed a new database with the sample file and open the home page.
- **Expected:** Photos.
- **Actual:** Broken photos (400).
- **Evidence:** List: compare the paths with `public/Images`
- **Root cause:** The files are not in the project.
- **Fix applied:** **Not fixed:** the original photos are needed, or a decision which ones to use. Only a site filled from this file is affected; your live content was not checked.
- **Retest status:** Blocked

## Suspected, then ruled out

- Progress bar broken at a total of ₹0: a ₹0 booking is refused ("Enter Final amount").
- `trash` in the public content: always an empty list for visitors.
