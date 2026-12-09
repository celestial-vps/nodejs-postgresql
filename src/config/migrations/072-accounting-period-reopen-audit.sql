ALTER TABLE accounting_periods
  DROP CONSTRAINT IF EXISTS accounting_periods_status_check;

ALTER TABLE accounting_periods
  ADD CONSTRAINT accounting_periods_status_check
  CHECK (status IN ('closed', 'open'));

ALTER TABLE accounting_periods
  ADD COLUMN reopened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reopened_at timestamptz,
  ADD COLUMN reopen_reason varchar(500);

CREATE TABLE accounting_period_events (
  id uuid PRIMARY KEY,
  accounting_period_id uuid NOT NULL REFERENCES accounting_periods(id) ON DELETE RESTRICT,
  event_type varchar(12) NOT NULL CHECK (event_type IN ('closed', 'reopened')),
  reason varchar(500),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX accounting_period_events_period_idx
  ON accounting_period_events (accounting_period_id, occurred_at DESC);
