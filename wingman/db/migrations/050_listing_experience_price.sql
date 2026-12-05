-- Per-listing Wingman experience price (admin-editable).
-- Checkout charges this amount only — never a universal category fallback.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS experience_price_cents integer
    CHECK (experience_price_cents IS NULL OR experience_price_cents >= 1);

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS experience_currency text NOT NULL DEFAULT 'usd';

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS experience_category text
    CHECK (
      experience_category IS NULL
      OR experience_category IN ('nightclub', 'dinner', 'yacht')
    );

COMMENT ON COLUMN events.experience_price_cents IS
  'Admin-set Wingman experience price in cents. Required for confirmed checkout. No universal fallback.';
COMMENT ON COLUMN events.experience_currency IS
  'ISO currency for Stripe (lowercase), default usd.';
COMMENT ON COLUMN events.experience_category IS
  'Optional admin override of booking category: nightclub | dinner | yacht.';
