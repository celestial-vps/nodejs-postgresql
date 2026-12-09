CREATE TABLE accounting_bank_reconciliations (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounting_accounts(id) ON DELETE RESTRICT,
  statement_reference varchar(120) NOT NULL,
  statement_date date NOT NULL,
  line_count integer NOT NULL CHECK (line_count > 0),
  matched_count integer NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
  review_count integer NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, statement_reference)
);

CREATE TABLE accounting_bank_reconciliation_lines (
  id uuid PRIMARY KEY,
  reconciliation_id uuid NOT NULL REFERENCES accounting_bank_reconciliations(id) ON DELETE CASCADE,
  transaction_date date NOT NULL,
  description varchar(300) NOT NULL,
  reference varchar(120),
  direction varchar(3) NOT NULL CHECK (direction IN ('in', 'out')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  journal_line_id uuid REFERENCES accounting_journal_lines(id) ON DELETE SET NULL,
  match_status varchar(12) NOT NULL CHECK (match_status IN ('matched', 'ambiguous', 'unmatched')),
  matched_by uuid REFERENCES users(id) ON DELETE SET NULL,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((match_status = 'matched' AND matched_at IS NOT NULL)
    OR (match_status <> 'matched' AND matched_at IS NULL)),
  UNIQUE (reconciliation_id, journal_line_id)
);

CREATE INDEX accounting_bank_reconciliations_account_date_idx
  ON accounting_bank_reconciliations (account_id, statement_date DESC);
CREATE INDEX accounting_bank_reconciliation_lines_parent_idx
  ON accounting_bank_reconciliation_lines (reconciliation_id, match_status);
