-- Align legacy bookings.status CHECK constraint with expanded Phase 1 booking lifecycle states
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN (
    'pending_payment',
    'confirmed',
    'expired',
    'payment_failed',
    'cancelled',
    'refund_pending',
    'refunded'
  ));
