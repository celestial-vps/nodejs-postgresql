CREATE TABLE hr_org_structure_versions (
  id uuid PRIMARY KEY, version_name varchar(140) NOT NULL, snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
  change_summary text NOT NULL, status varchar(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','applied','archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz, applied_at timestamptz
);
CREATE TABLE hr_candidate_assessments (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES hr_candidates(id) ON DELETE CASCADE,
  stage varchar(40) NOT NULL, interviewer_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  rubric jsonb NOT NULL CHECK(jsonb_typeof(rubric)='object'), total_score numeric(6,2) CHECK(total_score BETWEEN 0 AND 100),
  recommendation varchar(24) NOT NULL DEFAULT 'pending' CHECK(recommendation IN ('pending','proceed','hold','reject')),
  private_notes text, created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_candidate_assessments_candidate_idx ON hr_candidate_assessments(candidate_id,stage,created_at DESC);
CREATE TABLE hr_candidate_references (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES hr_candidates(id) ON DELETE CASCADE,
  reference_name varchar(160) NOT NULL, relationship varchar(120) NOT NULL, contact_note text,
  result varchar(24) NOT NULL DEFAULT 'pending' CHECK(result IN ('pending','satisfactory','concern','unavailable')),
  checked_by uuid REFERENCES users(id) ON DELETE SET NULL, checked_at timestamptz, notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_recruitment_offer_templates (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, name varchar(140) NOT NULL,
  body text NOT NULL, fields jsonb NOT NULL DEFAULT '[]'::jsonb, active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_recruitment_offers (
  id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES hr_candidates(id) ON DELETE CASCADE,
  template_id uuid REFERENCES hr_recruitment_offer_templates(id) ON DELETE SET NULL,
  offer_data jsonb NOT NULL CHECK(jsonb_typeof(offer_data)='object'), status varchar(24) NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft','pending_approval','approved','sent_manually','accepted','declined','withdrawn')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL, decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_internal_job_interests (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  opening_id uuid NOT NULL REFERENCES hr_job_openings(id) ON DELETE CASCADE,
  statement text, status varchar(24) NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','reviewing','shortlisted','declined','withdrawn')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(employee_id,opening_id)
);
CREATE TABLE hr_performance_cycles (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, name varchar(140) NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL, configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','calibration','closed')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_on>=starts_on)
);
CREATE TABLE hr_performance_goals (
  id uuid PRIMARY KEY, cycle_id uuid REFERENCES hr_performance_cycles(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE, parent_goal_id uuid REFERENCES hr_performance_goals(id) ON DELETE SET NULL,
  title varchar(180) NOT NULL, description text, measure varchar(120), target_value numeric(16,4), actual_value numeric(16,4), weight numeric(7,4) NOT NULL DEFAULT 1 CHECK(weight>0),
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','completed','cancelled')),
  history jsonb NOT NULL DEFAULT '[]'::jsonb, created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL, due_date date, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_performance_responses (
  id uuid PRIMARY KEY, review_id uuid NOT NULL REFERENCES hr_kpi_reviews(id) ON DELETE CASCADE,
  author_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL, response_type varchar(24) NOT NULL CHECK(response_type IN ('employee_response','peer_feedback','manager_checkin')),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb, visibility varchar(20) NOT NULL DEFAULT 'restricted' CHECK(visibility IN ('restricted','manager','employee_visible')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_performance_calibrations (
  id uuid PRIMARY KEY, cycle_id uuid NOT NULL REFERENCES hr_performance_cycles(id) ON DELETE CASCADE,
  department varchar(120), employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  original_score numeric(5,2) NOT NULL CHECK(original_score BETWEEN 0 AND 100), calibrated_score numeric(5,2) NOT NULL CHECK(calibrated_score BETWEEN 0 AND 100),
  reason text NOT NULL, calibrated_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_achievements (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  title varchar(180) NOT NULL, description text, achieved_on date NOT NULL, evidence_storage_key varchar(500),
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL, visibility varchar(20) NOT NULL DEFAULT 'team' CHECK(visibility IN ('private','team','company')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_training_resources (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, title varchar(180) NOT NULL, description text,
  category varchar(100), content_storage_key varchar(500), duration_minutes integer CHECK(duration_minutes>=0),
  required_competency_id uuid REFERENCES hr_competencies(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true, created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hr_training_programs ADD COLUMN IF NOT EXISTS budget_amount numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_training_programs ADD COLUMN IF NOT EXISTS actual_cost numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_training_enrollments ADD COLUMN IF NOT EXISTS attended_hours numeric(7,2) NOT NULL DEFAULT 0;
ALTER TABLE hr_training_enrollments ADD COLUMN IF NOT EXISTS pre_score numeric(5,2) CHECK(pre_score BETWEEN 0 AND 100);
ALTER TABLE hr_training_enrollments ADD COLUMN IF NOT EXISTS post_score numeric(5,2) CHECK(post_score BETWEEN 0 AND 100);
CREATE TABLE hr_employee_certifications (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  name varchar(180) NOT NULL, issuing_body varchar(160), certificate_number varchar(120), issued_on date, expires_on date,
  document_id uuid REFERENCES hr_employee_documents(id) ON DELETE SET NULL, status varchar(20) NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_employee_certifications_expiry_idx ON hr_employee_certifications(expires_on) WHERE status='active';
CREATE TABLE hr_training_reimbursements (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  course_name varchar(180) NOT NULL, exam_name varchar(180), amount numeric(14,2) NOT NULL CHECK(amount>=0),
  reason text NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','paid')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL, paid_at timestamptz, created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_survey_definitions (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, title varchar(180) NOT NULL, questions jsonb NOT NULL CHECK(jsonb_typeof(questions)='array'),
  anonymous boolean NOT NULL DEFAULT true, recurrence varchar(24) NOT NULL DEFAULT 'once', starts_at timestamptz, ends_at timestamptz,
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','archived')), created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_survey_responses (
  id uuid PRIMARY KEY, survey_id uuid NOT NULL REFERENCES hr_survey_definitions(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL, answers jsonb NOT NULL CHECK(jsonb_typeof(answers)='object'),
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_survey_responses_survey_idx ON hr_survey_responses(survey_id,submitted_at DESC);
CREATE TABLE hr_survey_actions (
  id uuid PRIMARY KEY, survey_id uuid NOT NULL REFERENCES hr_survey_definitions(id) ON DELETE CASCADE,
  title varchar(180) NOT NULL, description text, owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  due_date date, status varchar(20) NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','completed','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_conflict_declarations (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  declaration_year smallint NOT NULL, has_conflict boolean NOT NULL, details text,
  status varchar(20) NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','reviewing','cleared','follow_up')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(employee_id,declaration_year)
);
ALTER TABLE hr_service_requests ADD COLUMN IF NOT EXISTS priority varchar(16) NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent'));
ALTER TABLE hr_service_requests ADD COLUMN IF NOT EXISTS sla_hours integer NOT NULL DEFAULT 72 CHECK(sla_hours BETWEEN 1 AND 8760);
ALTER TABLE hr_service_requests ADD COLUMN IF NOT EXISTS first_response_at timestamptz;
ALTER TABLE hr_service_requests ADD COLUMN IF NOT EXISTS due_at timestamptz;
CREATE TABLE hr_service_request_history (
  id uuid PRIMARY KEY, request_id uuid NOT NULL REFERENCES hr_service_requests(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action varchar(40) NOT NULL, note text,
  before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_safety_incidents (
  id uuid PRIMARY KEY, employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL, occurred_at timestamptz NOT NULL,
  incident_type varchar(80) NOT NULL, severity varchar(20) NOT NULL CHECK(severity IN ('low','moderate','serious','critical')),
  description text NOT NULL, status varchar(20) NOT NULL DEFAULT 'reported' CHECK(status IN ('reported','investigating','action_required','closed')),
  reported_by uuid REFERENCES users(id) ON DELETE SET NULL, investigator_id uuid REFERENCES users(id) ON DELETE SET NULL,
  corrective_actions jsonb NOT NULL DEFAULT '[]'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_assets (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  asset_type varchar(80) NOT NULL, asset_tag varchar(100) NOT NULL UNIQUE, description varchar(300),
  issued_on date NOT NULL, returned_on date, condition_on_return varchar(30), issued_by uuid REFERENCES users(id), returned_to uuid REFERENCES users(id),
  notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_employee_health_checks (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  check_type varchar(80) NOT NULL, due_on date NOT NULL, completed_on date, status varchar(20) NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','completed','overdue','cancelled')),
  restriction_note text, reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hr_internal_form_templates (
  id uuid PRIMARY KEY, code varchar(60) NOT NULL UNIQUE, title varchar(180) NOT NULL,
  form_schema jsonb NOT NULL CHECK(jsonb_typeof(form_schema)='object'), approval_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1, created_by uuid REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hr_candidates ADD COLUMN IF NOT EXISTS closure_reason varchar(500);
ALTER TABLE hr_candidates ADD COLUMN IF NOT EXISTS referred_by_employee_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL;
ALTER TABLE hr_candidates ADD COLUMN IF NOT EXISTS source_detail varchar(160);
