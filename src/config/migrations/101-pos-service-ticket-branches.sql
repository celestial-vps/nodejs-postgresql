ALTER TABLE pos_service_tickets
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

CREATE INDEX pos_service_tickets_branch_queue_idx
  ON pos_service_tickets (branch_id, status, scheduled_due_at, created_at DESC);
