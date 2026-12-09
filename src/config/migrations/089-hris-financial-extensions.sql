CREATE TABLE hr_compensation_change_requests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  old_salary numeric(14,2) NOT NULL, new_salary numeric(14,2) NOT NULL CHECK(new_salary>=0),
  old_allowance numeric(14,2) NOT NULL DEFAULT 0, new_allowance numeric(14,2) NOT NULL DEFAULT 0 CHECK(new_allowance>=0),
  effective_date date NOT NULL, reason varchar(1000) NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','applied')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL, decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(1000), decided_at timestamptz, applied_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(requested_by IS DISTINCT FROM decided_by)
);
CREATE INDEX hr_compensation_change_status_idx ON hr_compensation_change_requests(status,effective_date);
CREATE TABLE hr_compensation_history (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  old_salary numeric(14,2) NOT NULL, new_salary numeric(14,2) NOT NULL, old_allowance numeric(14,2) NOT NULL, new_allowance numeric(14,2) NOT NULL,
  effective_date date NOT NULL, reason varchar(1000) NOT NULL, approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  source_request_id uuid REFERENCES hr_compensation_change_requests(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_compensation_history_employee_idx ON hr_compensation_history(employee_id,effective_date DESC);
ALTER TABLE hr_employee_payout_accounts ADD COLUMN IF NOT EXISTS account_fingerprint varchar(64);
CREATE INDEX hr_payout_account_fingerprint_idx ON hr_employee_payout_accounts(account_fingerprint) WHERE account_fingerprint IS NOT NULL;
CREATE TABLE hr_payout_account_history (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  bank_name varchar(120) NOT NULL, account_holder varchar(160) NOT NULL, masked_number varchar(8) NOT NULL,
  fingerprint varchar(64), changed_by uuid REFERENCES users(id) ON DELETE SET NULL, change_reason varchar(500), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_payout_account_change_requests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  bank_name varchar(120) NOT NULL, account_holder varchar(160) NOT NULL, encrypted_account_number text NOT NULL,
  encryption_iv varchar(32) NOT NULL, encryption_tag varchar(32) NOT NULL, account_fingerprint varchar(64) NOT NULL,
  reason varchar(500) NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  requested_by uuid REFERENCES users(id), decided_by uuid REFERENCES users(id), decision_note varchar(500), decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(requested_by IS DISTINCT FROM decided_by)
);
CREATE UNIQUE INDEX hr_payout_change_pending_employee_idx ON hr_payout_account_change_requests(employee_id) WHERE status='pending';
CREATE TABLE hr_payroll_corrections (
  id uuid PRIMARY KEY, payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  description varchar(500) NOT NULL, lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array'), reason varchar(1000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','posted')),
  journal_id uuid REFERENCES accounting_journals(id) ON DELETE RESTRICT, requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL, decision_note varchar(1000), decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(requested_by IS DISTINCT FROM decided_by)
);
CREATE TABLE hr_payroll_liability_settlements (
  id uuid PRIMARY KEY, payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE RESTRICT,
  liability_type varchar(40) NOT NULL CHECK(liability_type IN ('net_pay','pph21','bpjs_employee','bpjs_employer','other_deduction')),
  amount numeric(16,2) NOT NULL CHECK(amount>=0), settled_amount numeric(16,2) NOT NULL DEFAULT 0 CHECK(settled_amount>=0 AND settled_amount<=amount),
  due_date date, reference varchar(160), status varchar(20) NOT NULL DEFAULT 'open' CHECK(status IN ('open','partial','settled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX hr_payroll_liability_run_type_idx ON hr_payroll_liability_settlements(payroll_run_id,liability_type);
CREATE TABLE hr_payroll_payment_events (
  id uuid PRIMARY KEY, payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id), employee_id uuid NOT NULL REFERENCES hr_employees(id),
  previous_status varchar(20), status varchar(20) NOT NULL, reference varchar(160), note varchar(500), changed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_expense_policies (
  id uuid PRIMARY KEY, category varchar(80) NOT NULL, department varchar(100), job_title varchar(120), max_amount numeric(14,2) NOT NULL CHECK(max_amount>=0),
  monthly_limit numeric(14,2), requires_receipt boolean NOT NULL DEFAULT true, effective_from date NOT NULL, effective_to date,
  expense_account_code varchar(20), active boolean NOT NULL DEFAULT true, created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_expense_approval_tiers (
  id uuid PRIMARY KEY, min_amount numeric(14,2) NOT NULL DEFAULT 0, max_amount numeric(14,2), approver_role varchar(50) NOT NULL,
  step smallint NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(max_amount IS NULL OR max_amount>=min_amount)
);
ALTER TABLE hr_expense_claims ADD COLUMN IF NOT EXISTS branch_code varchar(80);
ALTER TABLE hr_expense_claims ADD COLUMN IF NOT EXISTS cost_center_code varchar(80);
ALTER TABLE hr_expense_claims ADD COLUMN IF NOT EXISTS project_code varchar(80);
ALTER TABLE hr_expense_claims ADD COLUMN IF NOT EXISTS duplicate_fingerprint varchar(64);
ALTER TABLE hr_expense_claims ADD COLUMN IF NOT EXISTS payment_reference varchar(160);
CREATE INDEX hr_expense_claim_fingerprint_idx ON hr_expense_claims(employee_id,duplicate_fingerprint) WHERE duplicate_fingerprint IS NOT NULL;
CREATE TABLE hr_travel_advances (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id), purpose varchar(500) NOT NULL,
  destination varchar(160) NOT NULL, start_date date NOT NULL, end_date date NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0),
  accounted_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(accounted_amount>=0), returned_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(returned_amount>=0),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','paid','accounting','settled','rejected')),
  approved_by uuid REFERENCES users(id), paid_at timestamptz, notes varchar(1000), created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(start_date<=end_date)
);
CREATE TABLE hr_employee_loans (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id), principal numeric(14,2) NOT NULL CHECK(principal>0),
  balance numeric(14,2) NOT NULL CHECK(balance>=0), installment_amount numeric(14,2) NOT NULL CHECK(installment_amount>0),
  start_month date NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','paid','cancelled')),
  approved_by uuid REFERENCES users(id), created_by uuid REFERENCES users(id), reason varchar(500) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_loan_payments (
  id uuid PRIMARY KEY, loan_id uuid NOT NULL REFERENCES hr_employee_loans(id), payroll_run_id uuid REFERENCES hr_payroll_runs(id),
  amount numeric(14,2) NOT NULL CHECK(amount>=0), paid_at timestamptz NOT NULL DEFAULT now(), UNIQUE(loan_id,payroll_run_id)
);
CREATE TABLE hr_benefit_plans (
  id uuid PRIMARY KEY, code varchar(50) NOT NULL UNIQUE, name varchar(120) NOT NULL, category varchar(40) NOT NULL,
  eligibility jsonb NOT NULL DEFAULT '{}'::jsonb, employer_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK(employer_cost>=0), employee_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK(employee_cost>=0),
  active boolean NOT NULL DEFAULT true, created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_benefits (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id), benefit_plan_id uuid NOT NULL REFERENCES hr_benefit_plans(id),
  dependent_count smallint NOT NULL DEFAULT 0 CHECK(dependent_count>=0), effective_from date NOT NULL, effective_to date,
  status varchar(20) NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','ended')), metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_benefit_invoices (
  id uuid PRIMARY KEY, benefit_plan_id uuid NOT NULL REFERENCES hr_benefit_plans(id), period_start date NOT NULL, period_end date NOT NULL,
  vendor_reference varchar(160) NOT NULL, expected_amount numeric(16,2) NOT NULL CHECK(expected_amount>=0), billed_amount numeric(16,2) NOT NULL CHECK(billed_amount>=0),
  status varchar(20) NOT NULL CHECK(status IN ('matched','exception')), paid boolean NOT NULL DEFAULT false,
  paid_reference varchar(160), created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(benefit_plan_id,vendor_reference), CHECK(period_start<=period_end)
);
CREATE TABLE hr_employee_credentials (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id), credential_type varchar(80) NOT NULL,
  credential_name varchar(160) NOT NULL, reference varchar(120), issued_at date, expires_at date, document_id uuid REFERENCES hr_employee_documents(id) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'active', created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employee_credentials_expiry_idx ON hr_employee_credentials(expires_at) WHERE status='active';
CREATE TABLE hr_payroll_period_reopen_requests (
  id uuid PRIMARY KEY, payroll_month date NOT NULL, reason varchar(1000) NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  requested_by uuid REFERENCES users(id), decided_by uuid REFERENCES users(id), decision_note varchar(1000), decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), CHECK(requested_by IS DISTINCT FROM decided_by)
);
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS termination_date date;
ALTER TABLE hr_job_openings ADD COLUMN IF NOT EXISTS approved_budget numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_job_openings ADD COLUMN IF NOT EXISTS actual_cost numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_candidates ADD COLUMN IF NOT EXISTS hired_at timestamptz;
ALTER TABLE hr_training_programs ADD COLUMN IF NOT EXISTS budget_amount numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_training_programs ADD COLUMN IF NOT EXISTS actual_cost numeric(14,2) NOT NULL DEFAULT 0;
CREATE TABLE hr_expense_approval_steps (
  id uuid PRIMARY KEY, claim_id uuid NOT NULL REFERENCES hr_expense_claims(id) ON DELETE CASCADE,
  step smallint NOT NULL, approver_id uuid REFERENCES users(id), decision varchar(20) NOT NULL CHECK(decision IN ('approved','rejected')),
  note varchar(500), decided_at timestamptz NOT NULL DEFAULT now(), UNIQUE(claim_id,step)
);
CREATE TABLE hr_payroll_bank_reconciliation_lines (
  id uuid PRIMARY KEY, reconciliation_id uuid NOT NULL REFERENCES hr_payroll_bank_reconciliations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT, expected_amount numeric(14,2) NOT NULL CHECK(expected_amount>=0),
  statement_amount numeric(14,2) NOT NULL CHECK(statement_amount>=0), reference varchar(160),
  status varchar(20) NOT NULL CHECK(status IN ('matched','exception')), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(reconciliation_id,employee_id)
);
CREATE TABLE hr_travel_policies (
  id uuid PRIMARY KEY, role_code varchar(50), destination_region varchar(80), daily_limit numeric(14,2) NOT NULL CHECK(daily_limit>=0),
  requires_receipts boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true, effective_from date NOT NULL, effective_to date,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_tax_documents (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id), document_type varchar(60) NOT NULL,
  document_number varchar(80), document_date date, expires_at date, storage_key varchar(500), status varchar(20) NOT NULL DEFAULT 'active',
  uploaded_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employee_tax_documents_expiry_idx ON hr_employee_tax_documents(expires_at) WHERE status='active';
