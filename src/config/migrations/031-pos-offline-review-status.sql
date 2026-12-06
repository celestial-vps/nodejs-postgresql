ALTER TABLE pos_offline_submissions
  DROP CONSTRAINT IF EXISTS pos_offline_submissions_status_check;

ALTER TABLE pos_offline_submissions
  ADD CONSTRAINT pos_offline_submissions_status_check
  CHECK (status IN ('queued', 'syncing', 'submitted', 'payment_pending', 'completed', 'failed', 'needs_review'));
