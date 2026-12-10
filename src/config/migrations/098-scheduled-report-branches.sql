ALTER TABLE scheduled_custom_reports
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS scheduled_custom_reports_branch_idx
  ON scheduled_custom_reports (branch_id, created_by, active);
