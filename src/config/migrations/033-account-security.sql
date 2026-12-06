ALTER TABLE users
  ADD COLUMN mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_secret_encrypted text,
  ADD COLUMN mfa_last_counter bigint,
  ADD COLUMN auth_version integer NOT NULL DEFAULT 0;
