-- Identity status only. Do not store ID images, selfies, or document numbers.

CREATE TABLE IF NOT EXISTS identity_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  user_type text NOT NULL CHECK (user_type IN ('customer', 'wingman')),
  provider text NOT NULL DEFAULT 'stripe',
  provider_verification_id text,
  identity_status text NOT NULL DEFAULT 'pending' CHECK (
    identity_status IN ('pending', 'processing', 'verified', 'failed', 'requires_input')
  ),
  age_verified boolean NOT NULL DEFAULT false,
  phone_verified boolean NOT NULL DEFAULT false,
  identity_fingerprint text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, user_type)
);

CREATE UNIQUE INDEX IF NOT EXISTS identity_verifications_provider_id
  ON identity_verifications (provider_verification_id)
  WHERE provider_verification_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS wingman_screening (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wingman_id uuid NOT NULL UNIQUE REFERENCES wingmen(id) ON DELETE CASCADE,
  identity_verified boolean NOT NULL DEFAULT false,
  background_check_status text NOT NULL DEFAULT 'not_started',
  interview_status text NOT NULL DEFAULT 'not_started',
  training_status text NOT NULL DEFAULT 'not_started',
  agreement_signed boolean NOT NULL DEFAULT false,
  admin_approved boolean NOT NULL DEFAULT false,
  bookable boolean NOT NULL DEFAULT false,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wingman_screening_not_bookable CHECK (bookable = false OR (
    identity_verified
    AND background_check_status = 'clear'
    AND interview_status = 'passed'
    AND training_status = 'passed'
    AND agreement_signed
    AND admin_approved
  ))
);
