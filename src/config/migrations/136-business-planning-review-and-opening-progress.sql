ALTER TABLE business_planning_scenarios
  ADD COLUMN review_due_at date,
  ADD COLUMN last_reviewed_at timestamptz,
  ADD COLUMN last_reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN review_note varchar(500),
  ADD COLUMN planned_opening_date date,
  ADD COLUMN actual_opening_date date,
  ADD COLUMN opening_stage varchar(24) NOT NULL DEFAULT 'planning'
    CHECK (opening_stage IN ('planning','site_selected','permits','renovation','staffing','stocking','open','paused')),
  ADD COLUMN actual_startup_capital numeric(14,2) CHECK (actual_startup_capital IS NULL OR actual_startup_capital >= 0);
CREATE INDEX business_planning_review_due_idx
  ON business_planning_scenarios (review_due_at) WHERE last_reviewed_at IS NULL;
CREATE INDEX business_planning_opening_progress_idx
  ON business_planning_scenarios (opening_stage, planned_opening_date) WHERE planned_opening_date IS NOT NULL;
