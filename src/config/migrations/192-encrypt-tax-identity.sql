-- NIK, NPWP and NITKU (which embeds the NPWP or NIK) become encrypted at rest (AES-256-GCM, see
-- src/utils/field-crypto.js). Expand step: columns are widened for ciphertext and get blind-index columns for
-- exact-match lookup. Existing plain values stay readable until scripts/encrypt-tax-identity.js encrypts them.
--
-- Widening varchar does not rewrite the table. The digit-format checks move to the application (tax-identity.js)
-- because ciphertext cannot be checked; the database still rejects anything that is neither digits nor ciphertext.
ALTER TABLE customers
  DROP CONSTRAINT IF EXISTS customers_npwp_format,
  DROP CONSTRAINT IF EXISTS customers_nik_format,
  DROP CONSTRAINT IF EXISTS customers_nitku_format,
  ALTER COLUMN npwp TYPE varchar(512),
  ALTER COLUMN nik TYPE varchar(512),
  ALTER COLUMN nitku TYPE varchar(512),
  ADD COLUMN IF NOT EXISTS npwp_hash varchar(64),
  ADD COLUMN IF NOT EXISTS nik_hash varchar(64);
ALTER TABLE vendors
  DROP CONSTRAINT IF EXISTS vendors_npwp_format,
  DROP CONSTRAINT IF EXISTS vendors_nik_format,
  DROP CONSTRAINT IF EXISTS vendors_nitku_format,
  ALTER COLUMN npwp TYPE varchar(512),
  ALTER COLUMN nik TYPE varchar(512),
  ALTER COLUMN nitku TYPE varchar(512),
  ADD COLUMN IF NOT EXISTS npwp_hash varchar(64),
  ADD COLUMN IF NOT EXISTS nik_hash varchar(64);

ALTER TABLE customers
  ADD CONSTRAINT customers_npwp_stored CHECK (npwp IS NULL OR npwp ~ '^[0-9]{15,16}$' OR npwp LIKE 'enc:v1.%'),
  ADD CONSTRAINT customers_nik_stored CHECK (nik IS NULL OR nik ~ '^[0-9]{16}$' OR nik LIKE 'enc:v1.%'),
  ADD CONSTRAINT customers_nitku_stored CHECK (nitku IS NULL OR nitku ~ '^[0-9]{22}$' OR nitku LIKE 'enc:v1.%');
ALTER TABLE vendors
  ADD CONSTRAINT vendors_npwp_stored CHECK (npwp IS NULL OR npwp ~ '^[0-9]{15,16}$' OR npwp LIKE 'enc:v1.%'),
  ADD CONSTRAINT vendors_nik_stored CHECK (nik IS NULL OR nik ~ '^[0-9]{16}$' OR nik LIKE 'enc:v1.%'),
  ADD CONSTRAINT vendors_nitku_stored CHECK (nitku IS NULL OR nitku ~ '^[0-9]{22}$' OR nitku LIKE 'enc:v1.%');

-- Lookups go through the blind index; the plain-value indexes would only index ciphertext.
DROP INDEX IF EXISTS customers_npwp_idx;
DROP INDEX IF EXISTS vendors_npwp_idx;
CREATE INDEX IF NOT EXISTS customers_npwp_hash_idx ON customers (npwp_hash) WHERE npwp_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS customers_nik_hash_idx ON customers (nik_hash) WHERE nik_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS vendors_npwp_hash_idx ON vendors (npwp_hash) WHERE npwp_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS vendors_nik_hash_idx ON vendors (nik_hash) WHERE nik_hash IS NOT NULL;
