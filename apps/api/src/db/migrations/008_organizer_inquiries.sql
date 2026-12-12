-- Organizer inquiries for hosting events on Ticket-It

CREATE TABLE IF NOT EXISTS organizer_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL,
  organization VARCHAR(200),
  event_title VARCHAR(200) NOT NULL,
  estimated_capacity INTEGER,
  message TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewed', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS organizer_inquiries_created_idx
  ON organizer_inquiries (created_at DESC);
