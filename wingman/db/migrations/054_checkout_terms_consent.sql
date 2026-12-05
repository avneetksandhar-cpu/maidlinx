-- Record guest Terms & Conditions consent at paid checkout (all experience categories).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text;

COMMENT ON COLUMN orders.terms_accepted_at IS
  'When the customer checked the checkout T&C / cancellation / refund / age-ID consent box.';
COMMENT ON COLUMN orders.terms_version IS
  'CHECKOUT_TERMS_VERSION string accepted with the booking (see lib/orders/terms.ts).';
