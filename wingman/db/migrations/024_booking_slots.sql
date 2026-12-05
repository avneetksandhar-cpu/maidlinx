-- One active hold or paid booking per Wingman and start time.
-- Application approval does not create a slot.

CREATE TABLE IF NOT EXISTS wingman_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wingman_id uuid NOT NULL REFERENCES wingmen(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute integer NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
  end_minute integer NOT NULL CHECK (end_minute > start_minute AND end_minute <= 1440),
  UNIQUE (wingman_id, weekday)
);

CREATE TABLE IF NOT EXISTS wingman_blackouts (
  wingman_id uuid NOT NULL REFERENCES wingmen(id) ON DELETE CASCADE,
  blackout_date date NOT NULL,
  PRIMARY KEY (wingman_id, blackout_date)
);

CREATE TABLE IF NOT EXISTS booking_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES booking_requests(id) ON DELETE CASCADE,
  wingman_id uuid NOT NULL REFERENCES wingmen(id),
  slot_start timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN (
    'draft', 'held', 'payment_pending', 'confirmed', 'paid', 'completed',
    'cancelled_customer', 'cancelled_wingman', 'cancelled_admin',
    'refunded', 'partially_refunded', 'failed', 'expired'
  )),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_slots_one_active
  ON booking_slots (wingman_id, slot_start)
  WHERE status IN ('held', 'payment_pending', 'confirmed', 'paid');

CREATE TABLE IF NOT EXISTS stripe_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES booking_requests(id) ON DELETE CASCADE,
  stripe_refund_id text UNIQUE,
  amount_cents integer NOT NULL CHECK (amount_cents >= 1),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS booking_admin_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES booking_requests(id) ON DELETE CASCADE,
  admin_user_id uuid NOT NULL REFERENCES auth_users(id),
  action text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE wingman_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE wingman_blackouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE stripe_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_admin_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wingman_availability_own ON wingman_availability;
CREATE POLICY wingman_availability_own ON wingman_availability FOR ALL
  USING (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM wingmen w WHERE w.id = wingman_id AND w.user_id = app_user_id())
  )
  WITH CHECK (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM wingmen w WHERE w.id = wingman_id AND w.user_id = app_user_id())
  );

DROP POLICY IF EXISTS wingman_blackouts_own ON wingman_blackouts;
CREATE POLICY wingman_blackouts_own ON wingman_blackouts FOR ALL
  USING (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM wingmen w WHERE w.id = wingman_id AND w.user_id = app_user_id())
  )
  WITH CHECK (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM wingmen w WHERE w.id = wingman_id AND w.user_id = app_user_id())
  );

DROP POLICY IF EXISTS booking_slots_access ON booking_slots;
CREATE POLICY booking_slots_access ON booking_slots FOR SELECT
  USING (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
    OR EXISTS (SELECT 1 FROM wingmen w WHERE w.id = wingman_id AND w.user_id = app_user_id())
  );
DROP POLICY IF EXISTS booking_slots_write ON booking_slots;
CREATE POLICY booking_slots_write ON booking_slots FOR INSERT
  WITH CHECK (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
  );
DROP POLICY IF EXISTS booking_slots_update ON booking_slots;
CREATE POLICY booking_slots_update ON booking_slots FOR UPDATE
  USING (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
  )
  WITH CHECK (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
  );

DROP POLICY IF EXISTS stripe_refunds_read ON stripe_refunds;
CREATE POLICY stripe_refunds_read ON stripe_refunds FOR SELECT
  USING (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
  );
DROP POLICY IF EXISTS stripe_refunds_write ON stripe_refunds;
CREATE POLICY stripe_refunds_write ON stripe_refunds FOR INSERT
  WITH CHECK (
    app_is_operator()
    OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.id = request_id AND r.customer_id = app_user_id())
  );

DROP POLICY IF EXISTS booking_admin_actions_read ON booking_admin_actions;
CREATE POLICY booking_admin_actions_read ON booking_admin_actions FOR SELECT
  USING (app_is_operator());
DROP POLICY IF EXISTS booking_admin_actions_write ON booking_admin_actions;
CREATE POLICY booking_admin_actions_write ON booking_admin_actions FOR INSERT
  WITH CHECK (app_is_operator() AND admin_user_id = app_user_id());

CREATE OR REPLACE FUNCTION booking_payment_status_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('paid', 'confirmed')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
     AND COALESCE(current_setting('app.role', true), '') NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'payment confirmation is server only';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS booking_requests_payment_guard ON booking_requests;
CREATE TRIGGER booking_requests_payment_guard
  BEFORE INSERT OR UPDATE OF status ON booking_requests
  FOR EACH ROW EXECUTE FUNCTION booking_payment_status_guard();

DROP TRIGGER IF EXISTS booking_slots_payment_guard ON booking_slots;
CREATE TRIGGER booking_slots_payment_guard
  BEFORE INSERT OR UPDATE OF status ON booking_slots
  FOR EACH ROW EXECUTE FUNCTION booking_payment_status_guard();

INSERT INTO schema_migrations (id) VALUES ('024_booking_slots') ON CONFLICT (id) DO NOTHING;
