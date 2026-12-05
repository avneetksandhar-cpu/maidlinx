-- Application review records and private identity files.
-- Files themselves are not stored in the database and have no public URL.

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'wingman_application_drafts'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%application_started%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE wingman_application_drafts DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE wingman_application_drafts
  ADD CONSTRAINT wingman_application_drafts_status_check
  CHECK (status IN (
    'application_started',
    'application_submitted',
    'verification_pending',
    'under_review',
    'more_information_required',
    'approved',
    'rejected',
    'suspended'
  ));

CREATE TABLE IF NOT EXISTS wingman_application_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  admin_user_id uuid NOT NULL REFERENCES auth_users(id),
  action text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wingman_private_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('profile_photo', 'lifestyle', 'government_id', 'selfie')),
  extension text NOT NULL CHECK (extension IN ('jpg', 'png', 'webp')),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO schema_migrations (id) VALUES ('023_application_review') ON CONFLICT (id) DO NOTHING;
