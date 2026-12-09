ALTER TABLE hr_employee_assignments
  ADD COLUMN IF NOT EXISTS matrix_manager_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL;
ALTER TABLE hr_employees
  ADD COLUMN IF NOT EXISTS work_location varchar(120),
  ADD COLUMN IF NOT EXISTS probation_end_date date,
  ADD COLUMN IF NOT EXISTS profile_completion_override smallint CHECK (profile_completion_override BETWEEN 0 AND 100);

CREATE TABLE hr_job_levels (
  id uuid PRIMARY KEY, code varchar(40) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  rank smallint NOT NULL UNIQUE, description text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_job_families (
  id uuid PRIMARY KEY, code varchar(40) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  description text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hr_positions ADD COLUMN IF NOT EXISTS job_level_id uuid REFERENCES hr_job_levels(id) ON DELETE SET NULL;
ALTER TABLE hr_positions ADD COLUMN IF NOT EXISTS job_family_id uuid REFERENCES hr_job_families(id) ON DELETE SET NULL;
CREATE TABLE hr_competencies (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, name varchar(160) NOT NULL,
  category varchar(80) NOT NULL DEFAULT 'general', description text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_position_competencies (
  position_id uuid NOT NULL REFERENCES hr_positions(id) ON DELETE CASCADE,
  competency_id uuid NOT NULL REFERENCES hr_competencies(id) ON DELETE CASCADE,
  required_level smallint NOT NULL CHECK(required_level BETWEEN 1 AND 5),
  PRIMARY KEY(position_id,competency_id)
);
CREATE TABLE hr_employee_competencies (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  competency_id uuid NOT NULL REFERENCES hr_competencies(id) ON DELETE CASCADE,
  assessed_level smallint NOT NULL CHECK(assessed_level BETWEEN 1 AND 5), assessed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assessed_at timestamptz NOT NULL DEFAULT now(), evidence text, UNIQUE(employee_id,competency_id)
);
CREATE TABLE hr_work_patterns (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb, department varchar(120), job_title varchar(120), active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_work_patterns (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  work_pattern_id uuid NOT NULL REFERENCES hr_work_patterns(id) ON DELETE RESTRICT,
  effective_from date NOT NULL, effective_to date, created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(effective_to IS NULL OR effective_to>=effective_from)
);
CREATE INDEX hr_employee_work_patterns_current_idx ON hr_employee_work_patterns(employee_id,effective_from DESC);
CREATE TABLE hr_work_calendars (
  id uuid PRIMARY KEY, branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  calendar_date date NOT NULL, name varchar(160) NOT NULL, is_working_day boolean NOT NULL DEFAULT false,
  timezone varchar(80) NOT NULL DEFAULT 'Asia/Jakarta', start_time time, end_time time,
  UNIQUE(branch_id,calendar_date)
);
CREATE TABLE hr_attendance_adjustment_requests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  attendance_id uuid REFERENCES hr_attendance_records(id) ON DELETE SET NULL, proposed_check_in timestamptz,
  proposed_check_out timestamptz, reason text NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  requested_by uuid REFERENCES users(id), decided_by uuid REFERENCES users(id), decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz,
  CHECK(proposed_check_in IS NOT NULL OR proposed_check_out IS NOT NULL), CHECK(requested_by IS DISTINCT FROM decided_by)
);
CREATE TABLE hr_team_leave_blocks (
  id uuid PRIMARY KEY, branch_id uuid REFERENCES store_branches(id), department varchar(120),
  starts_on date NOT NULL, ends_on date NOT NULL, name varchar(160) NOT NULL, created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_on>=starts_on)
);
CREATE TABLE hr_leave_carryover_rules (
  id uuid PRIMARY KEY, leave_policy_id uuid NOT NULL REFERENCES hr_leave_policies(id) ON DELETE CASCADE,
  max_days numeric(7,2) NOT NULL DEFAULT 0 CHECK(max_days>=0), expiry_months smallint NOT NULL DEFAULT 3 CHECK(expiry_months BETWEEN 1 AND 24),
  active boolean NOT NULL DEFAULT true, UNIQUE(leave_policy_id)
);
CREATE TABLE hr_governance_records (
  id uuid PRIMARY KEY, record_type varchar(60) NOT NULL, employee_id uuid REFERENCES hr_employees(id) ON DELETE CASCADE,
  subject_employee_id uuid REFERENCES hr_employees(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL, department varchar(120),
  status varchar(24) NOT NULL DEFAULT 'active', title varchar(200), payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility varchar(24) NOT NULL DEFAULT 'restricted' CHECK(visibility IN ('public','team','restricted','anonymous')),
  due_at date, created_by uuid REFERENCES users(id) ON DELETE SET NULL, decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_governance_records_type_status_idx ON hr_governance_records(record_type,status,created_at DESC);
CREATE INDEX hr_governance_records_employee_idx ON hr_governance_records(employee_id,record_type,created_at DESC);
CREATE TABLE hr_governance_audit (
  id uuid PRIMARY KEY, actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action varchar(60) NOT NULL,
  record_type varchar(60) NOT NULL, record_id uuid, before_data jsonb, after_data jsonb,
  ip_address inet, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_governance_audit_lookup_idx ON hr_governance_audit(record_type,record_id,created_at DESC);
CREATE TABLE hr_temporary_access_grants (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope varchar(100) NOT NULL, starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  reason text NOT NULL, status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','revoked','expired')),
  requested_by uuid REFERENCES users(id), decided_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(expires_at>starts_at), CHECK(requested_by IS DISTINCT FROM decided_by)
);
