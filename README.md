# Ticket-It — Production-Grade Assigned-Seat Event Ticketing Platform

A full-stack, assigned-seat **Event Ticket Booking System** engineered with **Test-Driven Development (TDD)**, clean SOLID boundaries, transactional PostgreSQL 16 concurrency control, interactive SVG stadium seat maps, Razorpay checkout, HMAC-signed QR/PDF digital ticketing, Google OAuth 2.0, and a durable SMTP notification outbox.

---

## Architecture Overview

```text
┌─────────────────────────────────────┐         /api + JWT          ┌─────────────────────────────────────────────────────┐
│        Browser (React 19 SPA)       │ ──────────────────────────► │               RESTful API (Express 5)               │
│  Vite · TypeScript · Tailwind v4    │                             │                                                     │
│  • Public Event Discovery           │ ◄────────────────────────── │  routes → Zod validate() → controllers → services   │
│  • Interactive SVG Stadium Map      │       JSON + Error Envelope │    → repository ports → pg Pool (PostgreSQL 16)     │
│  • Razorpay + QR/PDF My Tickets     │                             │  Google OAuth · Razorpay · QR/PDF · Outbox Worker   │
│  • Notification Bell · Admin Studio │                             │  helmet · CORS · Rate Limit · /metrics · /readyz    │
└─────────────────────────────────────┘                             └──────────────────────────┬──────────────────────────┘
                                                                                               │
                                                                                               ▼
                                                                    ┌─────────────────────────────────────────────────────┐
                                                                    │              PostgreSQL 16 (9 Migrations)           │
                                                                    │  Row Locks (FOR UPDATE) · Partial Unique Indexes    │
                                                                    │  Transactional Outbox (SKIP LOCKED) · DB NOW()      │
                                                                    └─────────────────────────────────────────────────────┘
```

---

## Key Capabilities & Production-Readiness Matrix

Every core feature is wired end-to-end across React, Express, and PostgreSQL with explicit automated verification — zero mocked business workflows or UI dead ends:

| Area | Implemented Capability | Production Safeguard |
| --- | --- | --- |
| **Authentication & OAuth** | Email/password (`POST /api/auth/register`, `POST /api/auth/login`) + **Google Identity Services** (`POST /api/auth/google`, `GET /api/auth/config`). | `bcryptjs` hashing, constant-time dummy compare for unknown accounts, server-side `OAuth2Client.verifyIdToken` (`email_verified === true`), cross-account `google_sub` hijack protection (`409`), per-IP credential rate limiting (`429`). |
| **Public Event Discovery** | Unauthenticated catalog browsing (`GET /api/events`), server-side multi-filter search (`GET /api/events/search`), and dedicated event detail pages (`/events/:id`). | Chronological ordering, `starts_at >= NOW()` upcoming filter parity (`includePast=true` opt-in), escaped `LIKE` wildcards, bounded pagination, and deliberate artwork fallbacks. |
| **Interactive Stadium & Venue Maps** | Modular SVG `StadiumMap` (`StadiumField`, `StadiumSection`, `SeatNode`, zoom/pan, accessible markers, tooltips, 12s live polling) + `AssignedSeatMap`. | Driven strictly by PostgreSQL geometry (`layout_config`, `geometry_config`, `event_seats` price/coordinate snapshots); never trusts client-side availability or prices. |
| **Zero-Oversell Seat Holds** | `POST /api/bookings/holds` (5-min server-timed holds) & `DELETE /api/bookings/:id/hold`, plus legacy GA atomic bookings (`POST /api/events/:id/book`). | Sorted-UUID `SELECT ... FOR UPDATE` locks prevent deadlocks; partial unique index `WHERE status IN ('held', 'confirmed')` makes double-booking physically impossible; tested with **100 concurrent buyers**. |
| **Razorpay Payment Lifecycle** | `POST /api/payments/orders`, `/verify`, `/fail`, `/webhook` supporting Razorpay Checkout + retries inside active holds. | External API calls execute strictly outside DB transactions; timing-safe HMAC verification for checkout + `rawBody` webhooks; late payments after hold expiry mark `refund_pending` (`409 HOLD_EXPIRED`). |
| **Digital QR & PDF Passes** | Automatic ticket issuance on verified payment, `My Tickets` (`/my-tickets`), downloadable PDF passes (`/api/tickets/:id/pdf`), and Admin QR gate scanner (`/api/admin/tickets/scan`). | `TKT1.<id>.<hmac>` QR tokens verified via `crypto.timingSafeEqual`; PDF downloads enforce owner/admin JWT checks (`401`/`403`); gate scan prevents double entry (`409 ALREADY_CHECKED_IN`) and honours cancellations. |
| **Notifications & Email Outbox** | In-app `NotificationBell` + `/notifications` centre; `Nodemailer` HTML/text confirmation, ticket, failure, and cancellation emails with PDF attachments. | PostgreSQL transactional outbox (`notifications` + `email_jobs`) deduplicated by `idempotency_key`; `SKIP LOCKED` worker with exponential backoff retries; SMTP failure never rolls back a confirmed booking. |
| **Admin Studio & Organizer Desk** | Event CRUD & lifecycle, reusable Venues/Sections/Bulk Seat Generator & Pricing, Seat Allocation, QR Check-In, Email Outbox monitor + Retry, and Organizer Hosting Inquiries from the global footer (`POST /api/organizer-inquiries`). | Strict `authorize('admin')` RBAC, `ON DELETE RESTRICT` blocking deletion of events with bookings (`409`), single-currency enforcement, zero secret exposure. |
| **Operations & Observability** | `/healthz`, `/readyz` (`SELECT 1`), Prometheus `/metrics`, structured JSON request logs (`X-Request-Id`), Docker Compose stack + Nginx proxy + backup/restore scripts + `render.yaml` / `vercel.json`. | Non-root multi-stage Alpine images, `dumb-init`, read-only container filesystems, strict `cap_drop: [ALL]`, automated `pg_dump` backups, zero `npm audit` vulnerabilities. |

---

## Booking, Hold, Payment & Ticketing Lifecycle

```text
  Select Seats ──► POST /api/bookings/holds (5m PostgreSQL NOW() lock)
                         │
            ┌────────────┼────────────┐
            ▼                         ▼
    Hold Expires (>5m)        Razorpay Checkout
   (409 if paid late ->      (Order + Signature /
     refund_pending)           Signed Webhook)
                                      │
                         ┌────────────┴────────────┐
                         ▼                         ▼
                  Payment Failed             Verified Payment
           (Retry allowed inside TTL;     (Single DB Transaction:
            PAYMENT_FAILED outbox)         Confirm Booking + Seats,
                                           Issue TKT1. QR Tickets,
                                           Enqueue Notification &
                                           SMTP Email w/ PDF Pass)
```

---

## Deep Documentation

- [Architecture, Database Schema & Invariants](docs/architecture.md) — Layered SOLID design, migrations `001`–`009`, concurrency locking proofs, outbox reliability, and OWASP security controls.
- [REST API Contract](docs/api.md) — Complete endpoint specs, auth/RBAC policies, error envelopes, and status codes.
- [Testing, Verification & Zero-Gap Matrix](docs/testing-and-delivery.md) — Full test pyramid and invariant coverage proof.
- [Containerization & Backup Operations](docs/dockerization.md) — Production Dockerfiles, Nginx reverse proxy, and PostgreSQL backup/restore runbook.

---

## Screenshots

### 1. Editorial Sign In, Registration & Google SSO
![Ticket-It Login Screen](docs/screenshots/01-auth-login.png)

### 2. Interactive Events Dashboard & Live Infographics
![Ticket-It Events Dashboard](docs/screenshots/02-events-dashboard.png)

### 3. Live Ticket Booking Modal
![Ticket-It Booking Modal](docs/screenshots/03-booking-modal.png)

### 4. My Bookings — Perforated Digital Ticket Stubs & Cancellation
![Ticket-It My Bookings](docs/screenshots/04-my-bookings.png)

### 5. Admin Event & Venue Studio
![Ticket-It Admin Studio](docs/screenshots/05-admin-studio.png)

### 6. Interactive Stadium Seating Map & Multi-Stand Selection
![Ticket-It Interactive Stadium Map](docs/screenshots/06-stadium-map.png)

### 7. Assigned-Seat 5-Minute Server Hold & Checkout Flow
![Ticket-It Active Seat Hold and Checkout](docs/screenshots/07-booking-hold-checkout.png)

### 8. My Tickets — HMAC-Signed QR Passes & PDF Downloads
![Ticket-It My Tickets QR Passes](docs/screenshots/08-my-tickets-qr.png)

### 9. In-App Notification Centre & Global Organizer Inquiry Footer
![Ticket-It Notifications and Organizer Footer](docs/screenshots/09-notifications-and-footer.png)

### 10. Admin Email Delivery Outbox & Organizer Event Inquiries
![Ticket-It Admin Email Delivery and Organizer Inquiries](docs/screenshots/10-admin-email-and-inquiries.png)

---

## Setup & Deployment

### Local Development
- **Prerequisites:** Node.js `>= 20.0.0`, PostgreSQL 16 (`event_booking` and `event_booking_test` databases).
- Install dependencies & configure environment:
  ```bash
  npm install
  cp .env.example .env
  cp apps/api/.env.example apps/api/.env
  ```
- Run all 9 PostgreSQL migrations, seed admin (`admin@example.com` / `AdminPass123!`) + sample events (including `TKT-SPORT-404` stadium layout), and start API + SPA:
  ```bash
  npm run db:migrate
  npm run db:seed
  npm run dev:api   # http://localhost:4000
  npm run dev:web   # http://localhost:5174 (proxies /api -> :4000)
  ```
- Optional integrations in `apps/api/.env`: `GOOGLE_CLIENT_ID`, `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`, and `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM_ADDRESS`.

### Containerized Production Stack (Docker Compose)
```bash
cp .env.docker.example .env.docker
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker --profile seed run --rm seed
```
Open `http://localhost:8080`. See [`docs/dockerization.md`](docs/dockerization.md) for backup/restore verification (`scripts/db/backup.sh` & `scripts/db/restore.sh`).

### Cloud & GitHub Pages Deployment
- **Full-Stack Blueprint (Recommended):** [`render.yaml`](render.yaml) provisions Managed PostgreSQL 16 + Express 5 API (auto-running migrations & idempotent seeding on boot) + Static React SPA in one click.
- **GitHub Pages (Frontend) + External API:** GitHub Pages hosts static assets only (cannot run Express or PostgreSQL), so [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) deploys `apps/web` to `https://<user>.github.io/Ticket-It/` cleanly when you enable **Settings → Pages → GitHub Actions** and set Repository Variables `ENABLE_GITHUB_PAGES=true` and `VITE_API_URL=https://<your-api-host>/api` (with CORS allowing your `github.io` origin).
- **Vercel Frontend:** [`apps/web/vercel.json`](apps/web/vercel.json) provides SPA rewrite support if deploying `apps/web` to Vercel.

---

## Project Structure

```text
.
├── apps/
│   ├── api/                 # Express 5 + TypeScript + PostgreSQL 16 REST API & Outbox Worker
│   │   ├── src/             # config, db/migrations (001–009), domain, validators, repositories, services, controllers, routes, telemetry
│   │   └── tests/           # Vitest unit & real-PostgreSQL integration suites (22 files, 73 tests)
│   └── web/                 # React 19 + TypeScript + Vite 6 + Tailwind CSS v4 SPA
│       └── src/             # api client, AuthContext, GoogleSignInButton, stadium/, NotificationBell, Footer, pages, Vitest tests
├── docs/                    # Architecture, REST API contract, testing matrix, Docker runbook, screenshots
├── prompts/                 # Raw, unedited AI session transcripts (.jsonl)
├── scripts/db/              # Automated PostgreSQL backup & restore scripts
├── tests/e2e/               # Playwright Chromium end-to-end suite (129 tests)
├── docker-compose.yml       # Hardened multi-container stack (postgres, migrate, api, web, db-backup)
└── render.yaml              # Cloud Blueprint deployment manifest
```

---

## Verified Test Report

All suites were executed against **real PostgreSQL 16** (`event_booking_test` / `event_booking`) and **real Chromium**.

- **Date:** 2026-12-13
- **Environment:** macOS (arm64), Node.js `v25.8.0`, PostgreSQL `16-alpine`, Google Chrome (Playwright)

| Suite | Command | Result | Coverage Summary |
| --- | --- | --- | --- |
| **Type-Check** | `npm run typecheck` | **Passed (0 errors)** | `apps/api` and `apps/web` TypeScript strict check |
| **Production Build** | `npm run build` | **Passed (0 warnings)** | `tsc` API emit + code-split Vite production bundle |
| **Dependency Security** | `npm audit` | **0 vulnerabilities** | Full workspace audit including `google-auth-library`, `zod`, `vitest` |
| **Backend Unit & Real-PG Integration** | `npm run test:api` | **22 files, 73 / 73 passed** | Env/migrations/seed, health/metrics, Auth/JWT/**Google OAuth**/RBAC, Events CRUD/search, parallel `add-seats`, atomic 5-on-3 & **100-on-10 concurrency tests**, Assigned Seating & **Interactive Stadium Geometry**, **Razorpay** payments & **QR/PDF Ticketing**, **Notifications & SMTP Outbox**, organizer inquiries |
| **Frontend Component Tests** | `npm run test:web` | **3 files, 20 / 20 passed** | `EventCard`, 3-step `BookingModal`, `AssignedSeatMap`, **`StadiumMap`**, **`GoogleSignInButton`**, **`NotificationBell` / `NotificationsPage` / `Footer`**, `EventsDashboardPage`, `MyBookingsPage`, `MyTicketsPage`, `AdminPage` |
| **Playwright End-to-End (Full Suite)** | `cd tests/e2e && npx playwright test --reporter=list` | **129 / 129 passed (1.4m)** | Tier 1 (52 happy-path UI/API tests), Tier 2 (55 boundary & adversarial cases), Tier 3 (12 cross-feature combinations), Tier 4 (6 concurrent flash-sale & responsive workloads), Phase 1 Assigned Seating (3 E2E), Interactive Stadium Map (1 E2E) |

---

## My AI Usage

### AI Tools Used
- **Google Antigravity (including Teamwork subagents):** Used across architecture alignment, TDD test authoring, backend/frontend implementation, UI design, Playwright E2E debugging, and verification.
- **GitHub Copilot (VS Code):** Used during initial requirements analysis and planning documentation drafting.

### How I Used AI
1. **Architecture & Contract Alignment:** Defined clean SOLID port interfaces (`IUserRepository`, `IEventRepository`, `IBookingRepository`, `IVenueRepository`, `IGoogleTokenVerifier`, `IPaymentGateway`, `IEmailService`, `IClock`), Zod validation schemas, and consistent JSON error envelopes.
2. **Test-Driven Development (Red–Green–Refactor):** Implemented features across isolated feature branches (`test/backend-edge-cases`, `fix/frontend-e2e-polish`, `feature/assigned-seating-phase-1`, `feature/razorpay-and-ticketing`, `feature/interactive-stadium-map`, `feature/booking-notifications-email`, etc.) with `Co-authored-by:` commit trailers, validating every change against real PostgreSQL transactions and concurrent contention suites.
3. **Full-Stack Product Hardening & E2E Triage:** Built the SVG stadium layout, notification outbox worker, Google OAuth verification, and global organizer-inquiry footer, then resolved subtle edge cases caught by Playwright (such as footer route matches affecting login assertions, `/api/auth/config` rate-limit budget isolation, partial-update overwrite risks, and modal accessibility labels).

### Reflection
AI accelerated boilerplate, edge-case test generation, and UI iteration dramatically. Executing real PostgreSQL concurrency tests and real browser Playwright flows caught subtle integration issues that static review alone would miss — proving that AI-assisted velocity works best when paired with strict automated verification gates.

### Raw Session Transcripts
Unedited session logs captured during initial kata construction are preserved in [`prompts/`](prompts/):
- [`prompts/antigravity-main-session.jsonl`](prompts/antigravity-main-session.jsonl)
- [`prompts/antigravity-teamwork-session.jsonl`](prompts/antigravity-teamwork-session.jsonl)
