-- Booking Notifications & Transactional Email Outbox

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(48) NOT NULL
    CHECK (type IN (
      'BOOKING_CONFIRMED',
      'PAYMENT_FAILED',
      'TICKET_GENERATED',
      'BOOKING_CANCELLED',
      'REFUND_PROCESSED',
      'EVENT_REMINDER'
    )),
  related_booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(160),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_idempotency_uidx
  ON notifications (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON notifications (user_id, is_read)
  WHERE is_read = FALSE;

CREATE INDEX IF NOT EXISTS notifications_booking_idx
  ON notifications (related_booking_id)
  WHERE related_booking_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  recipient_email VARCHAR(255) NOT NULL,
  email_type VARCHAR(48) NOT NULL
    CHECK (email_type IN (
      'BOOKING_CONFIRMATION',
      'TICKET_DELIVERY',
      'PAYMENT_FAILURE',
      'BOOKING_CANCELLATION'
    )),
  subject VARCHAR(255) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
  transport_mode VARCHAR(24) NOT NULL DEFAULT 'smtp'
    CHECK (transport_mode IN ('smtp', 'local_capture')),
  idempotency_key VARCHAR(160),
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  provider_message_id VARCHAR(255),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_jobs_idempotency_uidx
  ON email_jobs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS email_jobs_pending_idx
  ON email_jobs (status, next_retry_at)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS email_jobs_booking_idx
  ON email_jobs (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS email_jobs_created_idx
  ON email_jobs (created_at DESC);
