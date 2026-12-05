-- Venue place match, Google hours display cache, and schedule locks.
-- Place ID is the only durable Google identifier.
-- Google hours live in hours_display with an expiry and are not copied into operating_hours.
-- Durable hours are venue-supplied data in venues.operating_hours (hours_locked = true when Anderson overrides).
-- Open booking does not read events.availability. booking_mode defaults to open.
-- Do not apply this file to production from an unattended run.

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS google_place_id text,
  ADD COLUMN IF NOT EXISTS place_match_status text,
  ADD COLUMN IF NOT EXISTS place_match_candidates jsonb,
  ADD COLUMN IF NOT EXISTS place_query_fingerprint text,
  ADD COLUMN IF NOT EXISTS place_matched_at timestamptz,
  ADD COLUMN IF NOT EXISTS hours_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hours_display jsonb,
  ADD COLUMN IF NOT EXISTS hours_display_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS business_status text;

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_place_match_status_check;
ALTER TABLE venues ADD CONSTRAINT venues_place_match_status_check
  CHECK (
    place_match_status IS NULL
    OR place_match_status IN ('matched', 'ambiguous', 'unresolved', 'failed')
  );

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS booking_mode text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS availability_rules jsonb,
  ADD COLUMN IF NOT EXISTS schedule_status text,
  ADD COLUMN IF NOT EXISTS schedule_source text,
  ADD COLUMN IF NOT EXISTS schedule_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS time_tba boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS end_local_time_text text,
  ADD COLUMN IF NOT EXISTS schedule_processed_at timestamptz;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_booking_mode_check;
ALTER TABLE events ADD CONSTRAINT events_booking_mode_check
  CHECK (booking_mode IN ('open', 'availability'));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_schedule_status_check;
ALTER TABLE events ADD CONSTRAINT events_schedule_status_check
  CHECK (
    schedule_status IS NULL
    OR schedule_status IN ('scheduled', 'tba', 'postponed', 'cancelled', 'rescheduled')
  );

ALTER TABLE booking_requests
  ADD COLUMN IF NOT EXISTS schedule_change_note text,
  ADD COLUMN IF NOT EXISTS schedule_changed_at timestamptz;

CREATE INDEX IF NOT EXISTS venues_google_place_id_idx
  ON venues (google_place_id)
  WHERE google_place_id IS NOT NULL;

COMMENT ON COLUMN venues.google_place_id IS
  'Durable Google Place ID. Hours are not stored here.';
COMMENT ON COLUMN venues.hours_display IS
  'Short-lived Google hours cache for display. Refresh from Place Details. Do not treat as venue-owned hours.';
COMMENT ON COLUMN venues.hours_locked IS
  'True when Anderson overrode hours. Automatic Google refresh must not replace operating_hours.';
COMMENT ON COLUMN events.booking_mode IS
  'open (default) or availability. Availability limits checkout only when Anderson turns it on.';
COMMENT ON COLUMN events.schedule_locked IS
  'True when Anderson overrode the event time. Source sync must not replace that time.';

INSERT INTO schema_migrations (id) VALUES ('060_venue_place_schedules') ON CONFLICT (id) DO NOTHING;
