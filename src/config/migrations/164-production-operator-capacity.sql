ALTER TABLE production_work_orders
  ADD COLUMN estimated_duration_minutes integer NOT NULL DEFAULT 60
  CHECK (estimated_duration_minutes BETWEEN 15 AND 720);
CREATE INDEX production_work_orders_operator_capacity_idx
  ON production_work_orders(operator_id,scheduled_at)
  WHERE operator_id IS NOT NULL AND status IN ('scheduled','in_progress');
