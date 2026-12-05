-- Door check-in stamps for the phone event desk.
-- Staff set these through the operator API. They do not change payment, price, or seats.
-- Safe to rerun. Does not update image_usage_verified or any other column.

ALTER TABLE booking_requests
  ADD COLUMN IF NOT EXISTS arrived_at timestamptz,
  ADD COLUMN IF NOT EXISTS id_shown_at timestamptz;

INSERT INTO schema_migrations (id) VALUES ('061_door_checkin') ON CONFLICT (id) DO NOTHING;
