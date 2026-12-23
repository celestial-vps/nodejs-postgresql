ALTER TABLE hr_candidates
  ADD COLUMN IF NOT EXISTS public_application_reference varchar(40),
  ADD COLUMN IF NOT EXISTS application_token_hash varchar(64),
  ADD COLUMN IF NOT EXISTS privacy_consent_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS hr_candidates_public_reference_idx
  ON hr_candidates(public_application_reference)
  WHERE public_application_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hr_candidates_application_token_hash_idx
  ON hr_candidates(application_token_hash)
  WHERE application_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS hr_candidates_public_email_opening_idx
  ON hr_candidates(opening_id, lower(email))
  WHERE application_token_hash IS NOT NULL;
