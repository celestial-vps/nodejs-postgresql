ALTER TABLE inventory_locations
  DROP CONSTRAINT IF EXISTS inventory_locations_location_type_check;
ALTER TABLE inventory_locations
  ADD CONSTRAINT inventory_locations_location_type_check
    CHECK (location_type IN ('storage', 'bin', 'receiving', 'shipping', 'quarantine', 'transit'));

ALTER TABLE inventory_reservations
  DROP CONSTRAINT IF EXISTS inventory_reservations_status_check;
ALTER TABLE inventory_reservations
  ADD COLUMN sale_id uuid REFERENCES sales(id),
  ADD COLUMN serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN fulfilled_at timestamptz,
  ADD CONSTRAINT inventory_reservations_status_check
    CHECK (status IN ('reserved', 'backordered', 'released', 'checkout', 'fulfilled'));
CREATE INDEX inventory_reservations_sale_idx
  ON inventory_reservations (sale_id) WHERE sale_id IS NOT NULL;
ALTER TABLE inventory_serials
  DROP CONSTRAINT IF EXISTS inventory_serials_status_check;
ALTER TABLE inventory_serials
  ADD CONSTRAINT inventory_serials_status_check
    CHECK (status IN ('available', 'reserved', 'sold', 'returned', 'written_off'));

ALTER TABLE purchase_order_receipts
  ADD COLUMN landed_cost_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (landed_cost_amount >= 0),
  ADD COLUMN landed_cost_basis varchar(10) NOT NULL DEFAULT 'value'
    CHECK (landed_cost_basis = 'value');
ALTER TABLE purchase_order_receipt_lines
  ADD COLUMN base_unit_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (base_unit_cost >= 0),
  ADD COLUMN landed_cost_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (landed_cost_amount >= 0);
UPDATE purchase_order_receipt_lines SET base_unit_cost = unit_cost;
ALTER TABLE purchase_order_receipt_lines
  ALTER COLUMN unit_cost TYPE numeric(14,4);

CREATE TABLE inventory_quality_inspections (
  id uuid PRIMARY KEY,
  purchase_order_receipt_id uuid NOT NULL UNIQUE REFERENCES purchase_order_receipts(id),
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id),
  quarantine_location_id uuid NOT NULL REFERENCES inventory_locations(id),
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_quality_inspections_status_idx
  ON inventory_quality_inspections (status, created_at DESC);

CREATE TABLE inventory_quality_inspection_lines (
  id uuid PRIMARY KEY,
  inspection_id uuid NOT NULL REFERENCES inventory_quality_inspections(id) ON DELETE CASCADE,
  receipt_line_id uuid NOT NULL UNIQUE REFERENCES purchase_order_receipt_lines(id),
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected')),
  decision_note varchar(500),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_quality_inspection_lines_idx
  ON inventory_quality_inspection_lines (inspection_id, status);

CREATE TABLE inventory_transfer_orders (
  id uuid PRIMARY KEY,
  source_location_id uuid NOT NULL REFERENCES inventory_locations(id),
  destination_location_id uuid NOT NULL REFERENCES inventory_locations(id),
  transit_location_id uuid REFERENCES inventory_locations(id),
  status varchar(20) NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'approved', 'rejected', 'dispatched', 'received', 'cancelled')),
  requested_by uuid NOT NULL REFERENCES users(id),
  decision_by uuid REFERENCES users(id),
  notes varchar(500),
  decision_note varchar(500),
  dispatched_at timestamptz,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_location_id <> destination_location_id)
);
CREATE INDEX inventory_transfer_orders_status_idx
  ON inventory_transfer_orders (status, created_at DESC);

CREATE TABLE inventory_transfer_order_lines (
  id uuid PRIMARY KEY,
  transfer_order_id uuid NOT NULL REFERENCES inventory_transfer_orders(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_transfer_order_lines_idx
  ON inventory_transfer_order_lines (transfer_order_id);
