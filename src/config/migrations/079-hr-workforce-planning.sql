ALTER TABLE hr_shift_assignments
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;
UPDATE hr_shift_assignments
SET branch_id = 'e3600000-0000-4000-8000-000000000001'
WHERE branch_id IS NULL;
ALTER TABLE hr_shift_assignments ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE hr_shift_assignments
  ALTER COLUMN branch_id SET DEFAULT 'e3600000-0000-4000-8000-000000000001';
CREATE INDEX hr_shift_assignments_branch_date_idx
  ON hr_shift_assignments (branch_id, work_date, shift_id);

CREATE TABLE hr_shift_staffing_requirements (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES hr_shift_templates(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  required_count smallint NOT NULL CHECK (required_count BETWEEN 1 AND 500),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, shift_id, day_of_week)
);

CREATE TABLE hr_shift_swap_requests (
  id uuid PRIMARY KEY,
  requester_employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
  requester_assignment_id uuid NOT NULL REFERENCES hr_shift_assignments(id) ON DELETE RESTRICT,
  target_assignment_id uuid NOT NULL REFERENCES hr_shift_assignments(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_assignment_id <> target_assignment_id)
);
CREATE INDEX hr_shift_swap_requests_status_idx ON hr_shift_swap_requests (status, created_at DESC);
CREATE INDEX hr_shift_swap_requests_requester_idx ON hr_shift_swap_requests (requester_employee_id, created_at DESC);

CREATE TABLE hr_overtime_budgets (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  budget_month date NOT NULL CHECK (EXTRACT(DAY FROM budget_month) = 1),
  hours_budget numeric(8,2) NOT NULL CHECK (hours_budget >= 0),
  amount_budget numeric(14,2) NOT NULL CHECK (amount_budget >= 0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, budget_month)
);
