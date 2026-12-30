# QA audit report: Basera Stays

30 December 2026. It adds to `QA_REPORT.md` and `BUG_TRACKER.md` (26 December).

Scope: this repository only (website, admin, API, AI agent). The other projects in the parent folder were not audited.
All tests ran on this computer with separate test databases. The live server was not changed. Nothing is committed or deployed.

## Status

| Category | Status |
|---|---|
| Admin functionality | Pass, except one open point: the same expense or salary can be entered twice at the same instant |
| User functionality | Pass |
| Authentication | Pass, with one decision open: public sign-up is on by default |
| Authorization | Pass |
| Form validation | Pass |
| Security | No serious hole found; open points are listed below |
| Responsive UI | Pass, 320 to 1920 px |
| Accessibility | Pass for serious and critical automatic checks; no test with a screen reader |
| Performance | Pass on this computer; not measured on the live server or a real phone network |
| Error handling | Pass |
| Playwright E2E | Pass: 140 of 140 in Chrome on the production build; part of the suite in Firefox and WebKit |
| Production build | Pass |

## 1. Architecture

- Website and admin: Next.js 15, React 19, TypeScript. The admin is one page, `/admin`.
- API: Express 4 and PostgreSQL in `server/`; roles admin, viewer, user; login by HTTP-only cookie.
- `ai-agent/`: Python FastAPI with its own database. Photos: S3 or the server's disk.

## 2. Admin modules tested

Every admin section was opened at 7 widths and checked for script errors, failed requests and accessibility. The features are tested in depth by the suite: properties and drafts, pricing, bookings, bookings of other sites, calendar, channels, check-ins, no-show, enquiries, leads, finance, revenue, reviews, reminders, texts, photo library, people and viewer rights.

## 3. User modules tested

Home, the farmhouse, hotel and Airbnb lists, property pages, search and availability, contact and enquiry forms, guest ID and payment links, old addresses, 404 pages.

## 4. Complete workflows

- Property: add, draft, publish, edit, delete, restore
- Booking: create, pay, edit, cancel, no-show and undo
- Enquiry: website form to admin inbox to lead
- Two admins working at the same time; expired session; server not reachable

## 5. Tests created

- `server/tests/audit.test.js` (6): simultaneous saves, no-show against a new booking, follow-up dates, old booking form, login check on every admin route, junk input on every route.
- `tests/e2e/audit.test.mjs` (6): all pages and sections at 7 widths, accessibility, two windows editing one booking, phone field and button sizes, videos and swiping on phones.
- `tests/e2e/`: Firefox and WebKit (`PW_BROWSER`), production build (`E2E_PROD=1`), and `test-results/report.html` with screenshots, plus a trace from the second try.
- `calendar`, `noshow` and `revenue` tests were changed to match the earlier redesign of those screens. `regression` had a wait that checked nothing; this is corrected.

## 6 to 9. Tests executed

| Suite | Passed | Failed | Skipped |
|---|---|---|---|
| API | 191 | 0 | 2 (need a Redis server) |
| Browser, Chrome, production build | 140 | 0 | 0 |
| Browser, Firefox and WebKit: `audit` and `public` files | all | 0 | the other 44 files were not run there |
| AI agent | 109 | 0 | 0 |
| Type check, lint, build | pass | | lint gives warnings |
| `npm audit` (website, server) | 0 known problems | | |

Two phone-menu steps cannot be done by Playwright in some browsers: a real swipe (Chrome only) and the mouse wheel in phone WebKit.

**Not tested:** real email, WhatsApp, payments, S3 and Google Drive (stand-ins were used); real phones; load with many users; the live server.

## 10 to 12. Bugs, causes and fixes

| # | Priority | Bug | Cause | Fix |
|---|---|---|---|---|
| 1 | P1 | Two admins press "Save changes" together: one loses the work without a message | The version was checked without a lock | The row is locked; the second admin is told |
| 2 | P1 | Undoing a no-show while a new booking is made could book the same dates twice | Dates were checked outside the lock | Check and save happen under the date lock, also for bookings of other sites |
| 3 | P1 | An old form of another site's booking overwrote a colleague's newer change | No check for changes in between | The server refuses and tells the admin to open it again |
| 4 | P2 | A follow-up without a visit date erased the saved visit date | A missing date was read as "empty" | A missing date leaves the saved one |
| 5 | P3 | Property names in the Overview table worked only with a mouse | The row was not a button | Real button |
| 6 | P3 | Pale text in reviews, the property picker, the wizard preview and the guest field in Firefox | Low contrast | Darker text, white background |
| 7 | P3 | nginx accepted 1 GB, but Next.js cuts uploads at 210 MB | Two different limits | Both 210 MB. **Needs a deploy to take effect** |
| 8 | P4 | Setup guide described MongoDB; `ai-agent/.env.example` was not in git | Out of date; ignore rule | Corrected |

Tests for bugs 1, 2 and 4 were seen failing before the fix. The test for bug 3 was written before the fix but not run on the old code.

## 13. Security vulnerabilities

No way past login, no access to another role's data, no SQL injection or script injection was found. Every admin route answers 401 without login and 403 for a normal user. No real secret was found in the git history by a search for common key patterns.

Open points:
- **Public sign-up is on** unless `ALLOW_REGISTRATION=false`. New accounts have no admin rights, but the site has no sign-up page, and the answer shows whether an email is registered.

## 14. Security fixes

The upload limit (bug 7). Bugs 1 to 3 protect data, not access.

## 15. UI/UX improvements

Bugs 5 and 6, and these changes for phones (the design stays the same):
- Enquiry fields have 16px text, so an iPhone no longer zooms in when a field is tapped.
- Larger tap areas: calendar arrows, carousel dots, "Explore Farmhouse", map link, property names.
- Reviews and "Trusted by" can be swiped.
- The hero title no longer touches the screen edges; the contact form has wider fields.
- The phone can fill in name and email by itself. "1 properties" now reads "1 property".

## 16. Performance

"Trusted by" videos used to download and change every 7 seconds even if the visitor never scrolled to them. Now they load only when that section is near, which saves mobile data. No other slow point was found. Production build on this computer, phone size, test data: main content visible in 60 to 92 ms, no layout shift, 257 to 349 kB per public page. `/api/content`: median 1.3 ms. Real photos and a phone network will be slower.

## 17. Remaining risks

- Two admins entering the same expense or salary at the same instant can both succeed. A double click by one admin is covered.
- During early test runs, the test website read photo addresses that do not exist from the live site (reading only), because `.env.local` names it. The test runner now prevents this.
- Admin sends 348 kB of script on first load; this matters only on slow phones.

## 18. Next steps

1. Review and commit the changes, then deploy, including `deploy/nginx.conf`.
2. Set `ALLOW_REGISTRATION=false` on the server if nobody should sign up.
3. Decide on the double-entry point in finance.
4. Try booking, payment link and upload once on a real iPhone and Android phone.
