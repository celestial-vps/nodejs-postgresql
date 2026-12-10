CREATE TABLE IF NOT EXISTS user_branch_access_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(20) NOT NULL CHECK (action IN ('assigned', 'updated')),
  previous_branch_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  new_branch_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  change_reason VARCHAR(1000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_branch_access_history_target_created
  ON user_branch_access_history (target_user_id, created_at DESC);
