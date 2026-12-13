# Ticket-It Testing, Verification & Delivery Evidence

## 1. Test Pyramid & Engineering Strategy

Every feature and bug fix in Ticket-It was built using **Red-Green-Refactor TDD** backed by three automated test tiers running against **real PostgreSQL 16** and **real Chromium browsers**:

1. **Backend Unit Tests (`apps/api/tests/unit/`)** — Environment parsing & empty-string normalization, Zod validators, auth/error/observability middleware, `FixedClock` booking time boundaries, and HTML email escaping.
2. **Backend Integration Tests (`apps/api/tests/integration/`)** — Real Express 5 app + real PostgreSQL 16 (`event_booking_test`) executing all 9 SQL migrations, constraint enforcement (`UNIQUE`, `CHECK`, `ON DELETE RESTRICT`, partial unique reservation index), **100-user concurrent flash-sale stress tests** (both quantity and assigned-seat contention), Google OAuth linking & hijacking prevention, Razorpay signature/webhook verification & expired-hold refund safety, QR/PDF ticketing, transactional outbox retries, and multi-tenant isolation.
3. **Frontend Component Tests (`apps/web/src/test/`)** — Vitest + Testing Library covering `EventCard`, 3-step `BookingModal`, `AssignedSeatMap`, interactive SVG `StadiumMap`, `GoogleSignInButton`, `NotificationBell` / `NotificationsPage` / `Footer`, `EventsDashboardPage`, `MyBookingsPage`, `MyTicketsPage`, and `AdminPage`.
4. **Full End-to-End Browser Suite (`tests/e2e/specs/`)** — 129 real Chromium Playwright tests spanning Tiers 1–4, Phase 1 Assigned Seating, and Interactive Stadium Map (including mobile `390×844` and desktop `1440×900` responsiveness and multi-tab flash-sale contention).

---

## 2. Production Invariants & Verification Coverage Matrix

| Production Risk / Requirement | Architecture Safeguard | Automated Test Evidence |
| --- | --- | --- |
| **Seat Overselling Under Heavy Load** | Deterministic sorted `SELECT ... FOR UPDATE`, atomic conditional updates, partial unique index `WHERE status IN ('held', 'confirmed')` | `bookings.api.test.ts` (100 buyers on 10 seats, 5 on 3), `assigned-seating.api.test.ts` (100 buyers on 1 assigned seat), `tier4-workloads.spec.ts` (`T4-01`) |
| **Price & Currency Tampering** | Server-side calculation from `event_seats.price` / `events.ticket_price`; single-currency enforcement per event | `audit-remediation.api.test.ts`, `bookings.api.test.ts` |
| **Payment Forgery / Replay / Expired Hold Capture** | HMAC-SHA256 client & webhook signature checks (`crypto.timingSafeEqual`), idempotent replay handling, `refund_pending` on expired holds | `audit-remediation.api.test.ts`, `ticketing.api.test.ts` |
| **Google OAuth Account Takeover / Role Escalation** | Server-side `OAuth2Client.verifyIdToken`, `email_verified === true` check, `409 GOOGLE_ACCOUNT_MISMATCH` on conflicting `google_sub`, forced `customer` role | `google-auth.api.test.ts`, `google-auth.test.tsx` |
| **QR Ticket Forgery & Gate Double-Scan** | HMAC-signed `TKT1.<id>.<sig>` tokens validated timing-safely; atomic status transition `issued -> checked_in`; instant cancellation invalidation | `ticketing.api.test.ts`, `MyTicketsPage` / `AdminPage` tests |
| **SMTP Failures Corrupting Confirmed Bookings** | Transactional outbox (`notifications` + `email_jobs`), `SKIP LOCKED` worker, exponential backoff up to `max_retries = 3`, strict `idempotency_key` deduplication | `notifications.api.test.ts`, `email-templates.test.ts` |
| **Broken Object-Level Authorization (BOLA/IDOR)** | Owner checks (`userId === req.user.id`) on holds, bookings, tickets, PDFs, notifications; `authorize('admin')` on admin routes | `auth.api.test.ts`, `edge-cases.api.test.ts`, `notifications.api.test.ts`, `tier1-features.spec.ts`, `tier2-boundaries.spec.ts` |
| **SQL Injection, XSS & Brute Force** | 100% parameterized SQL, escaped `LIKE` wildcards, `escapeHtml` in email templates, `helmet()`, CORS allowlist, credential rate limiting (`429`) | `edge-cases.api.test.ts`, `email-templates.test.ts`, `middleware.test.ts` |

---

## 3. Verified Execution Gates (2026-12-13)

| Gate | Command | Result |
| --- | --- | --- |
| **TypeScript Strict Check** | `npm run typecheck` | **Passed (0 errors across `apps/api` & `apps/web`)** |
| **Production Build** | `npm run build` | **Passed (0 warnings; code-split Vite bundle)** |
| **Dependency Security** | `npm audit` | **0 vulnerabilities across all workspaces** |
| **Backend Unit & PG Integration** | `npm run test:api` | **22 / 22 files, 73 / 73 tests passed** |
| **Frontend Component Tests** | `npm run test:web` | **3 / 3 files, 20 / 20 tests passed** |
| **Playwright Chromium E2E** | `cd tests/e2e && npx playwright test --reporter=list` | **129 / 129 tests passed (1.4m)** |
