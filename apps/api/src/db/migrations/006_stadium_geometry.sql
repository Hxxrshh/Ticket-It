-- Stadium Map & Venue Geometry Extension (backward-compatible)

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS venue_type TEXT NOT NULL DEFAULT 'standard'
    CHECK (venue_type IN ('standard', 'theater', 'stadium', 'arena')),
  ADD COLUMN IF NOT EXISTS layout_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE venue_sections
  ADD COLUMN IF NOT EXISTS stand_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'main',
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS color_hex TEXT NOT NULL DEFAULT '#3B82F6',
  ADD COLUMN IF NOT EXISTS geometry_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE event_seats
  ADD COLUMN IF NOT EXISTS stand_name_snapshot TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tier_snapshot TEXT NOT NULL DEFAULT 'main',
  ADD COLUMN IF NOT EXISTS section_category_snapshot TEXT NOT NULL DEFAULT 'standard';
