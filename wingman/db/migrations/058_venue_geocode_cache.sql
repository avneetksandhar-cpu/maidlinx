-- Cache for server geocoding. Verified rows may be copied onto venues.latitude/longitude.
-- Ambiguous and failed rows stay unpinned. No coordinates are invented here.

CREATE TABLE IF NOT EXISTS venue_geocode_cache (
  venue_id uuid PRIMARY KEY,
  address_norm text NOT NULL,
  status text NOT NULL,
  latitude double precision,
  longitude double precision,
  checked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT venue_geocode_cache_status_check CHECK (status IN ('verified', 'ambiguous', 'failed'))
);

INSERT INTO schema_migrations (id) VALUES ('058_venue_geocode_cache') ON CONFLICT (id) DO NOTHING;
