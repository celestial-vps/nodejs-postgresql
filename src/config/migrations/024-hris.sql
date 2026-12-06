CREATE TABLE hr_employees (
  id uuid PRIMARY KEY,
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  employee_code varchar(40) NOT NULL UNIQUE,
  full_name varchar(160) NOT NULL,
  email varchar(254),
  phone varchar(30),
  department varchar(100) NOT NULL,
  job_title varchar(120) NOT NULL,
  employment_type varchar(20) NOT NULL DEFAULT 'permanent'
    CHECK (employment_type IN ('permanent', 'contract', 'part_time', 'intern')),
  hire_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'terminated')),
  monthly_base_salary numeric(14,2) NOT NULL DEFAULT 0 CHECK (monthly_base_salary >= 0),
  monthly_fixed_allowance numeric(14,2) NOT NULL DEFAULT 0 CHECK (monthly_fixed_allowance >= 0),
  tax_status varchar(3) NOT NULL DEFAULT 'TK0'
    CHECK (tax_status IN ('TK0', 'TK1', 'TK2', 'TK3', 'K0', 'K1', 'K2', 'K3')),
  bpjs_health_member boolean NOT NULL DEFAULT true,
  bpjs_employment_member boolean NOT NULL DEFAULT true,
  bpjs_work_risk_class smallint NOT NULL DEFAULT 1 CHECK (bpjs_work_risk_class BETWEEN 1 AND 5),
  annual_leave_days numeric(5,2) NOT NULL DEFAULT 12 CHECK (annual_leave_days >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employees_status_name_idx ON hr_employees (status, full_name);

CREATE TABLE hr_shift_templates (
  id uuid PRIMARY KEY,
  name varchar(100) NOT NULL UNIQUE,
  start_time time NOT NULL,
  end_time time NOT NULL,
  break_minutes smallint NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 720),
  grace_minutes smallint NOT NULL DEFAULT 0 CHECK (grace_minutes BETWEEN 0 AND 240),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_shift_assignments (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  shift_id uuid NOT NULL REFERENCES hr_shift_templates(id),
  work_date date NOT NULL,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notes varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, work_date)
);
CREATE INDEX hr_shift_assignments_date_idx ON hr_shift_assignments (work_date, employee_id);

CREATE TABLE hr_attendance_records (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  attendance_date date NOT NULL,
  shift_assignment_id uuid REFERENCES hr_shift_assignments(id) ON DELETE SET NULL,
  check_in_at timestamptz,
  check_out_at timestamptz,
  status varchar(20) NOT NULL DEFAULT 'present'
    CHECK (status IN ('present', 'late', 'absent', 'leave', 'off')),
  source varchar(20) NOT NULL DEFAULT 'self_service'
    CHECK (source IN ('self_service', 'admin', 'import')),
  correction_note varchar(500),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, attendance_date),
  CHECK (check_out_at IS NULL OR check_in_at IS NOT NULL),
  CHECK (check_out_at IS NULL OR check_out_at >= check_in_at)
);
CREATE INDEX hr_attendance_date_idx ON hr_attendance_records (attendance_date, status);

CREATE TABLE hr_leave_policies (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  annual_quota_days numeric(5,2) NOT NULL DEFAULT 0 CHECK (annual_quota_days >= 0),
  paid boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO hr_leave_policies (id, code, name, annual_quota_days, paid)
VALUES (gen_random_uuid(), 'ANNUAL', 'Cuti Tahunan', 12, true);

CREATE TABLE hr_leave_requests (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  policy_id uuid NOT NULL REFERENCES hr_leave_policies(id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  requested_days numeric(5,2) NOT NULL CHECK (requested_days > 0),
  reason varchar(1000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date)
);
CREATE INDEX hr_leave_requests_employee_idx ON hr_leave_requests (employee_id, start_date DESC);
CREATE INDEX hr_leave_requests_status_idx ON hr_leave_requests (status, created_at DESC);

CREATE TABLE hr_overtime_requests (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  work_date date NOT NULL,
  hours numeric(5,2) NOT NULL CHECK (hours > 0 AND hours <= 24),
  multiplier numeric(5,2) NOT NULL DEFAULT 1.5 CHECK (multiplier BETWEEN 1 AND 5),
  reason varchar(500) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_overtime_employee_date_idx ON hr_overtime_requests (employee_id, work_date);
CREATE INDEX hr_overtime_status_idx ON hr_overtime_requests (status, work_date);

CREATE TABLE hr_payroll_rules (
  id uuid PRIMARY KEY,
  effective_from date NOT NULL UNIQUE,
  effective_to date,
  bpjs_health_employee_rate numeric(7,6) NOT NULL CHECK (bpjs_health_employee_rate BETWEEN 0 AND 1),
  bpjs_health_employer_rate numeric(7,6) NOT NULL CHECK (bpjs_health_employer_rate BETWEEN 0 AND 1),
  bpjs_health_wage_cap numeric(14,2) NOT NULL CHECK (bpjs_health_wage_cap >= 0),
  bpjs_jht_employee_rate numeric(7,6) NOT NULL CHECK (bpjs_jht_employee_rate BETWEEN 0 AND 1),
  bpjs_jht_employer_rate numeric(7,6) NOT NULL CHECK (bpjs_jht_employer_rate BETWEEN 0 AND 1),
  bpjs_jp_employee_rate numeric(7,6) NOT NULL CHECK (bpjs_jp_employee_rate BETWEEN 0 AND 1),
  bpjs_jp_employer_rate numeric(7,6) NOT NULL CHECK (bpjs_jp_employer_rate BETWEEN 0 AND 1),
  bpjs_jp_wage_cap numeric(14,2) NOT NULL CHECK (bpjs_jp_wage_cap >= 0),
  bpjs_jkk_employer_rate numeric(7,6) NOT NULL CHECK (bpjs_jkk_employer_rate BETWEEN 0 AND 1),
  bpjs_jkm_employer_rate numeric(7,6) NOT NULL CHECK (bpjs_jkm_employer_rate BETWEEN 0 AND 1),
  pph21_ptkp_by_status jsonb NOT NULL,
  pph21_brackets jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_from <= effective_to)
);
CREATE INDEX hr_payroll_rules_effective_idx ON hr_payroll_rules (effective_from DESC, effective_to);

INSERT INTO hr_payroll_rules (
  id, effective_from,
  bpjs_health_employee_rate, bpjs_health_employer_rate, bpjs_health_wage_cap,
  bpjs_jht_employee_rate, bpjs_jht_employer_rate,
  bpjs_jp_employee_rate, bpjs_jp_employer_rate, bpjs_jp_wage_cap,
  bpjs_jkk_employer_rate, bpjs_jkm_employer_rate,
  pph21_ptkp_by_status, pph21_brackets
) VALUES (
  gen_random_uuid(), '2026-01-01',
  0.01, 0.04, 12000000,
  0.02, 0.037,
  0.01, 0.02, 10547400,
  0.0024, 0.003,
  '{"TK0":54000000,"TK1":58500000,"TK2":63000000,"TK3":67500000,"K0":58500000,"K1":63000000,"K2":67500000,"K3":72000000}'::jsonb,
  '[{"upTo":60000000,"rate":0.05},{"upTo":250000000,"rate":0.15},{"upTo":500000000,"rate":0.25},{"upTo":5000000000,"rate":0.30},{"upTo":null,"rate":0.35}]'::jsonb
);

CREATE TABLE hr_payroll_runs (
  id uuid PRIMARY KEY,
  payroll_month date NOT NULL UNIQUE CHECK (EXTRACT(DAY FROM payroll_month) = 1),
  status varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'void')),
  rules_snapshot jsonb NOT NULL,
  employee_count integer NOT NULL DEFAULT 0 CHECK (employee_count >= 0),
  gross_total numeric(16,2) NOT NULL DEFAULT 0 CHECK (gross_total >= 0),
  deduction_total numeric(16,2) NOT NULL DEFAULT 0 CHECK (deduction_total >= 0),
  net_total numeric(16,2) NOT NULL DEFAULT 0 CHECK (net_total >= 0),
  prepared_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> prepared_by)
);

CREATE TABLE hr_payroll_lines (
  id uuid PRIMARY KEY,
  payroll_run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  base_salary numeric(14,2) NOT NULL CHECK (base_salary >= 0),
  fixed_allowance numeric(14,2) NOT NULL CHECK (fixed_allowance >= 0),
  overtime_pay numeric(14,2) NOT NULL CHECK (overtime_pay >= 0),
  unpaid_absence_deduction numeric(14,2) NOT NULL CHECK (unpaid_absence_deduction >= 0),
  pph21 numeric(14,2) NOT NULL CHECK (pph21 >= 0),
  bpjs_health_employee numeric(14,2) NOT NULL CHECK (bpjs_health_employee >= 0),
  bpjs_jht_employee numeric(14,2) NOT NULL CHECK (bpjs_jht_employee >= 0),
  bpjs_jp_employee numeric(14,2) NOT NULL CHECK (bpjs_jp_employee >= 0),
  other_deduction numeric(14,2) NOT NULL DEFAULT 0 CHECK (other_deduction >= 0),
  bpjs_employer_total numeric(14,2) NOT NULL CHECK (bpjs_employer_total >= 0),
  gross_pay numeric(14,2) NOT NULL CHECK (gross_pay >= 0),
  net_pay numeric(14,2) NOT NULL CHECK (net_pay >= 0),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payroll_run_id, employee_id)
);
CREATE INDEX hr_payroll_lines_employee_idx ON hr_payroll_lines (employee_id, payroll_run_id);

CREATE TABLE hr_kpi_reviews (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  metrics jsonb NOT NULL,
  score numeric(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  manager_comment varchar(2000),
  status varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_start <= period_end),
  UNIQUE (employee_id, period_start, period_end)
);
CREATE INDEX hr_kpi_reviews_period_idx ON hr_kpi_reviews (period_start, period_end, status);
