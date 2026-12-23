ALTER TABLE production_work_orders
  ADD COLUMN equipment_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[];
CREATE INDEX production_work_orders_equipment_capacity_gin_idx
  ON production_work_orders USING gin(equipment_ids)
  WHERE status IN ('scheduled','in_progress');
