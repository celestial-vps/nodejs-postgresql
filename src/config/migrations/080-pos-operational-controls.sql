CREATE TABLE pos_cash_funds (
  id uuid PRIMARY KEY,
  branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT,
  code varchar(40) NOT NULL,
  name varchar(120) NOT NULL,
  fixed_float numeric(14,2) NOT NULL CHECK (fixed_float >= 0),
  balance numeric(14,2) NOT NULL CHECK (balance >= 0),
  custodian_id uuid REFERENCES users(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, code)
);

CREATE TABLE pos_cash_fund_transactions (
  id uuid PRIMARY KEY,
  fund_id uuid NOT NULL REFERENCES pos_cash_funds(id) ON DELETE RESTRICT,
  transaction_type varchar(12) NOT NULL CHECK (transaction_type IN ('expense', 'replenish')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference varchar(120) NOT NULL,
  description varchar(500) NOT NULL,
  receipt_reference varchar(240),
  balance_after numeric(14,2) NOT NULL CHECK (balance_after >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fund_id, reference)
);
CREATE INDEX pos_cash_fund_transactions_history_idx
  ON pos_cash_fund_transactions (fund_id, created_at DESC);

CREATE TABLE pos_cash_handoffs (
  id uuid PRIMARY KEY,
  from_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  safe_reference varchar(120),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected')),
  note varchar(500),
  decision_note varchar(500),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_user_id IS NOT NULL OR safe_reference IS NOT NULL),
  CHECK ((status = 'pending' AND decided_at IS NULL) OR
         (status <> 'pending' AND decided_at IS NOT NULL))
);
CREATE INDEX pos_cash_handoffs_status_created_idx
  ON pos_cash_handoffs (status, created_at DESC);

CREATE TABLE pos_bank_statement_imports (
  id uuid PRIMARY KEY,
  account_label varchar(120) NOT NULL,
  statement_reference varchar(120) NOT NULL,
  statement_hash char(64) NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  matched_count integer NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
  unmatched_count integer NOT NULL DEFAULT 0 CHECK (unmatched_count >= 0),
  imported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_label, statement_reference),
  UNIQUE (account_label, statement_hash)
);

CREATE TABLE pos_bank_statement_rows (
  id uuid PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES pos_bank_statement_imports(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number > 0),
  transaction_date date NOT NULL,
  reference varchar(160) NOT NULL,
  description varchar(500),
  direction varchar(6) NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  match_type varchar(20) NOT NULL
    CHECK (match_type IN ('sale', 'refund', 'receivable', 'payable', 'unmatched', 'amount_mismatch', 'ambiguous')),
  matched_id uuid,
  expected_amount numeric(14,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (import_id, row_number)
);
CREATE INDEX pos_bank_statement_rows_match_idx
  ON pos_bank_statement_rows (match_type, reference);

CREATE TABLE fulfillment_pickup_slots (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at < ends_at),
  UNIQUE (warehouse_id, starts_at, ends_at)
);
ALTER TABLE fulfillment_orders
  ADD COLUMN pickup_slot_id uuid REFERENCES fulfillment_pickup_slots(id) ON DELETE SET NULL;
CREATE INDEX fulfillment_pickup_slots_active_idx
  ON fulfillment_pickup_slots (warehouse_id, starts_at) WHERE active;
