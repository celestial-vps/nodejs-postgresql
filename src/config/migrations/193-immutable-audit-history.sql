-- Audit and history tables become append-only at the database level. Covered:
--   audit_logs               who did what through the API
--   product_change_history   before/after values of every product change (price, cost, ...), filled by trigger
--   hr_compensation_history  approved salary/allowance changes
--   sale_void_approval_steps who approved or rejected each POS void step
--
-- Direct UPDATE/DELETE is rejected. Still allowed:
--   * referential actions (ON DELETE SET NULL / CASCADE when a user, product or void request is deleted); they run
--     as internal triggers, so pg_trigger_depth() > 1;
--   * a reviewed maintenance task (retention, personal-data erasure) that opts in for its own transaction with
--       SET LOCAL app.allow_audit_mutation = 'on';
--     The application never sets this.
CREATE FUNCTION prevent_audit_history_mutation() RETURNS trigger AS $$
BEGIN
  IF pg_trigger_depth() > 1 OR current_setting('app.allow_audit_mutation', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'Riwayat audit % tidak dapat diubah atau dihapus', TG_TABLE_NAME
    USING ERRCODE = 'P0001', HINT = 'audit_history_immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_history_mutation();
CREATE TRIGGER product_change_history_immutable
  BEFORE UPDATE OR DELETE ON product_change_history
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_history_mutation();
CREATE TRIGGER hr_compensation_history_immutable
  BEFORE UPDATE OR DELETE ON hr_compensation_history
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_history_mutation();
CREATE TRIGGER sale_void_approval_steps_immutable
  BEFORE UPDATE OR DELETE ON sale_void_approval_steps
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_history_mutation();
