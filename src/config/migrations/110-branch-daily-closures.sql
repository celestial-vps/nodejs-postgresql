CREATE TABLE IF NOT EXISTS branch_daily_closures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  business_date DATE NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'closed' CHECK (status = 'closed'),
  summary JSONB NOT NULL,
  closing_note VARCHAR(1000),
  closed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (branch_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_branch_daily_closures_date
  ON branch_daily_closures (business_date DESC, branch_id);
