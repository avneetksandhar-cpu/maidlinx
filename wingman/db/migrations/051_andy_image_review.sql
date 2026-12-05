-- Andy official venue import: image review flags + import audit log.
-- Never auto-approves photos. Never invents image URLs.

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS image_review_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS andy_key text,
  ADD COLUMN IF NOT EXISTS admin_flags jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS image_review_required boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS venues_andy_key_uidx
  ON venues (andy_key)
  WHERE andy_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS andy_venue_import_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  andy_key text NOT NULL,
  venue_id uuid REFERENCES venues(id) ON DELETE SET NULL,
  event_id uuid REFERENCES events(id) ON DELETE SET NULL,
  status text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS andy_venue_import_log_created_idx
  ON andy_venue_import_log (created_at DESC);

INSERT INTO schema_migrations (id) VALUES ('051_andy_image_review') ON CONFLICT (id) DO NOTHING;
