ALTER TABLE inventory_warehouses
  ADD COLUMN IF NOT EXISTS capacity_quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS capacity_alert_threshold numeric(5,2) NOT NULL DEFAULT 90;

ALTER TABLE inventory_locations
  ADD COLUMN IF NOT EXISTS capacity_quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS capacity_alert_threshold numeric(5,2) NOT NULL DEFAULT 90;

ALTER TABLE inventory_cycle_count_tasks
  ADD COLUMN IF NOT EXISTS risk_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_warehouses_capacity_quantity_check') THEN
    ALTER TABLE inventory_warehouses ADD CONSTRAINT inventory_warehouses_capacity_quantity_check
      CHECK (capacity_quantity IS NULL OR capacity_quantity > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_warehouses_capacity_threshold_check') THEN
    ALTER TABLE inventory_warehouses ADD CONSTRAINT inventory_warehouses_capacity_threshold_check
      CHECK (capacity_alert_threshold BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_locations_capacity_quantity_check') THEN
    ALTER TABLE inventory_locations ADD CONSTRAINT inventory_locations_capacity_quantity_check
      CHECK (capacity_quantity IS NULL OR capacity_quantity > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_locations_capacity_threshold_check') THEN
    ALTER TABLE inventory_locations ADD CONSTRAINT inventory_locations_capacity_threshold_check
      CHECK (capacity_alert_threshold BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cycle_count_risk_score_check') THEN
    ALTER TABLE inventory_cycle_count_tasks ADD CONSTRAINT inventory_cycle_count_risk_score_check
      CHECK (risk_score BETWEEN 0 AND 100);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS inventory_operation_requests (
  operation varchar(32) NOT NULL CHECK (operation IN ('stocktake', 'purchase_receipt')),
  idempotency_key uuid NOT NULL,
  request_hash char(64) NOT NULL,
  entity_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operation, idempotency_key)
);

CREATE INDEX IF NOT EXISTS inventory_operation_requests_created_idx
  ON inventory_operation_requests (created_at);
