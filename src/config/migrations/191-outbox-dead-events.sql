-- migrate:no-transaction
-- Outbox events that keep failing are parked (dead_at) instead of being retried forever.
-- Runs outside a transaction so the index is built CONCURRENTLY without blocking writes to outbox_events.
-- Every statement is re-runnable; if a CONCURRENTLY build fails it leaves an INVALID index: drop it and rerun.
ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS dead_at timestamptz;
ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS last_error varchar(1000);
CREATE INDEX CONCURRENTLY IF NOT EXISTS outbox_events_deliverable_idx
  ON outbox_events (next_attempt_at) WHERE published_at IS NULL AND dead_at IS NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS outbox_events_dead_idx
  ON outbox_events (dead_at) WHERE dead_at IS NOT NULL;
DROP INDEX CONCURRENTLY IF EXISTS outbox_events_pending_idx;
