-- PPh 23 withheld when paying supplier invoices (UU PPh Pasal 23).
-- The supplier invoice is settled at the gross amount; the withheld part becomes a tax liability
-- that the company pays to the state and reports in e-Bupot Unifikasi.
INSERT INTO accounting_accounts (id, code, name, type, normal_balance, system)
VALUES ('e1860000-0000-4000-8000-000000000001', '2130', 'Utang PPh 23', 'liability', 'credit', true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS accounting_tax_withholdings (
  id uuid PRIMARY KEY,
  tax_type varchar(10) NOT NULL CHECK (tax_type IN ('pph23')),
  open_item_payment_id uuid NOT NULL UNIQUE REFERENCES accounting_open_item_payments(id) ON DELETE RESTRICT,
  open_item_id uuid NOT NULL REFERENCES accounting_open_items(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  object_category varchar(20) NOT NULL CHECK (object_category IN ('services', 'rent', 'dividend', 'interest', 'royalty', 'prize')),
  object_code varchar(12),
  base_amount numeric(14,2) NOT NULL CHECK (base_amount > 0),
  rate numeric(5,2) NOT NULL CHECK (rate > 0 AND rate <= 30),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  -- Taxpayer identity at the time of withholding; later vendor edits must not change issued certificates.
  vendor_npwp varchar(16),
  vendor_nitku varchar(22),
  vendor_tax_name varchar(160) NOT NULL,
  without_tax_id boolean NOT NULL DEFAULT false,
  tax_period char(7) NOT NULL CHECK (tax_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  withheld_at date NOT NULL,
  certificate_number varchar(40),
  journal_id uuid NOT NULL REFERENCES accounting_journals(id),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS accounting_tax_withholdings_period_idx ON accounting_tax_withholdings (tax_type, tax_period, withheld_at);
CREATE INDEX IF NOT EXISTS accounting_tax_withholdings_vendor_idx ON accounting_tax_withholdings (vendor_id, tax_period);
