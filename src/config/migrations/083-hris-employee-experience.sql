ALTER TABLE hr_employees
  ADD COLUMN IF NOT EXISTS branch_id uuid,
  ADD COLUMN IF NOT EXISTS employment_end_date date,
  ADD COLUMN IF NOT EXISTS profile_data jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE hr_employee_history (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  effective_date date NOT NULL,
  change_type varchar(32) NOT NULL CHECK (change_type IN ('position','manager','branch','department','employment_type','status','compensation')),
  old_value jsonb NOT NULL DEFAULT '{}'::jsonb, new_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL, recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employee_history_employee_date_idx ON hr_employee_history(employee_id, effective_date DESC);

CREATE TABLE hr_employee_contracts (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  contract_type varchar(40) NOT NULL, start_date date NOT NULL, end_date date,
  document_id uuid REFERENCES hr_employee_documents(id) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','expired','terminated')),
  reminder_days integer[] NOT NULL DEFAULT ARRAY[60,30,7], notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX hr_employee_contracts_expiry_idx ON hr_employee_contracts(end_date) WHERE status = 'active';

CREATE TABLE hr_employee_contacts (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  contact_type varchar(24) NOT NULL CHECK (contact_type IN ('dependent','emergency')),
  full_name varchar(160) NOT NULL, relationship varchar(80) NOT NULL,
  phone varchar(30), email varchar(254), birth_date date, is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_profile_change_requests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  proposed_data jsonb NOT NULL, reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL, decision_note text, decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_profile_change_requests_status_idx ON hr_profile_change_requests(status, created_at DESC);

CREATE TABLE hr_employee_custom_fields (
  id uuid PRIMARY KEY, field_key varchar(80) NOT NULL UNIQUE, label varchar(120) NOT NULL,
  entity_type varchar(24) NOT NULL CHECK (entity_type IN ('employee','candidate')),
  value_type varchar(20) NOT NULL CHECK (value_type IN ('text','number','date','boolean','select')),
  options jsonb NOT NULL DEFAULT '[]'::jsonb, is_sensitive boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_employee_document_retention (
  id uuid PRIMARY KEY, document_type varchar(80) NOT NULL UNIQUE,
  retention_months integer NOT NULL CHECK (retention_months BETWEEN 1 AND 1200),
  archive_after_exit boolean NOT NULL DEFAULT true, delete_after_retention boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_employee_recognitions (
  id uuid PRIMARY KEY, from_employee_id uuid NOT NULL REFERENCES hr_employees(id),
  to_employee_id uuid NOT NULL REFERENCES hr_employees(id), title varchar(120) NOT NULL, message text NOT NULL,
  visibility varchar(20) NOT NULL DEFAULT 'team' CHECK (visibility IN ('private','team','company')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_employee_feedback (
  id uuid PRIMARY KEY, subject_employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  author_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  feedback_type varchar(24) NOT NULL CHECK (feedback_type IN ('manager_checkin','peer_360','self_review','probation')),
  period_start date NOT NULL, period_end date NOT NULL, answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft','submitted','acknowledged')),
  created_at timestamptz NOT NULL DEFAULT now(), CHECK (period_end >= period_start)
);

CREATE TABLE hr_service_requests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  category varchar(60) NOT NULL, subject varchar(180) NOT NULL, description text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL, resolution text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hr_policy_acknowledgements (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  policy_key varchar(80) NOT NULL, version varchar(40) NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now(), UNIQUE(employee_id, policy_key, version)
);
