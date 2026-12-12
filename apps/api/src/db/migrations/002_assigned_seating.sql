-- Phase 1: Assigned Seating, Venues, Sections, Event Seat Inventory, Seat Reservations, and Booking Lifecycle

CREATE TABLE IF NOT EXISTS venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS venue_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (venue_id, name)
);

CREATE INDEX IF NOT EXISTS venue_sections_venue_id_idx ON venue_sections (venue_id);

CREATE TABLE IF NOT EXISTS venue_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id UUID NOT NULL REFERENCES venue_sections(id) ON DELETE CASCADE,
  row_label TEXT NOT NULL,
  seat_number INTEGER NOT NULL CHECK (seat_number >= 1),
  seat_label TEXT NOT NULL,
  x_position INTEGER NOT NULL DEFAULT 0,
  y_position INTEGER NOT NULL DEFAULT 0,
  seat_type TEXT NOT NULL DEFAULT 'standard',
  is_accessible BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (section_id, row_label, seat_number),
  UNIQUE (section_id, seat_label)
);

CREATE INDEX IF NOT EXISTS venue_seats_section_id_idx ON venue_seats (section_id);

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS venue_id UUID REFERENCES venues(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'cancelled')),
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR';

CREATE INDEX IF NOT EXISTS events_venue_id_idx ON events (venue_id);
CREATE INDEX IF NOT EXISTS events_status_idx ON events (status);

CREATE TABLE IF NOT EXISTS event_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  venue_seat_id UUID REFERENCES venue_seats(id) ON DELETE SET NULL,
  section_name_snapshot TEXT NOT NULL,
  row_label_snapshot TEXT NOT NULL,
  seat_number_snapshot INTEGER NOT NULL CHECK (seat_number_snapshot >= 1),
  seat_label_snapshot TEXT NOT NULL,
  x_position_snapshot INTEGER NOT NULL DEFAULT 0,
  y_position_snapshot INTEGER NOT NULL DEFAULT 0,
  seat_type_snapshot TEXT NOT NULL DEFAULT 'standard',
  is_accessible_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, venue_seat_id),
  UNIQUE (event_id, section_name_snapshot, row_label_snapshot, seat_number_snapshot)
);

CREATE INDEX IF NOT EXISTS event_seats_event_id_idx ON event_seats (event_id);

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS booking_status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (booking_status IN (
      'pending_payment',
      'confirmed',
      'expired',
      'payment_failed',
      'cancelled',
      'refund_pending',
      'refunded'
    )),
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW();

-- Backfill existing historical quantity-based bookings cleanly without fabricating seats or payment state
UPDATE bookings
SET
  booking_status = CASE WHEN status = 'cancelled' THEN 'cancelled' ELSE 'confirmed' END,
  total_amount = total_price,
  updated_at = COALESCE(cancelled_at, booked_at, NOW())
WHERE total_amount = 0 AND total_price > 0;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_idempotency_key_uidx
  ON bookings (user_id, event_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS seat_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  event_seat_id UUID NOT NULL REFERENCES event_seats(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'released')),
  expires_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS seat_reservations_booking_id_idx ON seat_reservations (booking_id);
CREATE INDEX IF NOT EXISTS seat_reservations_event_seat_id_idx ON seat_reservations (event_seat_id);

-- Enforce at most ONE active ('held' or 'confirmed') reservation per event seat at the PostgreSQL level
CREATE UNIQUE INDEX IF NOT EXISTS seat_reservations_active_seat_uidx
  ON seat_reservations (event_seat_id)
  WHERE status IN ('held', 'confirmed');
