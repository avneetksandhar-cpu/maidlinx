-- Nightlife directory and operator curation. No events are invented here.

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS priority boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS directory_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS canonical_key text;

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS feature_rank integer,
  ADD COLUMN IF NOT EXISTS listing_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS demand_label text,
  ADD COLUMN IF NOT EXISTS demand_source text;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_demand_label_check;
ALTER TABLE events ADD CONSTRAINT events_demand_label_check
  CHECK (demand_label IS NULL OR demand_label IN ('hot', 'trending', 'popular', 'selling_fast'));

UPDATE venues SET priority = true, directory_active = true
WHERE lower(name) IN (
  'liv nightclub', 'liv nightclub miami', 'liv miami',
  'e11even miami', 'e11even', 'factory town'
);

UPDATE venues SET canonical_key = 'livnightclub'
WHERE id = (
  SELECT id FROM venues
  WHERE lower(name) IN ('liv nightclub miami', 'liv nightclub', 'liv miami')
  ORDER BY CASE lower(name) WHEN 'liv nightclub miami' THEN 0 WHEN 'liv nightclub' THEN 1 ELSE 2 END
  LIMIT 1
) AND canonical_key IS NULL;

UPDATE venues SET canonical_key = 'e11evenmiami'
WHERE id = (
  SELECT id FROM venues
  WHERE lower(name) IN ('e11even miami', 'e11even')
  ORDER BY CASE lower(name) WHEN 'e11even miami' THEN 0 ELSE 1 END
  LIMIT 1
) AND canonical_key IS NULL;

UPDATE venues SET canonical_key = 'factorytown'
WHERE id = (
  SELECT id FROM venues WHERE lower(name) = 'factory town' LIMIT 1
) AND canonical_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS venues_canonical_key_uidx ON venues (canonical_key) WHERE canonical_key IS NOT NULL;

INSERT INTO venues (name, area, city, neighborhood, priority, directory_active, canonical_key, slug, official_url)
SELECT name, area, 'Miami', neighborhood, true, true, canonical_key, slug, official_url
FROM (VALUES
  ('LIV Miami', 'Miami Beach', 'Miami Beach', 'livnightclub', 'liv-miami', 'https://www.livnightclub.com/miami/events/'),
  ('E11EVEN Miami', 'Downtown Miami', 'Downtown Miami', 'e11evenmiami', 'e11even-miami', 'https://www.11miami.com/events'),
  ('Club Space', 'Downtown Miami', 'Downtown Miami', 'clubspace', 'club-space', 'https://www.clubspace.com'),
  ('M2 Miami', 'Miami Beach', 'Miami Beach', 'm2miami', 'm2-miami', 'https://www.m2-miami.com'),
  ('Kiki on the River', 'Miami River', 'Miami River', 'kikiontheriver', 'kiki-on-the-river', NULL::text),
  ('Nikki Beach', 'Miami Beach', 'Miami Beach', 'nikkibeach', 'nikki-beach', NULL::text),
  ('Joia Beach', 'Miami Beach', 'Miami Beach', 'joiabeach', 'joia-beach', NULL::text),
  ('Mayami', 'Miami Beach', 'Miami Beach', 'mayami', 'mayami', NULL::text),
  ('Baoli', 'Miami Beach', 'Miami Beach', 'baoli', 'baoli', NULL::text),
  ('Gekko', 'Miami Beach', 'Miami Beach', 'gekko', 'gekko', NULL::text),
  ('Sexy Fish', 'Miami Beach', 'Miami Beach', 'sexyfish', 'sexy-fish', NULL::text),
  ('DAER', 'Brickell', 'Brickell', 'daer', 'daer', NULL::text),
  ('Factory Town', 'Miami', 'Miami', 'factorytown', 'factory-town', 'https://factorytown.com')
) AS directory(name, area, neighborhood, canonical_key, slug, official_url)
WHERE NOT EXISTS (
  SELECT 1 FROM venues existing
  WHERE existing.canonical_key = directory.canonical_key
     OR existing.slug = directory.slug
);

INSERT INTO schema_migrations (id) VALUES ('029_nightlife_directory') ON CONFLICT (id) DO NOTHING;
