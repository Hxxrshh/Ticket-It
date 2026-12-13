# Ticket-It — Event Ticket Booking System

A full-stack **Event Ticket Booking System** built with **Test-Driven Development (TDD)**, clean SOLID architecture, transactional PostgreSQL concurrency control, and a bold editorial React + Tailwind CSS single-page application.

---

## Architecture Overview

```text
┌─────────────────────────────────────┐         /api + JWT          ┌─────────────────────────────────────────────────────┐
│        Browser (React SPA)          │ ──────────────────────────► │               RESTful API (Express 5)               │
│  Vite · TypeScript · Tailwind CSS   │                             │                                                     │
│  pages → components → api/client.ts │ ◄────────────────────────── │  routes → Zod validate → controllers → services     │
│  AuthContext · useResource hook     │       JSON + Error Envelope │     → repository ports → pg Pool (PostgreSQL)       │
└─────────────────────────────────────┘                             │  authenticate · authorize('admin') · errorHandler   │
                                                                    └──────────────────────────┬──────────────────────────┘
                                                                                               │
                                                                                               ▼
                                                                    ┌─────────────────────────────────────────────────────┐
                                                                    │              PostgreSQL 16 (Relational)             │
                                                                    │  users · events · bookings (SELECT ... FOR UPDATE)  │
                                                                    └─────────────────────────────────────────────────────┘
```

### Key Engineering & Domain Highlights
- **Public Event Discovery & Dedicated Event Pages:** Logged-out visitors can browse, search, and filter `published` events (`/events` & `/events/:id`) by name, category, venue, location, date, price, and availability without authentication.
- **Interactive SVG Stadium & Theater Seat Maps:** Database-driven SVG stadium map (`StadiumMap`, `StadiumField`, `StadiumSection`, `SeatNode`, zoom/pan, accessibility markers, and 12s live polling) backed by reusable venues, sections, `venue_seats`, `event_seats` price/coordinate snapshots, and `seat_reservations` partial unique index (`WHERE status IN ('held', 'confirmed')`).
- **Authentication, Google Sign-In & RBAC:** `POST /api/auth/register` (email normalization, `bcryptjs` hashing, forced `customer` role, `409` duplicate conflict), `POST /api/auth/login` (signed JWT), and `POST /api/auth/google` (server-side cryptographic ID token verification via `google-auth-library`, verified email enforcement, safe account linking). Booking holds, tickets, notifications, and `/api/admin/*` endpoints enforce JWT & role-based access control (`401`/`403`).
- **Atomic Concurrency & Zero Overselling (100-User Stress Tested):** `POST /api/bookings/holds` locks seats in deterministic order (`SELECT ... FOR UPDATE`), enforces idempotency keys, and expires 5-minute holds using PostgreSQL `NOW()`. Explicitly tested with **100 concurrent buyers racing for the final 10 quantity seats** AND **100 concurrent customers racing for the same assigned seat** (`1` hold created `201`, `99` rejected `409`).
- **Razorpay Checkout & Digital QR/PDF Ticketing:** Server-side order creation, HMAC signature & webhook verification, automatic ticket issuance (`TKT1.` HMAC-signed QR codes), downloadable `pdfkit` PDF tickets (`/api/tickets/:id/pdf`), customer `My Tickets` view, and Admin QR check-in scanner.
- **Transactional Outbox, Notifications & SMTP Email Service:** PostgreSQL-backed outbox (`notifications` + `email_jobs`) guarantees idempotent in-app notifications (`NotificationBell` + `/notifications`), `Nodemailer` HTML/text confirmation, payment-failure, and cancellation emails with exponential-backoff retries, and an Admin `Email Delivery` monitor.
- **Global Footer & Organizer Inquiries:** Persistent footer across all pages with an interactive organizer event-hosting inquiry form (`POST /api/organizer-inquiries`), surfaced directly in the Admin console.

---

## Screenshots

### 1. Editorial Sign In & Registration
![Ticket-It Login Screen](docs/screenshots/01-auth-login.png)

### 2. Interactive Events Dashboard & Live Infographics
![Ticket-It Events Dashboard](docs/screenshots/02-events-dashboard.png)

### 3. Live Ticket Booking Modal
![Ticket-It Booking Modal](docs/screenshots/03-booking-modal.png)

### 4. My Bookings — Perforated Digital Ticket Stubs & Cancellation
![Ticket-It My Bookings](docs/screenshots/04-my-bookings.png)

### 5. Admin Event Studio
![Ticket-It Admin Studio](docs/screenshots/05-admin-studio.png)

### 6. Interactive Stadium Seating Map
![Ticket-It Interactive Stadium Map](docs/screenshots/06-stadium-map.png)

---

## Local Setup & Run Instructions

### Prerequisites
- **Node.js** `>= 20.0.0` (verified on `v25.8.0`) and **npm**
- **PostgreSQL 16+** (local PostgreSQL instance or containerized PostgreSQL listening on `localhost:5432` with `event_booking` and `event_booking_test` databases)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy the example environment files and adjust credentials if needed:
```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
```

Default local API configuration (`apps/api/.env`):
```env
PORT=4000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/event_booking?schema=public
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/event_booking_test?schema=public
JWT_SECRET=change-me-to-a-long-random-secret-in-local-env
JWT_EXPIRES_IN=1d
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=AdminPass123!
```

### 3. Run Database Migrations & Seed Initial Data
```bash
npm run db:migrate
npm run db:seed
```
This creates the `users`, `events`, `bookings`, and `schema_migrations` tables and seeds the initial admin (`admin@example.com` / `AdminPass123!`) plus 4 upcoming sample events.

### 4. Start Backend API & Frontend SPA
In two terminals (or concurrently):
```bash
# Terminal 1 — Express API on http://localhost:4000
npm run dev:api

# Terminal 2 — React SPA on http://localhost:5174 (proxies /api -> :4000)
npm run dev:web
```

Open `http://localhost:5174` in your browser.

---

## Containerized Setup (Docker Compose)

Ticket-It includes production-hardened, non-root multi-stage Docker images and a single-command Docker Compose stack (`postgres` &rarr; `migrate` &rarr; `api` &rarr; `web` Nginx reverse proxy).

```bash
cp .env.docker.example .env.docker
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker --profile seed run --rm seed
```

Open `http://localhost:8080`. PostgreSQL remains private inside the internal Docker network (`postgres_data` persistent volume) with automated scheduled backups (`db-backup` + `scripts/db/backup.sh` / `scripts/db/restore.sh`) and Nginx serves `/api/*` via same-origin reverse proxy. See [`docs/dockerization.md`](docs/dockerization.md) for full architecture, security hardening, backup/restore testing, and troubleshooting details.

---

## Project Structure

```text
.
├── apps/
│   ├── api/                 # Express 5 + TypeScript + pg REST API
│   │   ├── src/             # config, domain, validators, repositories, services, controllers, routes
│   │   └── tests/           # Vitest unit & real-PostgreSQL integration tests
│   └── web/                 # React 19 + Vite + Tailwind CSS v4 SPA
│       └── src/             # api client, AuthContext, hooks, components, pages, Vitest tests
├── docs/
│   ├── api.md               # REST API contract
│   ├── architecture.md      # System design & business invariants
│   ├── testing-and-delivery.md
│   └── screenshots/         # Genuine captured application screenshots
├── prompts/                 # Raw, unedited AI session transcripts (.jsonl)
└── tests/e2e/               # Playwright end-to-end suite (Tiers 1–4)
```

---

## Test Report

All suites were executed after final application edits against real PostgreSQL (`event_booking_test` for backend integration, `event_booking` for live Chromium E2E).

- **Date:** 2026-12-13
- **Environment:** macOS (arm64), Node.js `v25.8.0`, PostgreSQL `16-alpine`, Google Chrome (Playwright)

| Suite | Command | Result | Coverage Summary |
| --- | --- | --- | --- |
| **Type-Check** | `npm run typecheck` | **Passed (0 errors)** | `apps/api` and `apps/web` TypeScript strict check |
| **Production Build** | `npm run build` | **Passed (0 warnings)** | `tsc` API emit + code-split Vite production bundle |
| **Backend Unit & Real-PG Integration** | `npm run test:api` | **22 files, 73 / 73 passed** | Env/migrations/seed, health/CORS/helmet, Auth/JWT/**Google OAuth**/RBAC, Events CRUD/search/wildcard escaping, parallel `add-seats`, atomic 5-on-3 & **100-on-10 concurrent booking stress tests**, Assigned Seating & **Interactive Stadium Geometry**, **Razorpay** payments & **QR/PDF Ticketing**, **Notifications & SMTP Outbox**, organizer inquiries |
| **Frontend Component Tests** | `npm run test:web` | **3 files, 20 / 20 passed** | `EventCard`, 3-step `BookingModal`, `AssignedSeatMap`, **`StadiumMap`**, **`GoogleSignInButton`**, **`NotificationBell` / `NotificationsPage` / `Footer`**, `EventsDashboardPage`, `MyBookingsPage`, `MyTicketsPage`, `AdminPage` |
| **Playwright End-to-End (Full Suite)** | `cd tests/e2e && npx playwright test --reporter=list` | **129 / 129 passed (1.4m)** | Tier 1 (52 happy-path UI/API tests), Tier 2 (55 boundary & adversarial cases), Tier 3 (12 cross-feature combinations), Tier 4 (6 concurrent flash-sale & responsive workloads), Phase 1 Assigned Seating (3 E2E), Interactive Stadium Map (1 E2E) |

---

## My AI Usage

### AI Tools Used
- **Google Antigravity (including Teamwork subagents):** Used across implementation, TDD test authoring, UI design, Playwright E2E debugging, and verification.
- **GitHub Copilot (VS Code):** Used during initial requirements analysis and planning documentation drafting.

### How I Used AI
1. **Architecture & Contract Alignment:** Reviewed the kata specification and defined clean SOLID port interfaces (`IUserRepository`, `IEventRepository`, `IBookingRepository`, `IClock`, `IPasswordHasher`, `ITokenService`), Zod validation schemas, and consistent JSON error envelopes.
2. **Test-Driven Development (Red–Green–Refactor):** Followed strict TDD commits—writing failing unit and real-PostgreSQL integration tests first, implementing minimal passing code, refactoring cleanly, and using feature branches (`test/backend-edge-cases`, `fix/frontend-e2e-polish`, `test/e2e-full-verification`, `docs/readme-screenshots-and-prompts`) with `Co-authored-by:` trailers on AI-assisted commits.
3. **Frontend Design & E2E Hardening:** Generated initial visual UI mockups to align on an editorial poster aesthetic, built the React + Tailwind SPA with live SVG infographics and perforated ticket stubs, and resolved real DOM spacing, accessible label collisions, partial-update overwrite risks, and async route-transition issues surfaced by the 125-test Playwright suite.

### Reflection
AI accelerated boilerplate setup, boundary-case brainstorming (such as concurrent flash-sale oversell tests, SQL wildcard escaping, and `FixedClock` unit tests), and rapid E2E triage. However, running real PostgreSQL tests and real headless Chrome E2E flows remained essential—automated browser verification caught subtle UX defects (such as `AdminPage` partial edits overwriting concurrent seat changes, modal `aria-label` collisions, and >100-item pagination truncation) that static code review alone would miss.

### Raw Session Transcripts
All unedited, unsummarized AI session logs used on this assessment are preserved in the root [`prompts/`](prompts/) directory:
- [`prompts/antigravity-main-session.jsonl`](prompts/antigravity-main-session.jsonl)
- [`prompts/antigravity-teamwork-session.jsonl`](prompts/antigravity-teamwork-session.jsonl)
