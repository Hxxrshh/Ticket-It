-- Phase 2 Remediation: Server-side payment orders and confirmed booking payment tracking

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(128);

CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  provider_order_id VARCHAR(128) NOT NULL UNIQUE,
  provider_payment_id VARCHAR(128),
  provider_signature VARCHAR(256),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(8) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'paid', 'failed', 'refund_pending')),
  failure_reason TEXT,
  idempotency_key VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payment_orders_booking_id_idx
  ON payment_orders (booking_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_booking_idem_uidx
  ON payment_orders (booking_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
