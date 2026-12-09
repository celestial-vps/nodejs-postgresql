ALTER TABLE accounting_settings
  ADD COLUMN IF NOT EXISTS functional_currency varchar(3) NOT NULL DEFAULT 'IDR'
  CHECK (functional_currency ~ '^[A-Z]{3}$');

ALTER TABLE accounting_journals
  ADD COLUMN IF NOT EXISTS currency_code varchar(3) NOT NULL DEFAULT 'IDR'
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(18,8) NOT NULL DEFAULT 1
  CHECK (exchange_rate > 0);

ALTER TABLE accounting_journal_lines
  ADD COLUMN IF NOT EXISTS currency_debit numeric(16,2) NOT NULL DEFAULT 0
  CHECK (currency_debit >= 0),
  ADD COLUMN IF NOT EXISTS currency_credit numeric(16,2) NOT NULL DEFAULT 0
  CHECK (currency_credit >= 0),
  ADD COLUMN IF NOT EXISTS revaluation_currency varchar(3)
  CHECK (revaluation_currency IS NULL OR revaluation_currency ~ '^[A-Z]{3}$');

UPDATE accounting_journal_lines l
SET currency_debit = l.debit, currency_credit = l.credit
WHERE currency_debit = 0 AND currency_credit = 0;

CREATE TABLE accounting_fx_rates (
  id uuid PRIMARY KEY,
  currency_code varchar(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  effective_date date NOT NULL,
  functional_units_per_unit numeric(18,8) NOT NULL CHECK (functional_units_per_unit > 0),
  source varchar(120) NOT NULL,
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (currency_code, effective_date)
);

CREATE INDEX accounting_fx_rates_effective_idx
  ON accounting_fx_rates (currency_code, effective_date DESC);

CREATE TABLE accounting_fx_revaluation_runs (
  id uuid PRIMARY KEY,
  as_of_date date NOT NULL UNIQUE,
  journal_id uuid NOT NULL UNIQUE REFERENCES accounting_journals(id) ON DELETE RESTRICT,
  exchange_rates jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
