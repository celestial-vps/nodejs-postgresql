-- audit_logs becomes a table partitioned by month on created_at (UTC month boundaries).
--
-- Why this table: it receives a row for almost every API write, is append-only (immutable since migration 193), has
-- no inbound foreign keys, and its queries filter on created_at. Monthly partitions keep the indexes small and let a
-- reviewed retention task detach or drop whole months instead of running a large DELETE.
--
-- Changes visible to the app: the primary key becomes (id, created_at), because a partitioned table's unique keys
-- must include the partition key. ids are still random UUIDs and nothing references audit_logs.id.
--
-- New partitions are created ahead of time by ensure_audit_log_partitions(), called daily by the
-- database-maintenance job. audit_logs_default catches rows outside every partition so an insert never fails; it
-- should stay empty (the job logs a warning otherwise), because a month cannot be attached while the default
-- partition holds rows for it.
--
-- The copy below holds an ACCESS EXCLUSIVE lock on audit_logs, which blocks API writes that audit. It takes
-- milliseconds at the current size; on a large production table run it in a maintenance window.

ALTER TABLE audit_logs RENAME TO audit_logs_unpartitioned;
ALTER TABLE audit_logs_unpartitioned RENAME CONSTRAINT audit_logs_pkey TO audit_logs_unpartitioned_pkey;
ALTER INDEX audit_logs_created_at_idx RENAME TO audit_logs_unpartitioned_created_at_idx;
ALTER INDEX audit_logs_user_created_at_idx RENAME TO audit_logs_unpartitioned_user_created_at_idx;
ALTER INDEX audit_logs_resource_idx RENAME TO audit_logs_unpartitioned_resource_idx;

-- Same columns, defaults, NOT NULL and CHECK constraints, in the same order.
CREATE TABLE audit_logs (LIKE audit_logs_unpartitioned INCLUDING DEFAULTS INCLUDING CONSTRAINTS)
  PARTITION BY RANGE (created_at);
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id, created_at);
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_user_created_at_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX audit_logs_resource_idx ON audit_logs (resource_type, resource_id, created_at DESC);
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_history_mutation();
CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT;

-- Creates the partition for the month containing month_start (named audit_logs_YYYY_MM); false if it exists.
CREATE FUNCTION create_audit_log_partition(month_start date) RETURNS boolean AS $$
DECLARE
  first_day date := date_trunc('month', month_start)::date;
  partition_name text := format('audit_logs_%s', to_char(first_day, 'YYYY_MM'));
BEGIN
  IF to_regclass(format('public.%I', partition_name)) IS NOT NULL THEN
    RETURN false;
  END IF;
  EXECUTE format(
    'CREATE TABLE public.%I PARTITION OF public.audit_logs FOR VALUES FROM (%L) TO (%L)',
    partition_name,
    first_day::text || ' 00:00:00+00',
    (first_day + interval '1 month')::date::text || ' 00:00:00+00'
  );
  RETURN true;
END;
$$ LANGUAGE plpgsql;

-- Makes sure the current UTC month and the next months_ahead months have a partition. Returns how many were created.
CREATE FUNCTION ensure_audit_log_partitions(months_ahead integer DEFAULT 3) RETURNS integer AS $$
DECLARE
  current_month date := date_trunc('month', timezone('UTC', now()))::date;
  created integer := 0;
BEGIN
  FOR offset_months IN 0..months_ahead LOOP
    IF create_audit_log_partition((current_month + make_interval(months => offset_months))::date) THEN
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END;
$$ LANGUAGE plpgsql;

-- Partitions for the months already in the table, then the current and next three months.
DO $$
DECLARE
  oldest date;
  month_cursor date;
BEGIN
  SELECT date_trunc('month', timezone('UTC', min(created_at)))::date INTO oldest FROM audit_logs_unpartitioned;
  month_cursor := oldest;
  WHILE month_cursor IS NOT NULL AND month_cursor < date_trunc('month', timezone('UTC', now()))::date LOOP
    PERFORM create_audit_log_partition(month_cursor);
    month_cursor := (month_cursor + interval '1 month')::date;
  END LOOP;
  PERFORM ensure_audit_log_partitions(3);
END;
$$;

-- Carry over grants made to other roles (none in a default install).
DO $$
DECLARE
  grant_row record;
BEGIN
  FOR grant_row IN
    SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(acl.grantee)) END AS grantee,
           acl.privilege_type
    FROM pg_class c, aclexplode(c.relacl) acl
    WHERE c.oid = 'audit_logs_unpartitioned'::regclass AND acl.grantee <> c.relowner
  LOOP
    EXECUTE format('GRANT %s ON audit_logs TO %s', grant_row.privilege_type, grant_row.grantee);
  END LOOP;
END;
$$;

INSERT INTO audit_logs SELECT * FROM audit_logs_unpartitioned;

DO $$
DECLARE
  copied bigint;
  original bigint;
BEGIN
  SELECT count(*) INTO original FROM audit_logs_unpartitioned;
  SELECT count(*) INTO copied FROM audit_logs;
  IF copied <> original THEN
    RAISE EXCEPTION 'audit_logs copy mismatch: % of % rows', copied, original;
  END IF;
END;
$$;

DROP TABLE audit_logs_unpartitioned;
