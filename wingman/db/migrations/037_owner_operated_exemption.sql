ALTER TABLE wingman_screening
  ADD COLUMN IF NOT EXISTS owner_operated boolean NOT NULL DEFAULT false;

ALTER TABLE wingman_screening DROP CONSTRAINT IF EXISTS wingman_screening_owner_operated_one;
ALTER TABLE wingman_screening ADD CONSTRAINT wingman_screening_owner_operated_one CHECK (
  owner_operated = false OR wingman_id = 'cd20ddb9-69bc-4e68-a7c8-53c250337acd'::uuid
);

ALTER TABLE wingman_screening DROP CONSTRAINT IF EXISTS wingman_screening_not_bookable;
ALTER TABLE wingman_screening ADD CONSTRAINT wingman_screening_not_bookable CHECK (
  bookable = false
  OR (
    identity_verified
    AND background_check_status = 'clear'
    AND interview_status = 'passed'
    AND training_status = 'passed'
    AND agreement_signed
    AND admin_approved
  )
  OR owner_operated = true
);
