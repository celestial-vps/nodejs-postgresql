CREATE TABLE IF NOT EXISTS user_branch_permissions (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  actions VARCHAR(20)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(20)[],
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, branch_id),
  CONSTRAINT user_branch_permissions_actions_valid CHECK (
    actions <@ ARRAY['view', 'approve', 'change', 'export']::VARCHAR(20)[]
  )
);

CREATE INDEX IF NOT EXISTS idx_user_branch_permissions_branch
  ON user_branch_permissions (branch_id, user_id);
