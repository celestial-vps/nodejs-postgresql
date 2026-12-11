CREATE TABLE business_planning_scenarios (
  id uuid PRIMARY KEY,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL,
  name varchar(120) NOT NULL,
  baseline_months smallint NOT NULL CHECK (baseline_months BETWEEN 1 AND 24),
  projection_months smallint NOT NULL CHECK (projection_months BETWEEN 1 AND 36),
  period_start date NOT NULL,
  assumptions jsonb NOT NULL,
  baseline jsonb NOT NULL,
  projections jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  risk_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_planning_scenarios_branch_created_idx
  ON business_planning_scenarios (branch_id, created_at DESC);
