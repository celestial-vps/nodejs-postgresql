ALTER TABLE pos_cash_handoffs
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

CREATE INDEX pos_cash_handoffs_branch_status_idx
  ON pos_cash_handoffs (branch_id, status, created_at DESC);
