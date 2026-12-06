CREATE TABLE hr_job_openings (
  id uuid PRIMARY KEY,
  title varchar(120) NOT NULL,
  department varchar(100) NOT NULL,
  employment_type varchar(20) NOT NULL DEFAULT 'permanent'
    CHECK (employment_type IN ('permanent', 'contract', 'part_time', 'intern')),
  description varchar(3000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'paused', 'closed')),
  opening_date date NOT NULL DEFAULT CURRENT_DATE,
  closing_date date,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (closing_date IS NULL OR opening_date <= closing_date)
);
CREATE INDEX hr_job_openings_status_idx ON hr_job_openings (status, opening_date DESC);

CREATE TABLE hr_candidates (
  id uuid PRIMARY KEY,
  opening_id uuid REFERENCES hr_job_openings(id) ON DELETE SET NULL,
  full_name varchar(160) NOT NULL,
  email varchar(254) NOT NULL,
  phone varchar(30),
  source varchar(120),
  stage varchar(20) NOT NULL DEFAULT 'applied'
    CHECK (stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected')),
  notes varchar(2000),
  applied_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_candidates_opening_stage_idx ON hr_candidates (opening_id, stage, applied_at DESC);

CREATE TABLE hr_lifecycle_tasks (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  lifecycle_type varchar(20) NOT NULL CHECK (lifecycle_type IN ('onboarding', 'offboarding')),
  task_name varchar(160) NOT NULL,
  due_date date,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped')),
  notes varchar(1000),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_lifecycle_employee_idx ON hr_lifecycle_tasks (employee_id, lifecycle_type, status);

CREATE TABLE hr_employee_documents (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  category varchar(80) NOT NULL,
  title varchar(160) NOT NULL,
  storage_key varchar(500) NOT NULL,
  issue_date date,
  expiry_date date,
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employee_documents_expiry_idx ON hr_employee_documents (employee_id, expiry_date, status);

CREATE TABLE hr_training_programs (
  id uuid PRIMARY KEY,
  title varchar(160) NOT NULL,
  description varchar(2000),
  provider varchar(160),
  start_date date NOT NULL,
  end_date date,
  mandatory boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date <= end_date)
);
CREATE INDEX hr_training_programs_date_idx ON hr_training_programs (start_date, active);

CREATE TABLE hr_training_enrollments (
  id uuid PRIMARY KEY,
  program_id uuid NOT NULL REFERENCES hr_training_programs(id),
  employee_id uuid NOT NULL REFERENCES hr_employees(id),
  status varchar(20) NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
  score numeric(5,2) CHECK (score BETWEEN 0 AND 100),
  completion_date date,
  notes varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, employee_id)
);
CREATE INDEX hr_training_employee_status_idx ON hr_training_enrollments (employee_id, status);
