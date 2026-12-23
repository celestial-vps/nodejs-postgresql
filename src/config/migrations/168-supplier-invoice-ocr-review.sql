CREATE TABLE supplier_invoice_captures (
  id uuid PRIMARY KEY,
  supplier_name varchar(180) NOT NULL,
  invoice_number varchar(120) NOT NULL,
  invoice_date date NOT NULL,
  due_date date,
  currency char(3) NOT NULL DEFAULT 'IDR',
  subtotal numeric(16,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount numeric(16,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount numeric(16,2) NOT NULL CHECK (total_amount > 0),
  ocr_text text,
  ocr_provider varchar(40) NOT NULL DEFAULT 'manual',
  ocr_error varchar(300),
  document_name varchar(255) NOT NULL,
  document_mime varchar(80) NOT NULL,
  document_data bytea NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','rejected')),
  review_note varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date IS NULL OR due_date >= invoice_date),
  CHECK (total_amount >= subtotal + tax_amount - 0.02 AND total_amount <= subtotal + tax_amount + 0.02)
);
CREATE UNIQUE INDEX supplier_invoice_captures_supplier_invoice_unique_idx
  ON supplier_invoice_captures(lower(supplier_name),lower(invoice_number));
CREATE INDEX supplier_invoice_captures_review_idx ON supplier_invoice_captures(status,created_at DESC);
