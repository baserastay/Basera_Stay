# QA report: Basera Stays admin

26 December 2026

## Summary

The admin works well and its server-side protection held in every check. The audit confirmed **16 bugs: 15 are fixed and retested, 1 is blocked** because photo files are missing.
Three could lose data: text or prices typed during a photo upload (BAS-QA-001, 002), and a payment saved at the same moment as an edit (BAS-QA-008).

| Check after the fixes | Result |
|---|---|
| Type check, lint, production build | Pass (lint still gives warnings) |
| API tests | 142 passed, 0 failed, 2 skipped (Redis) |
| Browser tests | 90 of 90 passed, run in parts (see `TEST_COVERAGE.md`) |
| Regression tests on the original code | all 8 fail there, as they should |

## Application structure

- Website and admin: Next.js 15 and React 19. The admin is one page, `/admin`, with 14 sections.
- API: Express 4 in `server/`, PostgreSQL, roles admin, viewer and user.
- Website content is edited in the browser and saved with "Save changes". Bookings, finance, enquiries and people are saved at once.

## Pages, features and workflows

The page list, every check and what was left out are in `TEST_COVERAGE.md`. Workflows tested from start to end:
- property: add, publish, edit, duplicate, delete, restore
- booking: create, PDF and messages, guest ID, payment, edit, cancel, no-show, delete
- website enquiry: form, admin inbox, status, note, delete
- people: add viewer, limits, block, delete
- two admins at once, expired session, failed save, server not reachable

## Security

Passed: no access without login; a viewer can read but every write is refused by the server; sign-up gives no admin rights; requests from other websites are blocked; fake images are refused; scripts in text are not run; private property data does not reach visitors; logout ends the session on the server.

## Bugs by severity

| Critical | High | Medium | Low |
|---|---|---|---|
| 0 | 3 | 5 | 8 |

Details, causes and fixes: `BUG_TRACKER.md`. Changed files: `FIXES_SUMMARY.md`.

**Common causes:** slow actions that finished with an old copy of the page (001, 002); a check made before the lock (008); errors read as something else (004, 006); forms without a question before closing (003).

## Design and use

The 14 sections look consistent on desktop and phone. Nothing ran off the screen at the five sizes after BAS-QA-011 was fixed.

Suggestions, not changed because they look intended:
- The logo and "Undo all" drop unsaved website changes without a question.
- Sections have no address of their own: a reload always opens Properties, and the browser's Back button leaves the admin.

## Remaining issues

1. **BAS-QA-016:** 13 sample photos are missing.
2. `server/README.md` still describes MongoDB; the app uses PostgreSQL.
3. Platform bookings have no "changed by someone else" check: the last save wins. Seen in the code, not tested.
4. The development settings hold live mail, WhatsApp and Drive keys next to a copy of real customer data. Separate test keys would be safer.

## Blocked

Real messages, Drive, S3, Redis and booking-site connections were not tested; reasons in `TEST_COVERAGE.md`.

## Assessment

Based on what was tested, the admin is ready for daily use once these changes are reviewed and deployed. Before relying on them, send one real test email and WhatsApp message to yourself, and check one connected booking site.
