ALTER TABLE inventory_approvals
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

UPDATE inventory_approvals AS approval
SET branch_id = warehouse.branch_id
FROM inventory_locations AS location
JOIN inventory_warehouses AS warehouse ON warehouse.id = location.warehouse_id
WHERE approval.branch_id IS NULL
  AND approval.request_type IN ('adjustment', 'writeoff')
  AND approval.payload->>'locationId' = location.id::text;

UPDATE inventory_approvals AS approval
SET branch_id = warehouse.branch_id
FROM inventory_stocktakes AS stocktake
JOIN inventory_locations AS location ON location.id = stocktake.location_id
JOIN inventory_warehouses AS warehouse ON warehouse.id = location.warehouse_id
WHERE approval.branch_id IS NULL
  AND approval.request_type = 'stocktake'
  AND approval.payload->>'stocktakeId' = stocktake.id::text;

CREATE INDEX IF NOT EXISTS inventory_approvals_branch_status_created_idx
  ON inventory_approvals (branch_id, status, created_at DESC);
