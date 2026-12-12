-- Phase 2 Ticketing: Issued tickets, signed QR tokens, PDF generation metadata, and check-in tracking

CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY,
  ticket_code VARCHAR(32) NOT NULL UNIQUE,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_seat_id UUID REFERENCES event_seats(id) ON DELETE SET NULL,
  section_name VARCHAR(120),
  row_label VARCHAR(32),
  seat_number INTEGER,
  seat_label VARCHAR(32),
  holder_name VARCHAR(200),
  holder_email VARCHAR(255) NOT NULL,
  qr_token TEXT NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'checked_in', 'cancelled')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS tickets_booking_seat_uidx
  ON tickets (booking_id, event_seat_id)
  WHERE event_seat_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tickets_user_issued_idx
  ON tickets (user_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS tickets_event_status_idx
  ON tickets (event_id, status);
