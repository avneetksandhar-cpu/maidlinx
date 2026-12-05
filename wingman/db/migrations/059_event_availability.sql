-- Bookable dates and times for an existing event. Null = keep the single starts_at.
-- Does not add a second event model and does not change prices.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS availability jsonb;

COMMENT ON COLUMN events.availability IS
  'Admin schedule {bookingEnabled, slots:[{id,date,time,capacity,enabled}]}. Miami wall times. Null uses events.starts_at.';

INSERT INTO schema_migrations (id) VALUES ('059_event_availability') ON CONFLICT (id) DO NOTHING;
