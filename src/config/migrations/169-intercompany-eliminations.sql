CREATE TABLE accounting_intercompany_eliminations (
  id uuid PRIMARY KEY,
  entity_id uuid NOT NULL REFERENCES legal_entities(id) ON DELETE RESTRICT,
  counterparty_entity_id uuid NOT NULL REFERENCES legal_entities(id) ON DELETE RESTRICT,
  entry_date date NOT NULL,
  reference varchar(120) NOT NULL,
  description varchar(500) NOT NULL,
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  debit_account_id uuid NOT NULL REFERENCES accounting_accounts(id),
  credit_account_id uuid NOT NULL REFERENCES accounting_accounts(id),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (entity_id <> counterparty_entity_id),
  CHECK (debit_account_id <> credit_account_id),
  UNIQUE(entity_id,reference)
);
CREATE INDEX accounting_intercompany_eliminations_period_idx ON accounting_intercompany_eliminations(entity_id,entry_date DESC);
