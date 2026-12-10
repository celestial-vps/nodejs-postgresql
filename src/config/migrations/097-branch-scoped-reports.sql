ALTER TABLE inventory_losses
  ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES inventory_locations(id) ON DELETE SET NULL;

ALTER TABLE equipment
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

UPDATE equipment
SET branch_id = 'e3600000-0000-4000-8000-000000000001'
WHERE branch_id IS NULL;

ALTER TABLE equipment
  ALTER COLUMN branch_id SET DEFAULT 'e3600000-0000-4000-8000-000000000001',
  ALTER COLUMN branch_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS equipment_branch_active_idx ON equipment (branch_id, active);
