CREATE TABLE pos_sales_targets (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  target_date date NOT NULL,
  hour_of_day smallint NOT NULL CHECK (hour_of_day BETWEEN 0 AND 23),
  target_amount numeric(14,2) NOT NULL CHECK (target_amount >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, target_date, hour_of_day)
);
CREATE INDEX pos_sales_targets_date_idx ON pos_sales_targets(branch_id, target_date, hour_of_day);

CREATE TABLE pos_commission_rules (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  rate_percent numeric(7,4) NOT NULL CHECK (rate_percent BETWEEN 0 AND 100),
  effective_from date NOT NULL,
  effective_to date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX pos_commission_rules_active_idx ON pos_commission_rules(active, branch_id, effective_from, effective_to);

CREATE TABLE pos_commission_credits (
  id uuid PRIMARY KEY,
  rule_id uuid NOT NULL REFERENCES pos_commission_rules(id) ON DELETE RESTRICT,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sale_amount numeric(14,2) NOT NULL CHECK (sale_amount >= 0),
  share_percent numeric(7,4) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  commission_amount numeric(14,2) NOT NULL CHECK (commission_amount >= 0),
  calculated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, sale_id, user_id)
);
CREATE INDEX pos_commission_credits_user_date_idx ON pos_commission_credits(user_id, calculated_at DESC);

CREATE TABLE pos_register_logbook (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  register_id uuid REFERENCES pos_registers(id) ON DELETE SET NULL,
  entry_type varchar(40) NOT NULL,
  severity varchar(12) NOT NULL DEFAULT 'normal' CHECK (severity IN ('normal', 'attention', 'urgent')),
  note varchar(2000) NOT NULL,
  reference varchar(160),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_register_logbook_branch_date_idx ON pos_register_logbook(branch_id, created_at DESC);

CREATE TABLE pos_supervisor_review_tasks (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  task_type varchar(40) NOT NULL,
  title varchar(160) NOT NULL,
  details text,
  subject_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  due_at timestamptz,
  status varchar(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'completed', 'dismissed')),
  decision_note varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_supervisor_review_queue_idx ON pos_supervisor_review_tasks(branch_id, status, due_at, created_at DESC);
CREATE INDEX pos_supervisor_review_assignee_idx ON pos_supervisor_review_tasks(assigned_to, status, created_at DESC);

CREATE TABLE pos_cashier_coaching (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  cashier_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subject varchar(160) NOT NULL,
  private_note text NOT NULL,
  follow_up_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_cashier_coaching_staff_idx ON pos_cashier_coaching(cashier_id, created_at DESC);
CREATE INDEX pos_cashier_coaching_author_idx ON pos_cashier_coaching(author_id, created_at DESC);

CREATE TABLE pos_store_procedure_templates (
  id uuid PRIMARY KEY,
  branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  code varchar(40) NOT NULL,
  title varchar(160) NOT NULL,
  category varchar(40) NOT NULL,
  steps jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array'),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pos_store_procedure_template_code_idx
  ON pos_store_procedure_templates(COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(code));

CREATE TABLE pos_checkout_compliance_audits (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  sampling_rate numeric(5,4) NOT NULL CHECK (sampling_rate BETWEEN 0.0001 AND 1),
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed', 'waived')),
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(checklist) = 'array'),
  findings varchar(2000),
  sampled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  sampled_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE INDEX pos_checkout_compliance_queue_idx ON pos_checkout_compliance_audits(branch_id, status, sampled_at DESC);

CREATE TABLE pos_cashier_review_schedules (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  cashier_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  review_date date NOT NULL,
  review_type varchar(40) NOT NULL DEFAULT 'routine',
  notes varchar(1000),
  status varchar(12) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, cashier_id, review_date)
);
CREATE INDEX pos_cashier_review_schedule_idx ON pos_cashier_review_schedules(branch_id, review_date, status);

CREATE TABLE pos_training_permission_gates (
  permission_key varchar(120) PRIMARY KEY,
  training_key varchar(80) NOT NULL,
  title varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pos_training_completions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  training_key varchar(80) NOT NULL,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  note varchar(500),
  UNIQUE (user_id, training_key)
);
CREATE INDEX pos_training_completions_user_idx ON pos_training_completions(user_id, training_key, expires_at);

CREATE TABLE pos_productivity_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action varchar(12) NOT NULL CHECK (action IN ('read', 'write', 'export')),
  endpoint varchar(180) NOT NULL,
  status_code smallint NOT NULL,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_productivity_audit_events_recent_idx ON pos_productivity_audit_events(actor_id, created_at DESC);

CREATE TABLE pos_shift_checklist_templates (
  id uuid PRIMARY KEY,
  branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  phase varchar(8) NOT NULL CHECK (phase IN ('opening', 'closing')),
  code varchar(40) NOT NULL,
  title varchar(160) NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX pos_shift_checklist_template_version_idx
  ON pos_shift_checklist_templates(
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
    phase, lower(code), version
  );
CREATE UNIQUE INDEX pos_shift_checklist_template_active_idx
  ON pos_shift_checklist_templates(
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
    phase, lower(code)
  ) WHERE active = true;
CREATE INDEX pos_shift_checklist_template_lookup_idx
  ON pos_shift_checklist_templates(branch_id, phase, active, effective_from DESC);

CREATE TABLE pos_shift_checklist_completions (
  id uuid PRIMARY KEY,
  shift_id uuid NOT NULL REFERENCES cashier_shifts(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  template_id uuid NOT NULL REFERENCES pos_shift_checklist_templates(id) ON DELETE RESTRICT,
  template_version integer NOT NULL CHECK (template_version > 0),
  phase varchar(8) NOT NULL CHECK (phase IN ('opening', 'closing')),
  item_key varchar(80) NOT NULL,
  item_label varchar(240) NOT NULL,
  is_required boolean NOT NULL DEFAULT true,
  is_completed boolean NOT NULL DEFAULT false,
  note varchar(1000),
  recorded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK ((is_completed AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
      OR (NOT is_completed AND completed_at IS NULL)),
  UNIQUE (shift_id, template_id, template_version, item_key)
);
CREATE INDEX pos_shift_checklist_completion_lookup_idx
  ON pos_shift_checklist_completions(shift_id, phase, template_id, template_version);
CREATE INDEX pos_shift_checklist_completion_branch_idx
  ON pos_shift_checklist_completions(branch_id, recorded_at DESC, phase);
