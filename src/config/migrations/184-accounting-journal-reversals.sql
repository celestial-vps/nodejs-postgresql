-- A posted journal can be reversed at most once. Reversals are journals with
-- source_type 'journal_reversal' whose source_id points at the reversed journal.
CREATE UNIQUE INDEX IF NOT EXISTS accounting_journals_single_reversal_idx
  ON accounting_journals (source_id)
  WHERE source_type = 'journal_reversal';
