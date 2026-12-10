ALTER TABLE supplier_returns
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

CREATE INDEX supplier_returns_branch_status_idx
  ON supplier_returns (branch_id, status, created_at DESC);
