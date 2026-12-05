-- Itemized checkout T&C acceptance audit (per-item version ids + timestamps).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS terms_consent jsonb;

COMMENT ON COLUMN orders.terms_consent IS
  'Itemized checkout consent: packageVersion, acceptedAt, and items[{key,versionId,accepted,acceptedAt}].';
