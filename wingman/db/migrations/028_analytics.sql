-- Counts for drop-off. No passwords, cards, documents, or contact details.

CREATE TABLE IF NOT EXISTS product_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name text NOT NULL,
  visitor_id text,
  user_id uuid,
  market text,
  experience_id text,
  wingman_id text,
  booking_id text,
  source text,
  campaign text,
  amount_cents integer,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_events_name_check CHECK (event_name IN (
    'app_opened',
    'signup_started',
    'signup_completed',
    'discover_viewed',
    'experience_viewed',
    'wingman_viewed',
    'booking_started',
    'availability_selected',
    'checkout_started',
    'payment_succeeded',
    'payment_failed',
    'booking_confirmed',
    'booking_cancelled',
    'refund_issued'
  )),
  CONSTRAINT product_events_source_check CHECK (
    source IS NULL OR source IN ('instagram', 'tiktok', 'direct', 'referral', 'qr', 'campaign')
  ),
  CONSTRAINT product_events_market_check CHECK (market IS NULL OR market = 'miami')
);

CREATE UNIQUE INDEX IF NOT EXISTS product_events_dedupe_key
  ON product_events (dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS product_events_name_idx ON product_events (event_name, created_at);

CREATE TABLE IF NOT EXISTS retention_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id text NOT NULL,
  user_id uuid,
  kind text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  send_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT retention_kind_check CHECK (kind IN (
    'upcoming_reminder',
    'post_booking_followup',
    'feedback_request',
    'rebooking_cta'
  )),
  CONSTRAINT retention_status_check CHECK (status IN ('queued', 'cancelled')),
  UNIQUE (booking_id, kind)
);

ALTER TABLE product_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_events FORCE ROW LEVEL SECURITY;
ALTER TABLE retention_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_events_staff ON product_events;
CREATE POLICY product_events_staff ON product_events FOR SELECT USING (app_is_operator());

DROP POLICY IF EXISTS retention_messages_staff ON retention_messages;
CREATE POLICY retention_messages_staff ON retention_messages FOR SELECT USING (app_is_operator());

GRANT SELECT ON product_events, retention_messages TO wingman_rls;

INSERT INTO schema_migrations (id) VALUES ('028_analytics') ON CONFLICT (id) DO NOTHING;
