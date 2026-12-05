ALTER TABLE payments ADD COLUMN IF NOT EXISTS connect_transfer_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS connect_transfer_cents integer;
