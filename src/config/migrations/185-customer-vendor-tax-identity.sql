-- Taxpayer identity of customers and vendors, needed for e-Faktur / Coretax and PPh withholding.
-- Numbers are stored as digits only; NIK is personal data and is cleared on privacy erasure.
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS npwp varchar(16),
  ADD COLUMN IF NOT EXISTS nik varchar(16),
  ADD COLUMN IF NOT EXISTS nitku varchar(22),
  ADD COLUMN IF NOT EXISTS tax_name varchar(160),
  ADD COLUMN IF NOT EXISTS tax_address varchar(500),
  ADD COLUMN IF NOT EXISTS is_pkp boolean NOT NULL DEFAULT false;

ALTER TABLE vendors
  ADD COLUMN IF NOT EXISTS npwp varchar(16),
  ADD COLUMN IF NOT EXISTS nik varchar(16),
  ADD COLUMN IF NOT EXISTS nitku varchar(22),
  ADD COLUMN IF NOT EXISTS tax_name varchar(160),
  ADD COLUMN IF NOT EXISTS tax_address varchar(500),
  ADD COLUMN IF NOT EXISTS is_pkp boolean NOT NULL DEFAULT false;

ALTER TABLE customers
  ADD CONSTRAINT customers_npwp_format CHECK (npwp IS NULL OR npwp ~ '^[0-9]{15,16}$'),
  ADD CONSTRAINT customers_nik_format CHECK (nik IS NULL OR nik ~ '^[0-9]{16}$'),
  ADD CONSTRAINT customers_nitku_format CHECK (nitku IS NULL OR nitku ~ '^[0-9]{22}$');
ALTER TABLE vendors
  ADD CONSTRAINT vendors_npwp_format CHECK (npwp IS NULL OR npwp ~ '^[0-9]{15,16}$'),
  ADD CONSTRAINT vendors_nik_format CHECK (nik IS NULL OR nik ~ '^[0-9]{16}$'),
  ADD CONSTRAINT vendors_nitku_format CHECK (nitku IS NULL OR nitku ~ '^[0-9]{22}$');

-- Lookup by tax number (e.g. matching an e-Faktur upload). Not unique: one NPWP can have several branches.
CREATE INDEX IF NOT EXISTS customers_npwp_idx ON customers (npwp) WHERE npwp IS NOT NULL;
CREATE INDEX IF NOT EXISTS vendors_npwp_idx ON vendors (npwp) WHERE npwp IS NOT NULL;
