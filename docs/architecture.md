# Ticket-It Architecture and Data Model

## Overview

Ticket-It is a full-stack Event Ticket Booking System implemented as a TypeScript npm-workspace monorepo (`apps/api` and `apps/web`) backed by PostgreSQL 16.

```text
Browser
  └── React 19 + TypeScript + Tailwind CSS SPA (apps/web)
        └── HTTP JSON + Bearer JWT
              └── Express 5 + TypeScript API (apps/api)
                    └── pg (node-postgres) + SQL Migrations
                          └── PostgreSQL 16 (users, events, bookings)
```

The browser never connects directly to PostgreSQL. All persistence, authorization, and transactional seat management execute inside `apps/api`.

## Clean Code & SOLID Backend Structure (`apps/api`)

`apps/api/src` separates responsibilities into explicit layers:

- `config/env.ts` — Zod-validated environment configuration (`DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, multi-origin `CORS_ORIGIN`).
- `db/` — `pool.ts` (`pg.Pool` lifecycle and transaction manager), `migrations/001_init.sql` (DDL + `CHECK` constraints + indexes), `migrate.ts` (transactional migration runner tracked in `schema_migrations`), and `seed.ts` (idempotent admin & sample data seeder).
- `domain/` — Core entities (`entities.ts`), typed `AppError` hierarchy (`errors.ts`), and port interfaces (`ports.ts`: `IUserRepository`, `IEventRepository`, `IBookingRepository`, `ITransactionManager`, `IPasswordHasher`, `ITokenService`, `IClock`, `IHealthChecker`).
- `repositories/` — Concrete PostgreSQL adapters (`PgUserRepository`, `PgEventRepository`, `PgBookingRepository`) executing parameterized SQL queries.
- `services/` — Business orchestration (`AuthService`, `EventService`, `BookingService`) depending strictly on domain ports (DIP), plus security adapters (`BcryptPasswordHasher`, `JwtTokenService`, `SystemClock`).
- `validators/` — Zod schemas for request `body`, `query`, and `params`.
- `middleware/` — `authenticate`, `authorize(...roles)`, `validate` (stores parsed values in `req.validated` without mutating Express 5's getter-only `req.query`), `notFoundHandler`, and `errorHandler`.
- `controllers/` & `routes/` — Thin HTTP adapters mapping validated requests to services and HTTP responses.
- `container.ts` & `app.ts` — Dependency injection composition root and Express application factory.

## Core Entities & Database Schema (`001_init.sql`)

### `users`
- `id`: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `email`: `TEXT NOT NULL UNIQUE` (stored trimmed & lowercased)
- `name`: `TEXT` (nullable display name)
- `password_hash`: `TEXT NOT NULL` (bcrypt hash; never returned in API JSON)
- `role`: `TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin'))`
- `created_at`: `TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()`

### `events`
- `id`: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `event_code`: `TEXT NOT NULL UNIQUE`
- `name`, `venue`, `category`: `TEXT NOT NULL`
- `starts_at`: `TIMESTAMPTZ(6) NOT NULL`
- `ticket_price`: `NUMERIC(10, 2) NOT NULL CHECK (ticket_price >= 0)`
- `seats_available`: `INTEGER NOT NULL CHECK (seats_available >= 0)`
- `created_at`, `updated_at`: `TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()`
- Indexes: `(starts_at)`, `(category)`, `(ticket_price)`

### `bookings`
- `id`: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id`: `UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
- `event_id`: `UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT`
- `tickets`: `INTEGER NOT NULL CHECK (tickets >= 1)`
- `unit_price_at_booking`: `NUMERIC(10, 2) NOT NULL CHECK (unit_price_at_booking >= 0)`
- `total_price`: `NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0)`
- `status`: `TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled'))`
- `booked_at`: `TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()`
- `cancelled_at`: `TIMESTAMPTZ(6)`
- Indexes: `(user_id)`, `(event_id)`

## Business Invariants

1. Event codes are unique; duplicate create or update returns `409 Conflict` (`EVENT_CODE_EXISTS`).
2. Booking ticket count must be a positive integer (`tickets >= 1`).
3. Events whose `starts_at <= NOW()` cannot be booked (`409 EVENT_ALREADY_STARTED`).
4. Seat allocation executes atomically inside a PostgreSQL transaction using conditional inventory updates (`UPDATE events SET seats_available = seats_available - $1, updated_at = NOW() WHERE id = $2 AND starts_at > NOW() AND seats_available >= $1`) so concurrent bookings cannot oversell.
5. Booking persistence and inventory decrement commit or roll back together.
6. Each booking stores `unit_price_at_booking` and `total_price` snapshots so later price changes do not mutate historical bookings.
7. Only the booking owner can cancel (`403 BOOKING_FORBIDDEN` for non-owners, `404 BOOKING_NOT_FOUND` if missing), only before the event starts (`409 EVENT_ALREADY_STARTED`), and only once (`409 ALREADY_CANCELLED`).
8. Cancellation atomically transitions `status` from `'confirmed'` to `'cancelled'` and restores `tickets` to `events.seats_available`.
9. Event deletion enforces `ON DELETE RESTRICT`; events referenced by any booking return `409 EVENT_HAS_BOOKINGS`.
10. Public registration always assigns `role = 'customer'`. Only authenticated admins may create, update, delete, or add seats to events.

## Authentication, Search & Error Handling

- Passwords are hashed with `bcryptjs`; login issues HS256 JWTs carrying `{ sub, email, role }`.
- All `/api/events*` and `/api/bookings*` endpoints require a valid `Bearer` token (`401 Unauthorized`). Admin endpoints enforce `authorize('admin')` (`403 Forbidden`).
- Search supports case-insensitive partial matching (`ILIKE`) on `name` and `venue`, case-insensitive exact matching (`LOWER(category) = LOWER($n)`) on `category`, inclusive `from`/`to` dates, inclusive `minPrice`/`maxPrice`, and bounded pagination ordered by `starts_at ASC`.
- All errors return `{ "error": { "code": "...", "message": "..." } }` without leaking stack traces, credentials, or SQL internals.
