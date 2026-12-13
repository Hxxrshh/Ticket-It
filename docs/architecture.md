# Ticket-It — System Architecture & Production Engineering Design

## 1. High-Level Architecture

Ticket-It is a production-hardened **modular-monolith Event Ticketing Platform** structured as an npm workspace monorepo (`apps/api` + `apps/web`) backed by **PostgreSQL 16**.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         Client (React 19 + Vite + Tailwind)                  │
│  Public Discovery · Interactive SVG Stadium Map · Seat Holds · Checkout      │
│  My Bookings · My Tickets (QR/PDF) · Notification Bell · Admin Studio        │
│  Email/Password + Google Identity Services (ID Token) · AuthContext          │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │ HTTPS / Reverse Proxy (/api + Bearer JWT)
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Express 5 + TypeScript API (apps/api)                    │
│                                                                              │
│  Middleware Pipeline:                                                        │
│    requestLogger (X-Request-Id + JSON logs + AppMetrics)                     │
│    helmet() · Multi-Origin CORS · JSON rawBody capture (webhooks)            │
│    createRateLimiter (Auth/Google credential protection, 429 + headers)      │
│    authenticate (HS256 JWT) · authorize('admin') · Zod validate()            │
│                                                                              │
│  Domain & Application Services (SOLID / Port-Adapter Boundaries):            │
│    AuthService (Bcrypt + GoogleOAuthTokenVerifier)                           │
│    EventService · VenueService (Stadium geometry & pricing)                  │
│    BookingService (5-min server-timed holds, cancellation, release)          │
│    PaymentService (Razorpay order/signature/webhook, outside DB tx)          │
│    TicketService (HMAC-signed TKT1. QR codes, pdfkit PDF streaming)          │
│    NotificationService + Outbox Worker (Nodemailer SMTP / retry backoff)     │
└──────────┬───────────────────────────────┬──────────────────────┬────────────┘
           │                               │                      │
           ▼                               ▼                      ▼
┌────────────────────────┐   ┌──────────────────────────┐   ┌──────────────────┐
│    PostgreSQL 16       │   │  External Providers      │   │  Observability   │
│  9 SQL Migrations      │   │  • Google OAuth Certs    │   │  • /healthz      │
│  Row Locks + Partial   │   │  • Razorpay Checkout &   │   │  • /readyz       │
│  Unique Indexes        │   │    Signed Webhooks       │   │  • /metrics      │
│  Transactional Outbox  │   │  • SMTP Relay (Brevo/    │   │    (Prometheus)  │
└────────────────────────┘   │    Mailpit) + PDF attach │   └──────────────────┘
                             └──────────────────────────┘
```

The browser **never connects directly to PostgreSQL** and never evaluates pricing, seat availability, payment confirmation, or QR signature validity locally. Every security boundary, inventory lock, and financial state transition executes server-side inside `apps/api`.

---

## 2. Layered Backend Architecture (`apps/api/src`)

| Layer | Directory / Modules | Responsibility |
| --- | --- | --- |
| **Configuration** | `config/env.ts` | Zod-validated environment parser with empty-string normalization so unset optional integrations degrade safely instead of crashing startup. |
| **Database & Migrations** | `db/pool.ts`, `db/migrate.ts`, `db/seed.ts`, `db/migrations/001–009` | Managed `pg.Pool`, `withTransaction()` wrapper, deterministic SQL migration runner tracked in `schema_migrations`, and idempotent admin/venue/stadium/event seeder. |
| **Domain Core** | `domain/entities.ts`, `domain/errors.ts`, `domain/ports.ts` | Entity DTO mappers, typed `AppError` hierarchy (`400`, `401`, `403`, `404`, `409`, `503`), and Dependency Inversion interfaces (`IUserRepository`, `IBookingRepository`, `IVenueRepository`, `IPaymentGateway`, `IGoogleTokenVerifier`, `IEmailService`, `IClock`). |
| **Repositories** | `repositories/pg-*.repository.ts` | Parameterized PostgreSQL queries, deterministic `FOR UPDATE` row locking, partial unique constraint conflict mapping, and `SKIP LOCKED` worker claims. |
| **Application Services** | `services/*.service.ts`, `services/email/*`, `services/google-auth.adapter.ts`, `services/razorpay.gateway.ts` | Pure business workflows decoupled from HTTP transport (`AuthService`, `EventService`, `VenueService`, `BookingService`, `PaymentService`, `TicketService`, `NotificationService`, `ticket-assets.service.ts`). |
| **Validation** | `validators/*.schemas.ts` | Strict Zod schemas for `body`, `query`, and `params` stored on `req.validated` without mutating Express 5's getter-only `req.query`. |
| **HTTP Edge & Middleware** | `middleware/*.ts`, `controllers/*.ts`, `routes/*.ts` | Helmet headers, CORS origin allowlist, `X-Request-Id` correlation, per-IP auth rate limiting, JWT authentication, RBAC (`authorize('admin')`), and centralized error envelope formatting. |
| **Telemetry** | `telemetry/metrics.ts`, `controllers/health.controller.ts` | Prometheus text exposition (`/metrics`), liveness (`/healthz`), and DB readiness (`/readyz`). |
| **Composition Root** | `container.ts`, `app.ts`, `server.ts` | Dependency injection container supporting clean test overrides, HTTP server startup, background email outbox polling, and graceful `SIGINT`/`SIGTERM` connection drain. |

---

## 3. Database Schema & Migrations (`001`–`009`)

Every schema change is versioned as an incremental, idempotent SQL migration in `apps/api/src/db/migrations/`:

1. **`001_init.sql` — Core Identity, Events & General Admission Bookings**
   - `users`: UUID PK, unique lowercase `email`, `password_hash`, `role` (`'customer' | 'admin'`).
   - `events`: `event_code` (`UNIQUE`), `name`, `venue`, `category`, `starts_at`, `ticket_price` (`CHECK >= 0`), `seats_available` (`CHECK >= 0`).
   - `bookings`: `ON DELETE RESTRICT` to `users` and `events`, `tickets >= 1`, price snapshots (`unit_price_at_booking`, `total_price`), `status` (`confirmed`, `cancelled`).
2. **`002_assigned_seating.sql` — Reusable Venues, Sections, Seats, Event Snapshots & Seat Reservations**
   - `venues`, `venue_sections`, `venue_seats` (`UNIQUE (section_id, row_label, seat_number)`), `events` metadata extensions (`venue_id`, `description`, `image_url`, `status`, `currency`).
   - `event_seats`: snapshots section name, row, seat number/label, `(x, y)` coordinates, accessibility flag, and per-event `price`/`currency` (`UNIQUE (event_id, venue_seat_id)`) so later template edits never silently mutate existing events.
   - `seat_reservations`: links `booking_id` and `event_seat_id` with state (`held | confirmed | released`) and partial unique index `seat_reservations_active_seat_uidx` `ON seat_reservations (event_seat_id) WHERE status IN ('held', 'confirmed')` guaranteeing at the database level that **no seat can ever be double-reserved**.
   - Extends `bookings` with `booking_status` (`pending_payment | confirmed | expired | payment_failed | cancelled | refund_pending | refunded`), `total_amount`, `currency`, `expires_at`, `idempotency_key`.
3. **`003_booking_status_sync.sql` — Lifecycle Synchronization**
   - Synchronizes `bookings.status` and `bookings.booking_status` constraints for historical + assigned-seat bookings.
4. **`004_payments.sql` — Payment Orders & Audit Fields**
   - `payment_orders`: tracks Razorpay orders (`provider_order_id`, `provider_payment_id`, `provider_signature`, `amount`, `currency`, `status` (`created | paid | failed | refund_pending`), `failure_reason`, `idempotency_key`), plus `bookings.paid_at` and `payment_reference`.
5. **`005_tickets.sql` — Digital Tickets & Gate Check-In**
   - `tickets`: `ticket_code`, `booking_id`, `event_id`, `user_id`, `event_seat_id`, seat snapshot fields, signed `qr_token` (`UNIQUE`), `status` (`issued | checked_in | cancelled`), `checked_in_at`, `checked_in_by`.
6. **`006_stadium_geometry.sql` — Database-Driven Interactive Stadium Geometry**
   - Adds `venue_type` (`standard | theater | stadium | arena`) and `layout_config` (`JSONB` viewBox dimensions, field shape, gates, landmarks) to `venues`, plus `stand_name`, `tier`, `category`, `color_hex`, and `geometry_config` (`JSONB`) to `venue_sections`.
7. **`007_notifications_and_email_jobs.sql` — Notification Centre & Transactional Email Outbox**
   - `notifications`: user-scoped alerts (`BOOKING_CONFIRMED`, `PAYMENT_FAILED`, `TICKET_GENERATED`, `BOOKING_CANCELLED`, `REFUND_PROCESSED`, `EVENT_REMINDER`) with unique `(user_id, idempotency_key)`.
   - `email_jobs`: durable background queue (`PENDING | PROCESSING | SENT | FAILED`), `transport_mode` (`smtp | local_capture`), `retry_count`, `max_retries`, `next_retry_at`, `last_error`, `provider_message_id`, and unique `idempotency_key`.
8. **`008_organizer_inquiries.sql` — Event Hosting Requests**
   - `organizer_inquiries`: stores organizer contact submissions from the public footer (`organizer_name`, `email`, `organization`, `event_title`, `estimated_capacity`, `message`, `status`).
9. **`009_google_oauth.sql` — Google OAuth Account Linking**
   - Adds `auth_provider` (`local | google | hybrid`) and partial-unique `google_sub` on `users`, and drops `NOT NULL` on `password_hash` so Google accounts never rely on placeholder passwords.

---

## 4. Production Guarantees & Zero-Gap Design

### Concurrency & Zero-Overselling Proof
- **General Admission Events:** `PgBookingRepository.createBookingAtomic` rejects quantity bookings (`409` / validation) if the event has assigned seats (`event_seats` rows), and otherwise executes an atomic conditional decrement inside a transaction:
  `UPDATE events SET seats_available = seats_available - $1 WHERE id = $2 AND starts_at > NOW() AND seats_available >= $1`.
  Verified under **100 concurrent callers competing for 10 seats** (`10` confirmed, `90` rejected with `409`).
- **Assigned-Seat Holds (`POST /api/bookings/holds`):**
  1. Checks `idempotency_key` concurrency-safely (`UNIQUE (user_id, idempotency_key)` + replay lock).
  2. Releases expired `held` reservations using PostgreSQL `NOW()`.
  3. Locks requested `event_seats` rows in **deterministic sorted UUID order (`ORDER BY id`)** using `SELECT ... FOR UPDATE` to eliminate deadlocks.
  4. Inserts active rows into `seat_reservations` protected by `seat_reservations_active_seat_uidx`, returning `409` on conflict.
  Verified under **100 concurrent customers racing for the exact same seat** (`1` hold `201`, `99` rejected `409`).

### Payment Integrity & Hold Expiry Safety
- External calls (`RazorpayPaymentGateway.createOrder`, Google `verifyIdToken`, `Nodemailer` SMTP) execute **strictly outside database transactions** so network latency never holds PostgreSQL row locks.
- Prices and totals are **always computed server-side** from `event_seats.price` / `events.ticket_price` with single-currency validation per event.
- Booking confirmation requires either valid client HMAC verification (`orderId|paymentId` via `crypto.timingSafeEqual`) or signed Razorpay webhook (`x-razorpay-signature` verified against captured `rawBody`).
- If a valid payment arrives **after** a 5-minute hold expired (`expires_at <= NOW()`), `confirmFromVerifiedPayment` refuses to confirm tickets and transitions the booking & payment order to `refund_pending`, returning `409 HOLD_EXPIRED`.

### Asynchronous Notifications & Reliable Email Outbox
- Booking confirmation, payment failure, and cancellation events persist in-app `notifications` and `email_jobs` **idempotently** via unique keys (`booking_confirmed:<bookingId>`, `email_booking_confirmed:<bookingId>`).
- Repeated Razorpay webhooks or retried `/payments/verify` requests never trigger duplicate emails or notifications.
- `NotificationService` processes `email_jobs` asynchronously with `SELECT ... FOR UPDATE SKIP LOCKED`, generates fresh `pdfkit` PDF ticket attachments on-demand, retries SMTP failures with exponential backoff (`POWER(2, retry_count) * 30s`) up to `max_retries` (3), and **never rolls back a confirmed booking on SMTP failure**.
- Local dev capture (`jsonTransport: true` when `SMTP_HOST` is omitted) explicitly records `transport_mode = 'local_capture'` instead of misreporting unconfigured delivery as real SMTP.

### Security Controls
- **Passwords & Tokens:** `bcryptjs` (cost 10) for local accounts; timing-safe dummy comparison on unknown/Google-only accounts; signed HS256 JWTs (`sub`, `email`, `role`); `TKT1.<ticketId>.<hmac>` QR tokens validated with `crypto.timingSafeEqual` (raw QR secrets never leave the server or enter emails/URLs).
- **Google OAuth:** Verifies `aud`, `iss`, `exp`, cryptographic signature, and `email_verified === true` via `google-auth-library`; prevents cross-account hijacking on mismatched `google_sub`.
- **RBAC & Object Ownership:** Every booking, seat hold, ticket JSON, PDF download, and notification enforces `userId === req.user.id` (or `admin` where explicitly permitted).
- **Transport & Injection Defense:** `helmet()`, strict multi-origin CORS, XSS HTML escaping (`escapeHtml`) in all email templates, escaped SQL `LIKE` wildcards, 100% parameterized `pg` queries, `1mb` JSON limit, and per-IP rate limiting on credential endpoints (`/register`, `/login`, `/google`) with RFC `RateLimit-*` headers.

### Observability & Operations
- **Probes & Metrics:** `GET /healthz`, `GET /readyz` (`SELECT 1`), and Prometheus-compatible `GET /metrics` exposing `ticket_it_http_requests_total`, `ticket_it_booking_outcomes_total`, `ticket_it_cancellation_outcomes_total`, `ticket_it_db_pool_connections`, and `ticket_it_process_uptime_seconds`.
- **Structured Logging:** Every request emits JSON logs with sanitized `X-Request-Id`, latency (`durationMs`), status code, and log level.
- **Container & Cloud Hardening:** Non-root multi-stage Docker images, `dumb-init`, read-only container filesystems, `cap_drop: [ALL]`, automated `pg_dump` backups (`scripts/db/backup.sh` & `restore.sh`), Nginx same-origin `/api` proxy + COOP popup header, and zero-downtime migration-first cloud blueprint ([render.yaml](file:///Users/hevonxx/Desktop/Incubytes/render.yaml) & [vercel.json](file:///Users/hevonxx/Desktop/Incubytes/apps/web/vercel.json)).
