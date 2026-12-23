-- Register of creditable input VAT invoices (faktur pajak masukan) for the monthly VAT return (SPT Masa PPN).
-- Input VAT may be credited in the invoice month or at most three tax periods later (UU PPN Pasal 9 ayat 9a).
-- Vendor identity is a snapshot at registration time.
CREATE TABLE IF NOT EXISTS vat_input_invoices (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  tax_invoice_number varchar(17) NOT NULL CHECK (tax_invoice_number ~ '^[0-9]{16,17}$'),
  tax_invoice_date date NOT NULL,
  dpp numeric(16,2) NOT NULL CHECK (dpp > 0),
  vat_amount numeric(16,2) NOT NULL CHECK (vat_amount > 0),
  credit_period char(7) NOT NULL CHECK (credit_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  vendor_npwp varchar(16) NOT NULL,
  vendor_name varchar(160) NOT NULL,
  reference varchar(120),
  status varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  void_reason varchar(300),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'active' OR void_reason IS NOT NULL)
);
-- A tax invoice can be credited only once.
CREATE UNIQUE INDEX IF NOT EXISTS vat_input_invoices_active_number_idx
  ON vat_input_invoices (tax_invoice_number) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS vat_input_invoices_period_idx ON vat_input_invoices (credit_period, status);
