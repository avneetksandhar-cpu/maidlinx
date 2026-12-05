-- Andy PDF pricing: Nightclub $500 per person · Dinner $450 per booking (flat, max 2 guests) ·
-- Yacht $400 per person. Admin-editable in experience_catalog; server enforces at checkout.

ALTER TABLE experience_catalog
  ADD COLUMN IF NOT EXISTS price_type text NOT NULL DEFAULT 'per_person'
    CHECK (price_type IN ('per_person', 'per_booking'));

UPDATE experience_catalog
   SET price_type = 'per_booking', price_cents = 45000, max_guests = 2, updated_at = now()
 WHERE slug = 'dinner';

UPDATE experience_catalog
   SET price_type = 'per_person', price_cents = 50000, updated_at = now()
 WHERE slug = 'nightclub';

UPDATE experience_catalog
   SET price_type = 'per_person', price_cents = 40000, updated_at = now()
 WHERE slug = 'yacht';

COMMENT ON COLUMN experience_catalog.price_type IS
  'per_person = price_cents x guests; per_booking = flat price_cents per booking (dinner, max 2 guests).';

INSERT INTO schema_migrations (id) VALUES ('052_experience_price_type') ON CONFLICT (id) DO NOTHING;
