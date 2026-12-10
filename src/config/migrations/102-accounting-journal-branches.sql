ALTER TABLE accounting_journals
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

CREATE INDEX accounting_journals_branch_entry_date_idx
  ON accounting_journals (branch_id, entry_date DESC, created_at DESC);
