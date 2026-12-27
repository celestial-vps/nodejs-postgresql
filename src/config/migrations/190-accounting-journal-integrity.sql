-- Database-level guarantees for the general ledger, previously enforced only in application code.
--
-- 1. Posted journals are immutable: corrections go through a reversal journal (accounting-service reverseJournal).
--    Maintenance (e.g. test cleanup or a reviewed data fix) can opt out per transaction with
--      SET LOCAL app.allow_journal_mutation = 'on';
--    The application never sets this.
-- 2. Every journal balances: total debit equals total credit. Checked at COMMIT (deferred), after all lines of
--    the journal have been inserted in the same transaction.

CREATE FUNCTION prevent_accounting_journal_mutation() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.allow_journal_mutation', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'Jurnal yang sudah diposting tidak dapat diubah atau dihapus; gunakan jurnal pembalik'
    USING ERRCODE = 'P0001', HINT = 'accounting_journal_immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER accounting_journals_immutable
  BEFORE UPDATE OR DELETE ON accounting_journals
  FOR EACH ROW EXECUTE FUNCTION prevent_accounting_journal_mutation();
CREATE TRIGGER accounting_journal_lines_immutable
  BEFORE UPDATE OR DELETE ON accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION prevent_accounting_journal_mutation();

CREATE FUNCTION assert_accounting_journal_balanced() RETURNS trigger AS $$
DECLARE
  difference numeric;
BEGIN
  SELECT COALESCE(SUM(debit), 0) - COALESCE(SUM(credit), 0) INTO difference
  FROM accounting_journal_lines WHERE journal_id = NEW.journal_id;
  IF difference <> 0 THEN
    RAISE EXCEPTION 'Jurnal % tidak seimbang (selisih debit - kredit = %)', NEW.journal_id, difference
      USING ERRCODE = 'P0001', HINT = 'accounting_journal_unbalanced';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER accounting_journal_lines_balanced
  AFTER INSERT ON accounting_journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_accounting_journal_balanced();
