CREATE TABLE supplier_statement_reconciliations (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  statement_reference varchar(120) NOT NULL,
  statement_date date NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'reviewed' CHECK (status IN ('reviewed', 'accepted', 'disputed')),
  line_count integer NOT NULL CHECK (line_count > 0),
  matched_count integer NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
  discrepancy_count integer NOT NULL DEFAULT 0 CHECK (discrepancy_count >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, statement_reference)
);

CREATE TABLE supplier_statement_reconciliation_lines (
  id uuid PRIMARY KEY,
  reconciliation_id uuid NOT NULL REFERENCES supplier_statement_reconciliations(id) ON DELETE CASCADE,
  invoice_reference varchar(120) NOT NULL,
  statement_amount numeric(14,2) NOT NULL CHECK (statement_amount > 0),
  open_item_id uuid REFERENCES accounting_open_items(id) ON DELETE SET NULL,
  system_amount numeric(14,2),
  variance numeric(14,2),
  result varchar(24) NOT NULL CHECK (result IN ('matched', 'amount_mismatch', 'unmatched', 'possible_duplicate')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_statement_reconciliation_lines_parent_idx
  ON supplier_statement_reconciliation_lines (reconciliation_id, result);

CREATE TABLE supplier_payment_batches (
  id uuid PRIMARY KEY,
  batch_reference varchar(120) NOT NULL UNIQUE,
  payment_date date NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reviewed', 'cancelled')),
  item_count integer NOT NULL CHECK (item_count > 0),
  gross_total numeric(14,2) NOT NULL CHECK (gross_total > 0),
  discount_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  net_total numeric(14,2) NOT NULL CHECK (net_total > 0),
  cash_available numeric(14,2),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE supplier_payment_batch_lines (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES supplier_payment_batches(id) ON DELETE CASCADE,
  open_item_id uuid NOT NULL REFERENCES accounting_open_items(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  reference varchar(120) NOT NULL,
  gross_amount numeric(14,2) NOT NULL CHECK (gross_amount > 0),
  discount_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  discount_deadline date,
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  net_amount numeric(14,2) NOT NULL CHECK (net_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, open_item_id)
);
