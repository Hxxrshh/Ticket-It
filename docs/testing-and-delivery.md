# Ticket-It Testing and Delivery Checklist

## Test Strategy

Follow strict Red-Green-Refactor TDD for backend and frontend changes: write a failing test for a behavior (`test(...)`), implement the minimal code to pass (`feat(...)`), and refactor cleanly while keeping tests green (`refactor(...)`).

### Backend Test Layers (`apps/api`)

1. **Unit tests (`tests/unit/`):** Environment parsing, Zod request validators, Express middleware (`errorHandler`, `validate`, `authenticate`, `authorize`), and domain services (`AuthService`, `EventService`, `BookingService`) using in-memory port fakes.
2. **API & database integration tests (`tests/integration/`):** Real Express + real PostgreSQL 16 (`event_booking_test`) verifying migrations, constraints (`CHECK`, `UNIQUE`, `ON DELETE RESTRICT`), HTTP status codes, JSON contracts, transactional bookings/cancellations, and concurrent booking zero-overselling.

### Minimum Business Cases

- Registration trims/lowercases email, rejects duplicate email (`409`), ignores/rejects client `role`, and never returns `passwordHash`.
- Login rejects invalid credentials with generic `401` and returns a signed JWT for valid credentials.
- All event and booking routes reject unauthenticated requests (`401`); admin routes reject `customer` role (`403`).
- Duplicate `eventCode` is rejected (`409`) on create and update; deleting an event with bookings fails (`409`).
- Booking rejects zero, negative, fractional, malformed, past-event, and over-capacity ticket counts without changing inventory.
- Concurrent bookings cannot sell more seats than available.
- A customer can view only their own bookings (`GET /api/bookings/me`).
- Cancellation rejects non-owners (`403`), missing bookings (`404`), past events (`409`), and repeat cancellations (`409`), restoring seats once on success.
- Search filters and pagination validate boundary ranges (`from > to`, `minPrice > maxPrice`) and return ordered results.

### Frontend Checks (`apps/web`)

- Registration/login validation and error display.
- Event search/filter interaction and empty/loading/error states.
- Booking disabled for sold-out or started events.
- My Bookings displays status and offers Cancel only when eligible.
- Admin controls are role-gated in UI while API enforces authorization.
- Responsive layouts for mobile (`390px`) and desktop (`1440px`).

### End-to-End Checks (`tests/e2e`)

- Opaque-box Playwright suite exercising real browser flows against running API + SPA + PostgreSQL.

## Local Verification Gates

Before committing or shipping, run all verification gates locally:

1. **Database migrations (dev & test):**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
2. **TypeScript type-checking (all workspaces):**
   ```bash
   npm run typecheck
   ```
3. **Backend unit & real-PostgreSQL integration tests:**
   ```bash
   npm run test:unit --workspace=apps/api
   npm run test:integration --workspace=apps/api
   ```
4. **Frontend unit/component tests:**
   ```bash
   npm run test:web
   ```
5. **Production builds (API & Web):**
   ```bash
   npm run build
   ```
6. **End-to-End Playwright verification:**
   ```bash
   npx playwright test --config=tests/e2e/playwright.config.ts
   ```

## Test Report Template

Record actual command outputs after verification (never report planned checks as executed):

```text
Date:
Commit:
Environment:
Commands:
Results:
  Backend Unit:
  Backend Integration:
  Frontend:
  E2E:
  Type-check/Build:
Known failures or exclusions:
```

## Submission Evidence

- Preserve genuine incremental Red-Green-Refactor commits with `Co-authored-by:` trailers.
- Capture genuine desktop & mobile screenshots of the working UI.
- Include actual test report results in `README.md`.
- Store raw, unedited AI conversation exports in `prompts/`.
