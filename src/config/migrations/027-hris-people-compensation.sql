CREATE TABLE hr_org_units (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(120) NOT NULL,
  parent_id uuid REFERENCES hr_org_units(id) ON DELETE SET NULL,
  manager_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_positions (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  title varchar(120) NOT NULL,
  grade varchar(40),
  description varchar(1000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_employee_assignments (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  org_unit_id uuid NOT NULL REFERENCES hr_org_units(id),
  position_id uuid NOT NULL REFERENCES hr_positions(id),
  manager_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  effective_from date NOT NULL,
  effective_to date,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_from <= effective_to)
);
CREATE INDEX hr_employee_assignments_current_idx ON hr_employee_assignments (employee_id, effective_from DESC, effective_to);

CREATE TABLE hr_expense_claims (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  category varchar(80) NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL,
  description varchar(1000) NOT NULL,
  receipt_storage_key varchar(500),
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decided_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_expense_claims_status_date_idx ON hr_expense_claims (status, expense_date DESC);
CREATE INDEX hr_expense_claims_employee_idx ON hr_expense_claims (employee_id, expense_date DESC);

CREATE TABLE hr_kpi_templates (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  department varchar(100),
  job_title varchar(120),
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'array'),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_development_plans (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  title varchar(160) NOT NULL,
  objective varchar(1000) NOT NULL,
  action varchar(2000) NOT NULL,
  due_date date,
  status varchar(20) NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
  manager_note varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_development_plans_employee_status_idx ON hr_development_plans (employee_id, status, due_date);

CREATE TABLE hr_employee_payroll_components (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  name varchar(120) NOT NULL,
  component_type varchar(20) NOT NULL CHECK (component_type IN ('earning', 'deduction')),
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  taxable boolean NOT NULL DEFAULT true,
  included_in_bpjs_base boolean NOT NULL DEFAULT false,
  effective_from date NOT NULL,
  effective_to date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_from <= effective_to)
);
CREATE INDEX hr_payroll_components_employee_period_idx
  ON hr_employee_payroll_components (employee_id, effective_from, effective_to, active);

CREATE TABLE hr_employee_payout_accounts (
  employee_id uuid PRIMARY KEY REFERENCES hr_employees(id),
  bank_name varchar(120) NOT NULL,
  account_holder varchar(160) NOT NULL,
  encrypted_account_number text NOT NULL,
  encryption_iv varchar(32) NOT NULL,
  encryption_tag varchar(32) NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
