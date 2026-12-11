ALTER TABLE pos_layaway_schedules
  ADD COLUMN IF NOT EXISTS reminder_notified_at timestamptz;
CREATE INDEX IF NOT EXISTS pos_layaway_schedule_reminder_idx
  ON pos_layaway_schedules (due_on, layaway_id)
  WHERE status <> 'paid' AND reminder_notified_at IS NULL;
