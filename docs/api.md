# Ticket-It REST API Contract

All JSON payloads use `camelCase` field names and are served under `/api` (plus top-level `/healthz`, `/readyz`, and `/metrics` probes) on port `4000` by default.

## Error Envelope

Every error response uses a consistent JSON structure without leaking internal stack traces or SQL details:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error description"
  }
}
```

## Health, Readiness & Observability

- `GET /healthz` — Returns `200 OK` `{ "status": "ok" }` when the API process is alive.
- `GET /readyz` — Runs `SELECT 1` against PostgreSQL; returns `200 OK` `{ "status": "ready", "database": "up" }` or `503 SERVICE_UNAVAILABLE`.
- `GET /metrics` — Exposes Prometheus (`text/plain; version=0.0.4`) HTTP counters, booking/cancellation outcome counters, `pg.Pool` connection gauges, and process uptime.

---

## Authentication

Note: Credential-issuing endpoints (`POST /register`, `POST /login`, `POST /google`) are protected by the per-IP rate limiter (`429 RATE_LIMIT_EXCEEDED`). `GET /config` is exempt so SPA login screens do not consume brute-force budget.

### `GET /api/auth/config`

Public configuration endpoint allowing the frontend to detect whether Google Sign-In is enabled without rebuilding static assets:

```json
{
  "googleEnabled": true,
  "googleClientId": "your-client-id.apps.googleusercontent.com"
}
```

### `POST /api/auth/register`

Create a customer account. Email is trimmed and lowercased; client-supplied roles are ignored (`role` is forced to `"customer"`).

- Request: `{ "email": "customer@example.com", "password": "strong-password-123", "name": "Alex Rivera" }`
- Response (`201 Created`): `{ "user": { "id", "email", "name", "role": "customer", "createdAt" } }`
- Errors: `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`.

### `POST /api/auth/login`

Verify email/password credentials via `bcryptjs` (always performing constant-time dummy verification for unknown or Google-only users) and return `{ "token", "user" }`.

- Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`.

### `POST /api/auth/google`

Verify a Google Identity Services ID token server-side via `google-auth-library` (`aud`, `iss`, `exp`, cryptographic signature, and `email_verified === true`), creating a `customer` account or safely linking an existing email account (`auth_provider = 'hybrid'`), and returning a signed Ticket-It JWT + `SafeUser`.

- Request: `{ "idToken": "<google-gis-credential>" }`
- Response (`200 OK`): `{ "token": "<jwt-access-token>", "user": { ... } }`
- Errors: `503 GOOGLE_AUTH_NOT_CONFIGURED` (if `GOOGLE_CLIENT_ID` is unset), `401 INVALID_GOOGLE_TOKEN`, `401 GOOGLE_EMAIL_UNVERIFIED`, `409 GOOGLE_ACCOUNT_MISMATCH`.

Protected requests send `Authorization: Bearer <access-token>`.

---

## Events & Real-Time Seat Maps

- `GET /api/events` (Public) — Lists upcoming `published` events ordered by `startsAt ASC` with bounded pagination (`page`, `pageSize`, `sort`, optional `includeAll=true` for authenticated admins).
- `GET /api/events/search` (Public) — Server-side filtered discovery supporting `name`, `venue`, `location`, `category`, `from`, `to`, `minPrice`, `maxPrice`, `onlyAvailable`, `sort` (`soonest | price_asc | price_desc | seats_desc`), `includePast` (`false` by default), and pagination. Escapes SQL `LIKE` wildcards (`%`, `_`).
- `GET /api/events/:id` (Public) — Returns full event metadata, `venueDetails` (including `venueType` & `layoutConfig` geometry), `sections` (including `standName`, `tier`, `category`, `colorHex`, `geometryConfig`, price & availability counts), `totalAssignedSeats`, `availableAssignedSeats`, and `startingPrice`.
- `GET /api/events/:id/seats` (Public) — Returns live PostgreSQL-backed seat inventory (`{ eventId, seats }`) after automatically expiring overdue `held` rows, including coordinates, accessibility marker, price, currency, and availability (`available | held | sold`).
- `POST /api/events` (`admin`) — Create event (`201`, rejects duplicate `eventCode` with `409 EVENT_CODE_EXISTS`).
- `PUT /api/events/:id` (`admin`) — Partial update (`409` on duplicate code or incompatible `seatsAvailable` on assigned-seat events).
- `DELETE /api/events/:id` (`admin`) — Delete unbooked event (`409 EVENT_HAS_BOOKINGS` if referenced by confirmed or cancelled bookings).
- `POST /api/events/:id/add-seats` (`admin`) — Atomically increment capacity on general-admission events (`409` if event uses assigned seating).

---

## Bookings & Assigned-Seat Holds

- `POST /api/bookings/holds` (Authenticated customer) — Atomically creates a 5-minute temporary hold (`status: "pending_payment"`) using sorted-ID `SELECT ... FOR UPDATE`, database `NOW()` expiry, server-computed totals, single-currency validation, and `idempotencyKey` deduplication. Returns `201 Created` (`409 SEAT_UNAVAILABLE` on conflict).
- `DELETE /api/bookings/:id/hold` (Authenticated owner) — Releases an active `pending_payment` hold, freeing `seat_reservations`.
- `POST /api/events/:id/book` (Authenticated) — Legacy quantity-based booking for explicit general-admission events (`UPDATE events SET seats_available = seats_available - $1 WHERE ... AND seats_available >= $1`). Rejected with `409` on assigned-seat events.
- `GET /api/bookings/me` (Authenticated) — Paginated (`?page&pageSize&status`) customer booking history returning assigned seats, pricing snapshots, hold expiry timestamp, and historical GA bookings.
- `GET /api/bookings/:id` (Owner / Admin) — Single booking details with seats and event snapshot (`403` for non-owners).
- `POST /api/bookings/:id/cancel` (Owner) — Idempotent pre-start cancellation (`409 EVENT_ALREADY_STARTED`, `409 ALREADY_CANCELLED`, `403 BOOKING_FORBIDDEN`). Releases seat reservations or restores GA inventory once and emits `BOOKING_CANCELLED` notification + email job.

---

## Payments (Razorpay Sandbox & Webhooks)

- `POST /api/payments/orders` (Owner) — Creates a server-side Razorpay order for an unexpired `pending_payment` hold outside DB transactions (`503 PAYMENT_PROVIDER_NOT_CONFIGURED` if credentials are unset). Supports retry idempotency keys.
- `POST /api/payments/verify` (Owner) — Verifies Razorpay HMAC-SHA256 signature (`orderId|paymentId`), confirms booking & seat reservations atomically, issues QR/PDF tickets, and records `BOOKING_CONFIRMED` notification + email job (`409 HOLD_EXPIRED` + `refund_pending` if hold expired).
- `POST /api/payments/fail` (Owner) — Records checkout failure while keeping an unexpired hold open for retry, and emits `PAYMENT_FAILED` notification + email job.
- `POST /api/payments/webhook` (Public signed webhook) — Verifies `x-razorpay-signature` against raw JSON body and processes `payment.captured`, `order.paid`, and `payment.failed` idempotently.

---

## Tickets, QR Verification & PDF Passes

- `GET /api/tickets/me` (Authenticated) — Customer's issued tickets with signed `TKT1.` QR tokens and PNG data URLs.
- `GET /api/tickets/:id` (Owner / Admin) — Single ticket + QR data URL (`403` for non-owners).
- `GET /api/tickets/:id/pdf` (Owner / Admin) — Streams dynamically generated `application/pdf` pass (`pdfkit`) with embedded QR matrix (`401`/`403` strictly enforced).
- `POST /api/admin/tickets/scan` (`admin`) — Timing-safe HMAC verification of `qrToken` or `ticketCode` + atomic check-in (`409 ALREADY_CHECKED_IN`, `409 TICKET_CANCELLED`, `400 INVALID_QR_TOKEN`).
- `GET /api/admin/events/:id/check-ins` (`admin`) — Real-time gate check-in totals and recent scans.

---

## Notifications & Organizer Hosting Inquiries

- `GET /api/notifications` (Authenticated) — Paginated notifications (`?unreadOnly=true&page=1&pageSize=20`) + `unreadCount`, strictly filtered by `user_id`.
- `GET /api/notifications/unread-count` (Authenticated) — Lightweight unread count for Navbar polling.
- `PATCH /api/notifications/:id/read` (Owner) — Marks single notification read (`404` if missing or owned by another user).
- `PATCH /api/notifications/read-all` (Authenticated) — Marks all user notifications read.
- `DELETE /api/notifications/:id` (Owner) — Deletes a notification owned by the caller.
- `POST /api/organizer-inquiries` (Public) — Validates and stores event-hosting inquiries from the global footer (`201 Created`).

---

## Admin Venue, Stadium Layout & Outbox Endpoints (`role === 'admin'`)

- `POST /api/admin/venues`, `GET /api/admin/venues`, `GET /api/admin/venues/:id`, `PUT /api/admin/venues/:id` — Manage venues and stadium `layoutConfig`.
- `POST /api/admin/venues/:id/sections` — Configure stands, tiers, categories, colors, and section geometry (`geometryConfig`).
- `POST /api/admin/venues/:id/seats/bulk` — Bulk-generate rows, seats, `(x, y)` coordinates, and accessible seats.
- `GET /api/admin/venues/:id/layout` — Retrieve complete venue geometry, sections, and seats.
- `POST /api/admin/events/:id/allocate-seats` — Snapshot venue seats + section pricing in a single validated currency into `event_seats`.
- `GET /api/admin/email-jobs` — View email outbox jobs (`SENT`, `PENDING`, `PROCESSING`, `FAILED`), transport mode (`smtp` vs `local_capture`), retry counts, and errors (zero secrets exposed).
- `POST /api/admin/email-jobs/:id/retry` — Reset a failed email job for immediate background retry.
- `GET /api/admin/organizer-inquiries` — View incoming organizer hosting requests.
