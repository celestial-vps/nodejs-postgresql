ALTER TABLE inventory_locations
  ADD COLUMN location_type varchar(20) NOT NULL DEFAULT 'storage'
    CHECK (location_type IN ('storage', 'bin', 'receiving', 'shipping')),
  ADD COLUMN parent_location_id uuid REFERENCES inventory_locations(id);

CREATE INDEX inventory_locations_type_idx
  ON inventory_locations (warehouse_id, location_type, active);

CREATE TABLE inventory_reservations (
  id uuid PRIMARY KEY,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  status varchar(20) NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'backordered', 'released')),
  reference varchar(120),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  allocated_at timestamptz,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_reservations_status_idx
  ON inventory_reservations (status, created_at DESC);
CREATE INDEX inventory_reservations_location_idx
  ON inventory_reservations (location_id, item_type);

CREATE TABLE inventory_putaway_tasks (
  id uuid PRIMARY KEY,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  from_location_id uuid NOT NULL REFERENCES inventory_locations(id),
  bin_location_id uuid NOT NULL REFERENCES inventory_locations(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'cancelled')),
  reference varchar(120),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_location_id <> bin_location_id),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_putaway_status_idx
  ON inventory_putaway_tasks (status, created_at DESC);
