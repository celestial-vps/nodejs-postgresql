CREATE TABLE accounting_recurring_journals (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  description varchar(500) NOT NULL,
  start_date date NOT NULL,
  end_date date,
  day_of_month smallint NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 2 AND 100),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX accounting_recurring_journals_due_idx
  ON accounting_recurring_journals (active, start_date, end_date);

CREATE TABLE accounting_recurring_journal_runs (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES accounting_recurring_journals(id) ON DELETE CASCADE,
  period_date date NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed')),
  journal_id uuid REFERENCES accounting_journals(id) ON DELETE SET NULL,
  error_message varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, period_date)
);

CREATE INDEX accounting_recurring_journal_runs_template_idx
  ON accounting_recurring_journal_runs (template_id, period_date DESC);

CREATE UNIQUE INDEX accounting_journals_recurring_source_idx
  ON accounting_journals (source_id)
  WHERE source_type = 'recurring_journal' AND source_id IS NOT NULL;
