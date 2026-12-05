ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS phone text;

INSERT INTO schema_migrations (id) VALUES ('020_profile_phone') ON CONFLICT (id) DO NOTHING;
