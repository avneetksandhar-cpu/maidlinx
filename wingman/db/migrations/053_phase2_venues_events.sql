-- Phase 2 (Andy PDF §§2–3): venue multi-category / hours / archive + event capacity / cutoff / price type / inclusions.
-- Does not invent Dubai data. Soft-archive only — never hard-delete historical bookings/payments.

-- ----- Venues -----
ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS place_categories text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS operating_hours jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- PDF categories: Nightclub, Restaurant, Dinner Party, Lounge, Rooftop, Beach Club, Yacht
-- Stored as snake_case tokens for stability.
COMMENT ON COLUMN venues.place_categories IS
  'PDF multi-select: nightclub, restaurant, dinner_party, lounge, rooftop, beach_club, yacht';
COMMENT ON COLUMN venues.operating_hours IS
  'JSON map of weekday keys to {open, close} strings, e.g. {"fri":{"open":"22:00","close":"04:00"}}';
COMMENT ON COLUMN venues.archived_at IS
  'Soft-delete / archive timestamp. Distinct from directory_active (deactivate). Historical bookings remain.';

UPDATE venues
SET place_categories = CASE
  WHEN place_category = 'nightlife' THEN ARRAY['nightclub']::text[]
  WHEN place_category = 'dining' THEN ARRAY['restaurant']::text[]
  WHEN place_category = 'rooftops' THEN ARRAY['rooftop']::text[]
  WHEN place_category = 'beach_clubs' THEN ARRAY['beach_club']::text[]
  WHEN place_category = 'yacht' THEN ARRAY['yacht']::text[]
  WHEN place_category = 'live_music' THEN ARRAY['nightclub']::text[]
  ELSE place_categories
END
WHERE COALESCE(cardinality(place_categories), 0) = 0
  AND place_category IS NOT NULL;

-- ----- Events / Experiences -----
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS capacity integer,
  ADD COLUMN IF NOT EXISTS booking_cutoff_at timestamptz,
  ADD COLUMN IF NOT EXISTS price_type text,
  ADD COLUMN IF NOT EXISTS max_guests integer,
  ADD COLUMN IF NOT EXISTS included_copy text,
  ADD COLUMN IF NOT EXISTS extras_copy text;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_capacity_check;
ALTER TABLE events ADD CONSTRAINT events_capacity_check
  CHECK (capacity IS NULL OR capacity >= 1);

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_price_type_check;
ALTER TABLE events ADD CONSTRAINT events_price_type_check
  CHECK (price_type IS NULL OR price_type IN ('per_person', 'per_booking'));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_max_guests_check;
ALTER TABLE events ADD CONSTRAINT events_max_guests_check
  CHECK (max_guests IS NULL OR (max_guests >= 1 AND max_guests <= 2));

COMMENT ON COLUMN events.capacity IS
  'Max seats/guest-list spots for this listing. Sold seats derived from booking_requests. Null = category default.';
COMMENT ON COLUMN events.booking_cutoff_at IS
  'Stop accepting new bookings at this time. Null = use starts_at.';
COMMENT ON COLUMN events.price_type IS
  'Listing override: per_person | per_booking. Null = inherit from experience_catalog / seed.';
COMMENT ON COLUMN events.max_guests IS
  'Party size cap for this listing (1–2). Null = catalog / USER_PARTY_MAX.';
COMMENT ON COLUMN events.included_copy IS
  'What’s included for this experience listing. Null falls back to experience_catalog.';
COMMENT ON COLUMN events.extras_copy IS
  'What’s not included. Null falls back to experience_catalog.';

-- Dinner listings default to per_booking when unset (PDF).
UPDATE events
SET price_type = 'per_booking', max_guests = COALESCE(max_guests, 2)
WHERE experience_category = 'dinner' AND price_type IS NULL;

UPDATE events
SET price_type = 'per_person'
WHERE experience_category IN ('nightclub', 'yacht') AND price_type IS NULL;

INSERT INTO schema_migrations (id) VALUES ('053_phase2_venues_events') ON CONFLICT (id) DO NOTHING;
