ALTER TABLE store_branch_tasks
  ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;

CREATE INDEX IF NOT EXISTS store_branch_tasks_due_reminder_idx
  ON store_branch_tasks (due_at, last_reminder_at)
  WHERE status IN ('open', 'in_progress') AND assigned_to IS NOT NULL;

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_category_check;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_category_check
  CHECK (category IN ('order', 'approval', 'stock', 'payment', 'accounting', 'operations'));
