ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS place_category text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS gallery jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS age_requirement text,
  ADD COLUMN IF NOT EXISTS content_status text NOT NULL DEFAULT 'NEEDS_REVIEW',
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS image_attribution text,
  ADD COLUMN IF NOT EXISTS image_rights text,
  ADD COLUMN IF NOT EXISTS content_source text NOT NULL DEFAULT 'directory_candidate';

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_place_category_check;
ALTER TABLE venues ADD CONSTRAINT venues_place_category_check
  CHECK (
    place_category IS NULL OR place_category IN (
      'nightlife', 'dining', 'rooftops', 'beach_clubs', 'yacht',
      'live_music', 'sports', 'culture', 'day', 'private'
    )
  );

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_content_status_check;
ALTER TABLE venues ADD CONSTRAINT venues_content_status_check
  CHECK (content_status IN ('VERIFIED', 'NEEDS_REVIEW', 'UNVERIFIED'));

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS reservation_status text NOT NULL DEFAULT 'NOT_RESERVABLE',
  ADD COLUMN IF NOT EXISTS lifecycle_status text NOT NULL DEFAULT 'UPCOMING';

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_reservation_status_check;
ALTER TABLE events ADD CONSTRAINT events_reservation_status_check
  CHECK (reservation_status IN ('NOT_RESERVABLE', 'REQUEST_ONLY', 'RESERVABLE'));

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_lifecycle_status_check;
ALTER TABLE events ADD CONSTRAINT events_lifecycle_status_check
  CHECK (lifecycle_status IN ('UPCOMING', 'LIVE', 'EXPIRED', 'CANCELLED', 'NEEDS_REVIEW'));

UPDATE events
SET lifecycle_status = CASE
  WHEN discovery_status = 'cancelled' OR booking_status = 'CANCELLED' OR cancelled_at IS NOT NULL THEN 'CANCELLED'
  WHEN discovery_status = 'expired' OR COALESCE(ends_at, starts_at) + interval '6 hours' < now() THEN 'EXPIRED'
  WHEN import_status IS DISTINCT FROM 'approved' THEN 'NEEDS_REVIEW'
  WHEN starts_at <= now() AND COALESCE(ends_at, starts_at) + interval '6 hours' >= now() THEN 'LIVE'
  ELSE 'UPCOMING'
END
WHERE true;

UPDATE venues SET place_category = 'nightlife', canonical_key = COALESCE(canonical_key, 'clubspace')
WHERE lower(name) = 'club space' AND place_category IS NULL;

UPDATE venues SET place_category = 'nightlife', canonical_key = COALESCE(canonical_key, 'm2miami')
WHERE lower(name) IN ('m2 miami', 'm2') AND place_category IS NULL;

UPDATE venues SET place_category = 'nightlife'
WHERE canonical_key IN (
  'livnightclub', 'e11evenmiami', 'clubspace', 'm2miami', 'kikiontheriver',
  'mayami', 'gekko', 'daer', 'factorytown'
) AND place_category IS NULL;

UPDATE venues SET place_category = 'beach_clubs'
WHERE canonical_key IN ('nikkibeach', 'joiabeach') AND place_category IS NULL;

UPDATE venues SET place_category = 'dining'
WHERE canonical_key IN ('baoli', 'sexyfish') AND place_category IS NULL;

UPDATE venues
SET content_status = 'NEEDS_REVIEW',
    content_source = 'directory_candidate',
    last_checked_at = COALESCE(last_checked_at, now())
WHERE place_category IS NOT NULL
  AND content_status IS DISTINCT FROM 'VERIFIED';

INSERT INTO venues (
  name, area, city, neighborhood, timezone, priority, directory_active,
  canonical_key, slug, official_url, place_category, content_status, content_source, source_kind
)
SELECT name, area, 'Miami', neighborhood, 'America/New_York', false, true,
       canonical_key, slug, NULL::text, place_category, 'NEEDS_REVIEW', 'directory_candidate', 'discovery'
FROM (VALUES
  ('Komodo Miami', 'Brickell', 'Brickell', 'komodomiami', 'komodo-miami', 'dining'),
  ('MILA', 'Miami Beach', 'Miami Beach', 'milamiami', 'mila', 'dining'),
  ('Delilah Miami', 'Miami Beach', 'Miami Beach', 'delilahmiami', 'delilah-miami', 'dining'),
  ('Marion Miami', 'Miami Beach', 'Miami Beach', 'marionmiami', 'marion-miami', 'dining'),
  ('Giselle Miami', 'Miami Beach', 'Miami Beach', 'gisellemiami', 'giselle-miami', 'dining'),
  ('Seaspice', 'Miami River', 'Miami River', 'seaspice', 'seaspice', 'dining'),
  ('Sugar', 'Brickell', 'Brickell', 'sugarmiami', 'sugar', 'rooftops'),
  ('Rosa Sky', 'Brickell', 'Brickell', 'rosasky', 'rosa-sky', 'rooftops'),
  ('Watr at the 1 Rooftop', 'Miami Beach', 'Miami Beach', 'watr', 'watr', 'rooftops'),
  ('Miami Beach Marina', 'Miami Beach', 'Miami Beach', 'miamibeachmarina', 'miami-beach-marina', 'yacht')
) AS directory(name, area, neighborhood, canonical_key, slug, place_category)
WHERE NOT EXISTS (
  SELECT 1 FROM venues existing
  WHERE existing.canonical_key = directory.canonical_key
     OR existing.slug = directory.slug
);
