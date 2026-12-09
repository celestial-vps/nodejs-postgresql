CREATE TABLE hr_finance_settings (
  id varchar(40) PRIMARY KEY DEFAULT 'default',
  component_accounts jsonb NOT NULL DEFAULT '{"salary":"6000","allowance":"6000","overtime":"6000","employer_contribution":"6000","employer_contribution_payable":"2100","employee_deductions":"2100","net_payable":"2000"}'::jsonb,
  allocation_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO hr_finance_settings(id) VALUES ('default') ON CONFLICT DO NOTHING;

ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS branch_code varchar(80);
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS cost_center_code varchar(80);

CREATE TABLE hr_payroll_finance_entries (
  id uuid PRIMARY KEY,
  payroll_run_id uuid NOT NULL UNIQUE REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  journal_id uuid UNIQUE REFERENCES accounting_journals(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'preview' CHECK (status IN ('preview','posted','reversed')),
  preview jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  reversal_journal_id uuid REFERENCES accounting_journals(id) ON DELETE RESTRICT,
  reversal_reason varchar(1000), reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_payroll_finance_audit (
  id uuid PRIMARY KEY, payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action varchar(40) NOT NULL,
  reason varchar(1000), snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_payroll_finance_audit_run_idx ON hr_payroll_finance_audit(payroll_run_id, created_at DESC);
CREATE TABLE hr_payroll_bank_reconciliations (
  id uuid PRIMARY KEY, payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  reference varchar(160), statement_total numeric(16,2) NOT NULL CHECK (statement_total >= 0),
  matched_total numeric(16,2) NOT NULL DEFAULT 0 CHECK (matched_total >= 0),
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','matched','exception')),
  note varchar(1000), created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_payroll_bank_reconciliation_run_idx ON hr_payroll_bank_reconciliations(payroll_run_id, created_at DESC);
CREATE TABLE hr_payroll_payment_status (
  payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed')),
  reference varchar(160), paid_at timestamptz, note varchar(500), updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(payroll_run_id, employee_id)
);
CREATE TABLE hr_payroll_close_checklists (
  id uuid PRIMARY KEY, payroll_month date NOT NULL UNIQUE,
  tasks jsonb NOT NULL DEFAULT '[]'::jsonb, status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','complete','locked')),
  locked_by uuid REFERENCES users(id) ON DELETE SET NULL, locked_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_workforce_budgets (
  id uuid PRIMARY KEY, period_start date NOT NULL, period_end date NOT NULL,
  branch_code varchar(80) NOT NULL DEFAULT 'UNASSIGNED', department varchar(100) NOT NULL DEFAULT 'UNASSIGNED',
  cost_center_code varchar(80) NOT NULL DEFAULT 'UNASSIGNED', payroll_budget numeric(16,2) NOT NULL DEFAULT 0 CHECK(payroll_budget>=0),
  headcount_budget integer NOT NULL DEFAULT 0 CHECK(headcount_budget>=0), training_budget numeric(16,2) NOT NULL DEFAULT 0 CHECK(training_budget>=0),
  recruitment_budget numeric(16,2) NOT NULL DEFAULT 0 CHECK(recruitment_budget>=0), approved boolean NOT NULL DEFAULT false,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(period_start<=period_end), UNIQUE(period_start,branch_code,department,cost_center_code)
);
CREATE INDEX hr_workforce_budgets_period_idx ON hr_workforce_budgets(period_start,branch_code,department);
