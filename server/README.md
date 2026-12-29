# FarmStay Backend (Express + MongoDB)

Central REST API for the FarmStay website (user side) and the admin panel (`/admin`).

- **Stack:** Node.js ≥ 20, Express 4, MongoDB (Atlas) with Mongoose 8, JWT auth, Zod validation.
- **Architecture:** modular MVC. Each feature lives in `src/modules/<feature>`, split into
  **routes → controller → service → repository → model**.
- The existing Next.js frontend works on top of it **without being rebuilt**, through a small compatibility layer (`modules/legacy`).

---

## 1. Folder structure

```
server/
├── .env.example            # every setting, documented. Copy to .env
├── package.json
├── src/
│   ├── server.js           # starts the app: connect DB → listen → graceful shutdown
│   ├── app.js              # builds the Express app: security middleware, routes, error handler
│   ├── config/
│   │   ├── env.js          # loads + validates env vars (refuses to start if something is wrong)
│   │   └── db.js           # MongoDB connection
│   ├── middlewares/
│   │   ├── auth.js         # authenticate (JWT cookie / Bearer), optionalAuth, authorize(...roles)
│   │   ├── validate.js     # Zod validation for body / query / params
│   │   ├── error.js        # 404 + central error handler (clean JSON, no stack traces in prod)
│   │   ├── rateLimit.js    # API, login, register, enquiry limits
│   │   └── upload.js       # multer: image/video only, size limit, random file names
│   ├── utils/              # ApiError, asyncHandler, jwt helpers, response helper, date helpers
│   ├── modules/
│   │   ├── auth/           # register, login, logout, me
│   │   ├── users/          # User model; "my account" APIs; admin user management (block/unblock…)
│   │   ├── properties/     # Property model; public listing; admin CRUD, hide, availability, recovery, order
│   │   ├── settings/       # hero slideshow, "Trusted by" videos, guest reviews, contact form texts
│   │   ├── enquiries/      # website form submissions; admin inbox
│   │   ├── admin/          # /admin router + dashboard summary
│   │   ├── uploads/        # photo/video upload API
│   │   └── legacy/         # /api/content, /api/upload, /api/admin/login (what the current frontend calls)
│   └── scripts/
│       ├── seed.js         # import ../data/content.json into MongoDB + create admin
│       ├── createAdmin.js  # create/reset the admin account from .env
│       └── ensureAdmin.js
└── tests/                  # end-to-end API tests on an in-memory MongoDB (api, transaction, regression)
```

### What each layer does

| Layer | Job | Example |
|---|---|---|
| **routes** | URL + HTTP method → middleware chain | `PATCH /:id/block` → `authenticate, authorize('admin'), validate(...)` |
| **controller** | Read the request, call the service, send the response. No business rules. | `userController.block` |
| **service** | Business rules | "an admin cannot block themselves", "never remove the last admin" |
| **repository** | Database queries only | `userRepository.list({ search, page })` |
| **model** | Mongoose schema + what is safe to send (`toJSON` hides password etc.) | `User`, `Property` |
| **validation** | Zod schemas for input | `registerBody`, `availabilityBody` |

---

## 2. Setup

1. **MongoDB Atlas**: create a free cluster → *Database Access*: add a user → *Network Access*: allow your IP
   → *Connect → Drivers*: copy the connection string.
2. ```bash
   cd server
   npm install
   cp .env.example .env      # already created for you, just fill MONGODB_URI
   ```
   Put the Atlas string in `MONGODB_URI` (add `/farmstay` as the database name before the `?`).
3. Import your current website content and create the admin:
   ```bash
   npm run seed
   ```
4. Start the API:
   ```bash
   npm run dev        # http://localhost:5050, auto-restarts on changes
   ```
   Check http://localhost:5050/health shows `"db":"up"`.
5. **Connect the website**: in the project root `.env.local` add
   ```
   BACKEND_URL=http://localhost:5050
   ```
   and restart the website (`npm run dev` in the project root).
   Every `/api/*` and `/uploads/*` request is now forwarded to this backend. Remove the line to go back to the old JSON-file mode.

Run the tests any time with `npm test` (downloads a temporary MongoDB the first time).

---

## 3. Security

- Passwords hashed with **Argon2id** (19 MB, 2 passes). Older bcrypt hashes keep working and are replaced at the next login. Never returned by the API.
- **JWT** in an **httpOnly, SameSite=Lax** cookie (`Secure` in production). Also accepted as `Authorization: Bearer`.
- Each token carries a `tokenVersion`. Logout, password change, block and role change bump it, so **old tokens stop working at once**.
- Blocked users are rejected on every request, not only at login.
- **RBAC**: `authorize('admin')` on every admin route. Users can't send `role` at sign-up (unknown fields are rejected).
- Admin safety: can't block, delete or demote yourself. The last active admin can't be removed (also not by two admins acting on each other at the same moment). An admin's own password can only be changed with the current password (`PATCH /users/me/password`).
- Same "Wrong email or password" message and timing whether the email exists or not.
- Rate limits: login 5 failed / 15 min per IP, register 10 / hour, enquiries 20 / 15 min, API 600 / 15 min.
  `GET /api/content` is not counted (the website's own server reads it for every page, all from one address).
- **Zod** validates every input. Objects like `{"$gt":""}` are rejected (blocks NoSQL injection). Search text is regex-escaped.
- `helmet` security headers, CORS allow-list, `x-powered-by` off. JSON bodies max 200 kB (5 MB only for the admin panel's full save).
- **Origin check**: a `POST/PUT/PATCH/DELETE` that carries a browser `Origin` header is only accepted when that origin is in `CORS_ORIGINS`
  or is the same host the request came in on (`X-Forwarded-Host` from the website's proxy, else `Host`). Other websites get 403.
  If you put another proxy (nginx…) in front of the website and it does not pass the original `Host` on, add your domain to `CORS_ORIGINS`.
- Links and media URLs (button link, photos, videos, logos) must be a site path (`/…`) or `http(s)://…`. `javascript:`, `data:` etc. are refused.
- Public sign-up can be switched off with `ALLOW_REGISTRATION=false` (**recommended**: the website has no sign-up page; admins can still create users).
- Full-site saves run in a **transaction** (on Atlas) and use a **version check**: a stale tab or a second admin can't silently overwrite newer changes (409 → refresh and save again).
  The version is required, and every content change through `/api/v1` (properties, availability, settings…) bumps it too.
- A full-site save can never destroy live properties: one that is missing from the save is moved to **Recovery**. Only properties already in Recovery are deleted for good.
- **Automatic backups**: the complete content is stored before every full save (newest 20 kept) and can be restored (see *Backups* below).
- Property ids are never reused, even after a permanent delete.
- `npm run seed` refuses to overwrite a database that already has data unless you add `-- --force`.
- Uploads: only JPG/PNG/WebP/GIF/AVIF/MP4/WebM/MOV, size limit, random file names (no path tricks). Empty files and files whose content is not the type they claim are refused.
- Enquiry form has a honeypot field against bots (bots get a normal-looking answer, nothing is stored). The same enquiry sent again within 10 minutes is stored once.
- Secrets only in `.env` (git-ignored). The app refuses to start with a weak `JWT_SECRET`.

---

## 4. API reference

All v1 responses: `{ "success": true, "data": ..., "meta"?: {page, limit, total, pages} }`.
Errors: `{ "success": false, "error": "message", "details"?: [{field, message}] }`.

### Auth: `/api/v1/auth`
| Method | Path | Access | Body |
|---|---|---|---|
| POST | `/register` | public | `{ name, email, password, phone? }`: password ≥ 8 chars with a letter and a number |
| POST | `/login` | public | `{ login, password }`: `login` = email (admins may use username) |
| POST | `/logout` | any | logs out on all devices |
| GET | `/me` | any | current user or `null` |

### My account: `/api/v1/users` (logged in)
`GET /me` · `PATCH /me { name?, phone? }` · `PATCH /me/password { currentPassword, newPassword }`

### Website (public)
| Method | Path | |
|---|---|---|
| GET | `/api/v1/properties` | visible properties in display order |
| GET | `/api/v1/properties/:id` | one visible property |
| GET | `/api/v1/settings` | hero, trustedBy, reviews, contact |
| POST | `/api/v1/enquiries` | `{ name, phone?/email?, propertyId?, propertyTitle?, checkIn?, checkOut?, guests?, message?, source }` |

### Admin (`role: admin`): `/api/v1/admin`
| Method | Path | |
|---|---|---|
| GET | `/dashboard` | counts: users, properties, occupancy next 30 days, enquiries |
| GET | `/users?search=&role=&status=&page=&limit=&sort=` | list users |
| GET / PATCH / DELETE | `/users/:id` | view / update `{ name?, phone?, role? }` / delete |
| PATCH | `/users/:id/block` `{ reason? }` · `/users/:id/unblock` | block / unblock |
| GET | `/properties?include=trash` | all properties (+ Recovery) |
| POST | `/properties` | create |
| PATCH | `/properties/:id` | update any fields |
| PATCH | `/properties/:id/hide` · `/unhide` | hide from / show on website |
| PATCH | `/properties/:id/availability` `{ block: [dates], unblock: [dates] }` | dates `YYYY-MM-DD` |
| PUT | `/properties/order` `{ ids: [...] }` | reorder (must list every property) |
| DELETE | `/properties/:id` | move to Recovery |
| POST | `/properties/:id/restore` | restore from Recovery |
| DELETE | `/properties/:id/permanent` | delete forever (only from Recovery) |
| GET / PUT / DELETE | `/property-drafts` · `/property-drafts/:id` `{ rev, data, force? }` | Draft Properties: saved while the admin fills in “Add New Property”. `rev` = the version it was typed on (0 = first save); 409 when somebody saved a newer one |
| POST | `/property-drafts/id` | → `{ id }`: reserves the id of a new property |
| PATCH | `/settings` (at `/api/v1/settings`) | `{ hero?, trustedBy?, reviews?, contact?, stayTypes? }`. Partial: only the fields you send change (a sent list replaces the list) |
| GET | `/backups` | automatic backups, newest first: `[{ id, createdAt, version, properties, trash }]` (counts only, no content) |
| POST | `/backups/:id/restore` | put the site back to that backup → `{ version }`. The current state is backed up first, so a restore can be undone |
| GET | `/enquiries?status=&search=&page=` | inbox |
| PATCH / DELETE | `/enquiries/:id` `{ status?, adminNote? }` | update / delete |
| POST | `/uploads` (multipart `files`) | → `{ urls: [...], files: [...] }`; with S3 a photo that is already there is not stored again (`files[i].duplicate`; with `files[i].alike` it only looks the same: send it again with the field `anyway=1` to store it) |

### Compatibility endpoints (used by the current frontend)
| Method | Path | Used by |
|---|---|---|
| GET | `/api/content` | website + admin (visitors never get hidden/deleted properties). Admins also get `nextPropertyId`: the id a new property must use |
| PUT | `/api/content` | admin "Save changes" (admin only). `version` (from the last GET / save) is required. `contact` / `stayTypes` are left untouched when not sent |
| POST | `/api/upload` | admin photo/video upload |
| GET | `/api/media?property=<id>` | admin: every photo/video in S3 (“Choose from S3”), also those put there by hand |
| POST | `/api/media/use` | admin: `{ property, bucket, key }` → `{ url }`, the photo is now this property's |
| GET / POST / DELETE | `/api/admin/login` | admin login screen (`{ username, password }`) |

---

## 5. How the panels use it

**Admin panel (`/admin`)**: no rewrite needed:
- Login, Save, Upload, Hide, Delete/Recovery, Availability keep using the compatibility endpoints, now stored in MongoDB.
- New tabs **Overview**, **Enquiries**, **Users** call `/api/v1/admin/*` directly.

**User side (website)**:
- Pages read `/api/content` as before (now from MongoDB).
- The property, contact and event forms still email you through web3forms **and** save a copy via `POST /api/v1/enquiries` (`lib/saveEnquiry.ts`).
- User accounts: the APIs are ready (`/api/v1/auth/*`, `/api/v1/users/me`). There are no login/register screens on the website yet. Example for a future page:
  ```ts
  await fetch('/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }) })            // sets the login cookie
  const me = await fetch('/api/v1/auth/me').then(r => r.json())  // { data: user | null }
  ```

---

## 6. Going live (checklist)

- `NODE_ENV=production`, new long `JWT_SECRET`, strong `ADMIN_PASSWORD` → `npm run create-admin`.
- `CORS_ORIGINS` = your real domain. Set `BACKEND_URL` on the website host.
- `ALLOW_REGISTRATION=false` (no sign-up page on the website).
- `HOST=127.0.0.1` when the API runs on the same machine as the website, so only the website can reach it.
- Atlas: restrict Network Access to your server's IP.
- `TRUST_PROXY`: number of proxies in front of the API. Default `1` (= the Next.js website forwards to it). Keep it at `1`.
  **Important:** rate limits (login, enquiries, sign-up) are counted per visitor IP, taken from the `X-Forwarded-For` header.
  Next.js passes a header sent by the visitor through unchanged, so the website must sit behind a reverse proxy / hosting platform
  that sets the real address itself (nginx: `proxy_set_header X-Forwarded-For $remote_addr;` — Cloudflare, Render, Railway, Vercel etc. do this for you).
  Running `next start` directly on the open internet lets a visitor fake that header and dodge the per-IP limits.
  As a second line of defence that does not depend on IPs, an account's login is paused for 15 minutes after 10 wrong passwords
  in a row. Browsers that have logged in to that account before (a 90-day "known device" cookie) are not paused, so nobody can lock
  you out by guessing; another admin can also lift the pause at once with "Reset password" in Admin team.
  If you add another proxy in front of the website (nginx, Cloudflare…), set `2`, so rate limits see the real visitor IP.
  Don't expose port 5050 to the internet directly. Let visitors reach it only through the website.
- Run the API with a process manager (pm2 / systemd / Render / Railway) behind HTTPS.
- Uploaded files are stored on disk (`UPLOAD_DIR`). On hosts with temporary disks, move them to S3 / Cloudinary.

## 7. More than one copy (scaling)

Nothing is needed for one copy: leave `REDIS_URL` empty and `RUN_WORKER=true`. For several copies:

1. **Redis**: set `REDIS_URL` on every copy. Public answers (`/api/content`, `/api/v1/properties`, `/api/v1/settings`) are kept for 60 seconds and dropped at once after every change; request limits are counted together. When Redis is down the API answers from the database and counts in memory. Nothing personal is ever stored there. `GET /health` shows `redis: up / down`.
2. **Photos**: use S3 (or one `UPLOAD_DIR` shared by all copies). Otherwise a photo exists only on the machine it was uploaded to.
3. **Same secrets**: `JWT_SECRET` and `ID_ENCRYPTION_KEY` must be the same everywhere. Logins are signed cookies checked against the database, so any copy can answer any request.
4. **Background work** (emails, Google Drive, WhatsApp alert, clean-up) waits in the table `jobs` and is done by exactly one copy. It runs inside the API; to keep it apart, set `RUN_WORKER=false` on the API copies and run one `npm run worker`.
5. **Load balancer**: `../deploy/nginx.conf` (Brotli, Gzip, several copies) and `../deploy/ecosystem.config.cjs` (pm2). With the extra local proxy on port 5000 set `TRUST_PROXY=1` as long as it does not add its own `X-Forwarded-For` (the example does not).
6. **Database connections**: every copy opens up to 10. PostgreSQL allows 100 by default.

Tests: `npm test`; with a real Redis also `TEST_REDIS_URL=redis://localhost:6379 npm test` (only its own keys are touched).

## 8. Channel Manager (booking sites)

Plan, limits and sources: `docs/channel-manager.md`. Code: `src/modules/channels`. Admin → Channel Manager. Nothing is connected until the owner enters real access data.

| Way | Sites | Speed | Needs |
|---|---|---|---|
| Channex (channel manager) | MakeMyTrip/Goibibo, Booking.com, Agoda, Airbnb | seconds, both directions | paid Channex account, sites connected there, API key |
| MyTravaly API | MyTravaly | out: seconds, sold nights noticed every 15 minutes | channel manager ID, key, API address, access token per hotel |
| Calendar link (iCal) | MakeMyTrip, Airbnb, Booking.com, Agoda (some accounts) | we read every 5 minutes; the sites read ours every few hours | public `https://` address (`SITE_URL`) |

- **One truth**: free rooms are always worked out from `bookings` + `platform_bookings` + dates blocked by hand. A cancellation can never open a night another booking takes.
- **Out**: a booking and its `sync_logs` rows are saved in one transaction; the background job `channel-push` sends only the changed nights, one job per connected property. Failed: 5 more tries, then every 15 minutes; the owner gets one WhatsApp message (`WHATSAPP_*`).
- **In**: `channel-pull` (webhook + every 5 minutes) and `channel-ical`. A message is confirmed to Channex only after it is stored; the same message twice changes nothing.
- **Keys** are encrypted with `ID_ENCRYPTION_KEY`. If that key changes, connect the accounts again.
- Called from outside through the website: `GET /api/v1/channels/ical/<secret>.ics` (dates only) and `POST /api/v1/channels/channex/webhook` (secret header).
- The jobs run in the API or in `worker.js`: one of them must always be running.
