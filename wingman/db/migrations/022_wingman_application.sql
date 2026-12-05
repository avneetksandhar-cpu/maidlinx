ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS date_of_birth date;

CREATE TABLE IF NOT EXISTS wingman_application_drafts (
  user_id uuid PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'application_started' CHECK (status IN (
    'application_started',
    'application_submitted',
    'verification_pending',
    'under_review',
    'approved',
    'rejected',
    'suspended'
  )),
  step integer NOT NULL DEFAULT 1,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  photo_status text NOT NULL DEFAULT 'pending' CHECK (photo_status IN ('pending', 'approved', 'rejected')),
  background_check_status text NOT NULL DEFAULT 'not_started' CHECK (background_check_status IN (
    'not_started',
    'consent_received',
    'processing',
    'cleared',
    'review_required',
    'failed'
  )),
  identity_status text NOT NULL DEFAULT 'pending' CHECK (identity_status IN ('pending', 'verified', 'needs_review', 'failed')),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO schema_migrations (id) VALUES ('022_wingman_application') ON CONFLICT (id) DO NOTHING;
