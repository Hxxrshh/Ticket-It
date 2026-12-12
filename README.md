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
- **Authentication & RBAC:** `POST /api/auth/register` (email normalization, `bcryptjs` hashing, forced `customer` role, `409` duplicate conflict) and `POST /api/auth/login` (signed JWT). All `/api/events*` and `/api/bookings*` endpoints require a valid Bearer JWT (`401`); event creation, editing, deletion, and seat additions require `admin` role (`403`).
- **Atomic Concurrency & Zero Overselling (100-User Stress Tested):** Ticket booking executes inside a PostgreSQL transaction (`withTransaction`) using an atomic conditional inventory update (`UPDATE events SET seats_available = seats_available - $1, updated_at = NOW() WHERE id = $2 AND starts_at > $3 AND seats_available >= $1 RETURNING ticket_price`) and falls back to structured conflict diagnostics (`404`/`409`) without ever reading-then-updating unsafely. Explicitly tested with **100 concurrent buyers racing for the final 10 seats** (`10` confirmed `201`, `90` rejected `409 INSUFFICIENT_SEATS`, `seats_available = 0`).
- **Interactive 3-Step Booking & Live Dashboard UI:** Customers step through `1. Select Seats` (interactive visual venue seat map + numeric sync & live total) &rarr; `2. Hold & Review` (live hold countdown timer, pass format selection, atomic lock indicator) &rarr; `3. Instant E-Ticket Pass` (barcode & copyable reference). Includes live KPI/donut infographics, sort & availability toggles, dismissible filter chips, expandable card previews, and a My Bookings digital pass viewer.
- **Idempotent Pre-Start Cancellation:** Only the booking owner can cancel a `confirmed` booking before `startsAt`. Cancellation locks both the booking and event rows (`FOR UPDATE OF b, e`), rejects double-cancellations (`409 ALREADY_CANCELLED`), and restores seats atomically once.
- **Event Catalog Integrity & Automated CI:** Unique `eventCode` enforcement (`409 EVENT_CODE_EXISTS`), SQL `LIKE` wildcard escaping on search filters (`name`, `venue`, `category`, `from`/`to`, `minPrice`/`maxPrice`), bounded pagination, `ON DELETE RESTRICT` preserving booking history (`409 EVENT_HAS_BOOKINGS`), and automated **GitHub Actions CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) running migrations, typecheck, real PostgreSQL 16 integration tests, web component tests, and builds on every push.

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

- **Date:** 2026-12-12
- **Environment:** macOS (arm64), Node.js `v25.8.0`, PostgreSQL `16-alpine`, Google Chrome (Playwright)

| Suite | Command | Result | Coverage Summary |
| --- | --- | --- | --- |
| **Type-Check** | `npm run typecheck` | **Passed (0 errors)** | `apps/api` and `apps/web` TypeScript strict check |
| **Production Build** | `npm run build` | **Passed** | `tsc` API emit + Vite production bundle |
| **Backend Unit & Real-PG Integration** | `npm run test:api` | **14 files, 51 / 51 passed** | Env/migrations/seed, health/CORS/helmet, Auth/JWT/RBAC, Events CRUD/search/wildcard escaping, parallel `add-seats`, atomic 5-on-3 & **100-on-10 concurrent booking stress tests**, owner/pre-start/concurrent cancellation, `FixedClock` service logic |
| **Frontend Component Tests** | `npm run test:web` | **1 file, 7 / 7 passed** | `EventCard` sold-out/started states, word spacing & expandable details, **3-step `BookingModal` wizard & interactive seat map**, `EventsDashboardPage` sort/availability/filter chips, `MyBookingsPage` status tabs & digital pass modal, `AuthPage` form validation |
| **Playwright End-to-End (Tiers 1–4)** | `cd tests/e2e && npx playwright test --reporter=list` | **125 / 125 passed (1.7m)** | Tier 1 (52 happy-path UI/API tests), Tier 2 (55 boundary & adversarial cases), Tier 3 (12 cross-feature combinations), Tier 4 (6 multi-buyer concurrent flash-sale & responsive 390×844 / 1440×900 workloads) |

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
