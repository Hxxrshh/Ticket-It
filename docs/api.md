# Ticket-It REST API Contract

All JSON payloads use camelCase field names and are served under `/api` (plus top-level `/healthz` and `/readyz` probes) on port `4000` by default.

## Error Envelope

Every error response uses a consistent JSON structure:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error description"
  }
}
```

## Health & Readiness

### `GET /healthz`

Returns `200 OK` when the API process is alive:

```json
{
  "status": "ok"
}
```

### `GET /readyz`

Verifies PostgreSQL connectivity (`SELECT 1`):
- `200 OK`: `{ "status": "ready", "database": "up" }`
- `503 Service Unavailable`: `{ "error": { "code": "SERVICE_UNAVAILABLE", "message": "Database unavailable" } }`

---

## Authentication

### `POST /api/auth/register`

Create a customer account. Email is trimmed and lowercased. Any client-supplied `role` is ignored; newly registered accounts always receive `role: "customer"`.

Request:

```json
{
  "email": "customer@example.com",
  "password": "a-strong-password",
  "name": "Alex Rivera"
}
```

Response (`201 Created`) — never includes `password` or `passwordHash`:

```json
{
  "user": {
    "id": "uuid",
    "email": "customer@example.com",
    "name": "Alex Rivera",
    "role": "customer",
    "createdAt": "2026-12-11T18:00:00.000Z"
  }
}
```

Errors:
- `400 Bad Request` (`VALIDATION_ERROR`): invalid email or password shorter than 8 characters.
- `409 Conflict` (`EMAIL_ALREADY_EXISTS`): an account with that email already exists.

### `POST /api/auth/login`

Verify credentials and return a signed JWT plus safe user information.

Request:

```json
{
  "email": "customer@example.com",
  "password": "a-strong-password"
}
```

Response (`200 OK`):

```json
{
  "token": "<jwt-access-token>",
  "user": {
    "id": "uuid",
    "email": "customer@example.com",
    "name": "Alex Rivera",
    "role": "customer",
    "createdAt": "2026-12-11T18:00:00.000Z"
  }
}
```

JWT claims: `{ "sub": "<user.id>", "email": "<user.email>", "role": "customer" | "admin" }`.

Errors:
- `400 Bad Request` (`VALIDATION_ERROR`): missing/malformed email or empty password.
- `401 Unauthorized` (`INVALID_CREDENTIALS`): generic invalid email or password error.

Protected requests must send:

```http
Authorization: Bearer <access-token>
```

---

## Events

**Access Policy:** ALL `/api/events*` endpoints require a valid `Authorization: Bearer <token>` header (`401 Unauthorized` when missing or invalid). Event mutations (`POST`, `PUT`, `DELETE`, `add-seats`) additionally require `role: "admin"` (`403 Forbidden` for `customer`).

### `GET /api/events`

List upcoming events (`starts_at >= NOW()`) ordered by `starts_at ASC` with bounded pagination.

Query parameters: `page` (default `1`), `pageSize` (default `12`, max `50`).

Response (`200 OK`):

```json
{
  "events": [
    {
      "id": "uuid",
      "eventCode": "TKT-2026-01",
      "name": "Synthwave Nights",
      "venue": "Echo Hall",
      "category": "Music",
      "startsAt": "2026-12-20T19:00:00.000Z",
      "ticketPrice": 49.5,
      "seatsAvailable": 120,
      "createdAt": "2026-12-11T18:00:00.000Z",
      "updatedAt": "2026-12-11T18:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 12,
    "total": 1,
    "totalPages": 1
  }
}
```

### `GET /api/events/search`

Search and filter events ordered by `starts_at ASC` with bounded pagination.

| Parameter | Meaning |
| --- | --- |
| `name` | Case-insensitive partial event name match |
| `venue` | Case-insensitive partial venue match |
| `category` | Case-insensitive exact category match |
| `from` / `to` | Inclusive start-time range (ISO-8601) |
| `minPrice` / `maxPrice` | Inclusive non-negative ticket price range |
| `page` / `pageSize` | Bounded pagination |

Returns `400 Bad Request` (`VALIDATION_ERROR`) if `from > to`, `minPrice > maxPrice`, prices are negative, or dates/pagination are invalid.

### `POST /api/events` (Admin)

Create an event (`201 Created` `{ "event": { ... } }`).

Request:

```json
{
  "eventCode": "TKT-2026-01",
  "name": "Synthwave Nights",
  "venue": "Echo Hall",
  "category": "Music",
  "startsAt": "2026-12-20T19:00:00.000Z",
  "ticketPrice": 49.5,
  "seatsAvailable": 120
}
```

Errors: `400` invalid input, `401` unauthenticated, `403` non-admin, `409` (`EVENT_CODE_EXISTS`) duplicate `eventCode`.

### `PUT /api/events/:id` (Admin)

Partial or full update of an existing event (`200 OK` `{ "event": { ... } }`).
Errors: `400` invalid UUID or body, `401` unauthenticated, `403` non-admin, `404` (`EVENT_NOT_FOUND`), `409` (`EVENT_CODE_EXISTS`).

### `DELETE /api/events/:id` (Admin)

Delete an event (`200 OK` `{ "deleted": true, "id": "<uuid>" }`). Enforces `ON DELETE RESTRICT` on `bookings.event_id`.
Errors: `400` invalid UUID, `401` unauthenticated, `403` non-admin, `404` (`EVENT_NOT_FOUND`), `409` (`EVENT_HAS_BOOKINGS`) if any booking references the event.

### `POST /api/events/:id/add-seats` (Admin)

Atomically increase `seatsAvailable` by a positive integer `seats >= 1` (`200 OK` `{ "event": { ... } }`).

Request:

```json
{
  "seats": 50
}
```

Errors: `400` invalid UUID or non-integer/`<= 0`, `401` unauthenticated, `403` non-admin, `404` (`EVENT_NOT_FOUND`).

---

## Bookings

All booking endpoints require `Authorization: Bearer <token>` (`401 Unauthorized` when missing or invalid).

### `POST /api/events/:id/book`

Request:

```json
{
  "tickets": 2
}
```

Atomically creates a `confirmed` booking inside a PostgreSQL transaction, capturing `unitPriceAtBooking` and `totalPrice` (`tickets * ticketPrice`) and decrementing `seatsAvailable`.

Response (`201 Created`):

```json
{
  "booking": {
    "id": "uuid",
    "userId": "uuid",
    "eventId": "uuid",
    "tickets": 2,
    "unitPriceAtBooking": 49.5,
    "totalPrice": 99,
    "status": "confirmed",
    "bookedAt": "2026-12-11T18:10:00.000Z",
    "cancelledAt": null
  }
}
```

Errors:
- `400` (`VALIDATION_ERROR`): invalid UUID or `tickets` not an integer `>= 1`.
- `404` (`EVENT_NOT_FOUND`): event does not exist.
- `409` (`EVENT_ALREADY_STARTED`): `startsAt <= NOW()`.
- `409` (`INSUFFICIENT_SEATS`): `tickets > seatsAvailable`.

### `GET /api/bookings/me`

List only the authenticated user's bookings (`200 OK` `{ "bookings": [ ... ], "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 } }`), supporting `?page=1&pageSize=20&status=...`. Each booking includes `id`, `userId`, `eventId`, `tickets`, `unitPriceAtBooking`, `totalPrice`, `totalAmount`, `currency`, `status`, `bookingStatus`, `expiresAt`, `bookedAt`, `cancelledAt`, `seats: [ ... ]` (empty for historical quantity-based bookings), and `event: { ... }`.

### `GET /api/bookings/:id`

Retrieve a single booking owned by the authenticated user (`200 OK` `{ "booking": { ... } }`), including assigned seats and event metadata. Returns `403` for non-owners (`admin` permitted).

### `POST /api/bookings/holds`

Atomically create a 5-minute temporary hold (`status: "pending_payment"`) on specific assigned `event_seats` inside a PostgreSQL transaction using deterministic `SELECT ... FOR UPDATE` ordering, database-time (`NOW()`) expiry, server-side price calculation, and `idempotencyKey` deduplication.

Request:

```json
{
  "eventId": "uuid",
  "seatIds": ["uuid1", "uuid2"],
  "idempotencyKey": "unique-client-key"
}
```

Response (`201 Created`):

```json
{
  "bookingId": "uuid",
  "status": "pending_payment",
  "seats": [],
  "totalAmount": 2400,
  "currency": "INR",
  "expiresAt": "2026-12-12T10:05:00.000Z"
}
```

Errors:
- `409` (`SEAT_UNAVAILABLE` / `CONFLICT`): one or more seats are already held or sold.

### `DELETE /api/bookings/:id/hold`

Release an active `pending_payment` hold owned by the authenticated user (`200 OK` `{ "booking": { ... } }`), marking seat reservations `released` and booking `cancelled`.

### `POST /api/bookings/:id/cancel`

Cancel a `confirmed` booking owned by the authenticated user before the event starts (`200 OK` `{ "booking": { ... } }`). Atomically marks `status = 'cancelled'`, records `cancelledAt`, releases any confirmed seat reservations, and restores `tickets` to `events.seats_available` once.

Errors:
- `400` (`VALIDATION_ERROR`): invalid UUID.
- `403` (`BOOKING_FORBIDDEN`): authenticated user is not the booking owner.
- `404` (`BOOKING_NOT_FOUND`): booking ID does not exist.
- `409` (`ALREADY_CANCELLED`): booking is already cancelled.
- `409` (`EVENT_ALREADY_STARTED`): event has already started (`startsAt <= NOW()`).

---

## Public Event Detail & Seat Availability

### `GET /api/events` & `GET /api/events/search`

Publicly accessible without authentication (`published` events by default; admins may pass `includeAll=true`). Both exclude past events (`starts_at >= NOW()`) by default; pass `includePast=true` to `GET /api/events/search` to query past events explicitly. Supports `name`, `venue`, `location`, `category`, `from`, `to`, `minPrice`, `maxPrice`, `onlyAvailable`, `sort`, `page`, and `pageSize`.

---

## Payments (Razorpay Sandbox & Signature/Webhook Verification)

- `POST /api/payments/orders` (Authenticated owner) — Creates a server-side payment order for an active, unexpired `pending_payment` hold (`503 PAYMENT_PROVIDER_NOT_CONFIGURED` if Razorpay credentials are unset).
- `POST /api/payments/verify` (Authenticated owner) — Verifies Razorpay HMAC-SHA256 signature (`orderId|paymentId`), atomically confirms the booking & `seat_reservations` if the hold is still active (`409 HOLD_EXPIRED` + `refund_pending` if hold already expired), and automatically issues QR/PDF tickets.
- `POST /api/payments/fail` (Authenticated owner) — Records Checkout payment failure while keeping an active hold eligible for retry before expiry.
- `POST /api/payments/webhook` — Verifies `x-razorpay-signature` against raw request body and processes `payment.captured` / `order.paid` / `payment.failed` idempotently.

---

## Ticketing, QR Codes, PDF Passes & Check-In

- `GET /api/tickets/me` (Authenticated) — Lists the customer's issued tickets with signed `TKT1.` QR tokens and PNG data URLs.
- `GET /api/tickets/:id` (Owner / Admin) — Returns a single ticket with QR data URL.
- `GET /api/tickets/:id/pdf` (Owner / Admin) — Generates and streams a downloadable `application/pdf` ticket with embedded QR code.
- `POST /api/admin/tickets/scan` (Admin) — Verifies HMAC-signed `qrToken` or `ticketCode` and atomically checks in an `issued` ticket (`409 ALREADY_CHECKED_IN`, `409 TICKET_CANCELLED`, `400 INVALID_QR_TOKEN`).
- `GET /api/admin/events/:id/check-ins` (Admin) — Returns live check-in counts and recent check-ins for an event.

### `GET /api/events/:id`

Publicly returns `{ event, venueDetails, sections, totalAssignedSeats, availableAssignedSeats, startingPrice }`.

### `GET /api/events/:id/seats`

Publicly returns real-time PostgreSQL seat inventory (`{ eventId, seats }`) with section, row, seat number, coordinates, price, accessibility flag, and availability (`available` | `held` | `sold`).

---

## Admin Venue & Seat Allocation (`role === 'admin'`)

- `POST /api/admin/venues` — Create a reusable venue.
- `GET /api/admin/venues` — List all venues.
- `GET /api/admin/venues/:id` — Get venue details.
- `PUT /api/admin/venues/:id` — Update venue metadata.
- `POST /api/admin/venues/:id/sections` — Add a section (e.g., VIP, Gold, Balcony) to a venue.
- `POST /api/admin/venues/:id/seats/bulk` — Bulk-generate rows and numbered seats with coordinates and accessibility markers.
- `GET /api/admin/venues/:id/layout` — Retrieve venue with all sections and seats.
- `POST /api/admin/events/:id/allocate-seats` — Snapshot venue seats and section pricing into `event_seats` for an event.
