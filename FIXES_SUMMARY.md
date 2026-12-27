# Fixes summary

Nothing is committed. Your own uncommitted work was kept.

## Admin

| File | Change | Bugs |
|---|---|---|
| `app/admin/page.tsx` | uploads keep typed text; delete warning; errors are not a logout; local date; narrow phones; question before leaving a booking | 001, 003, 005, 006, 011, 012, 013 |
| `app/admin/AddPropertyWizard.tsx` | uploads keep typed prices | 002 |
| `app/admin/BookingsPanel.tsx`, `leaveGuard.ts` (new) | "Leave without saving?" | 003 |
| `app/admin/BackendPanels.tsx` | correct error texts; Space key | 004, 007 |
| `app/admin/askDialog.tsx` | Esc no longer answers its own question | 009 |
| `app/admin/EnquiriesPanel.tsx` | border | 010 |
| `app/admin/DuplicateDialog.tsx` | wording | 012 |
| `app/error.tsx`, `app/components/ClientReview.tsx` | lint only, looks the same | 014 |

## Server

| File | Change | Bugs |
|---|---|---|
| `booking.service.js`, `booking.repository.js` (`server/src/modules/bookings/`) | the booking is locked while it is checked and saved | 008 |
| `server/src/config/env.js`, `middlewares/rateLimit.js`, `.env.example` | optional `API_LIMIT`, 600 as before | 015 |

No change to the database structure, and no new packages.

## Tests and tools

- `.eslintrc.json` (new): `npm run lint` works.
- `tests/e2e/regression.test.mjs` (new): 8 tests, each fails on the original code.
- `server/tests/validation.test.js`: new test for BAS-QA-008.
- `tests/e2e/run.mjs`: a new database and API for every test file.
- `tests/e2e/bookings.test.mjs`: answers the new question. `phone.test.mjs`: waits for the row to be redrawn.

## What you will notice

- Leaving a filled booking form asks first.
- Deleting a property with bookings ahead says so.
- When the server is busy you see an error with Retry, not the login page.

## Run after the fixes

Type check, lint, build, API tests and all browser test files pass. Figures and limits: `TEST_COVERAGE.md`.

## Risks

- If two people change one booking at the same moment, the second now gets "changed by someone else" and must repeat the change.
- Real mail, WhatsApp, Drive and booking sites were not tested.
- The sample photos are still missing (BAS-QA-016).
