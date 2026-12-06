CREATE TABLE inventory_warehouses (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  is_pos_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX inventory_one_default_pos_warehouse_idx
  ON inventory_warehouses (is_pos_default) WHERE is_pos_default;

CREATE TABLE inventory_locations (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id),
  code varchar(40) NOT NULL,
  name varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, code)
);

CREATE TABLE inventory_settings (
  id varchar(40) PRIMARY KEY,
  default_warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE inventory_events (
  id uuid PRIMARY KEY,
  event_type varchar(30) NOT NULL CHECK (event_type IN (
    'opening', 'receipt', 'sale', 'sale_release', 'transfer', 'adjustment',
    'stocktake', 'writeoff', 'return'
  )),
  reference varchar(120),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  notes varchar(500),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_events_occurred_idx ON inventory_events (occurred_at DESC, id);

CREATE TABLE inventory_balances (
  id uuid PRIMARY KEY,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  on_hand numeric(14,3) NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved numeric(14,3) NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= on_hand),
  average_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE UNIQUE INDEX inventory_product_location_balance_idx
  ON inventory_balances (product_id, location_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_material_location_balance_idx
  ON inventory_balances (raw_material_id, location_id) WHERE raw_material_id IS NOT NULL;
CREATE INDEX inventory_balance_location_idx ON inventory_balances (location_id, item_type);

CREATE TABLE inventory_lots (
  id uuid PRIMARY KEY,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  lot_number varchar(100) NOT NULL,
  expiry_date date,
  received_quantity numeric(14,3) NOT NULL CHECK (received_quantity > 0),
  on_hand numeric(14,3) NOT NULL CHECK (on_hand >= 0 AND on_hand <= received_quantity),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_lots_fefo_idx
  ON inventory_lots (location_id, product_id, expiry_date, received_at)
  WHERE product_id IS NOT NULL AND on_hand > 0;
CREATE INDEX inventory_lots_material_fefo_idx
  ON inventory_lots (location_id, raw_material_id, expiry_date, received_at)
  WHERE raw_material_id IS NOT NULL AND on_hand > 0;

CREATE TABLE inventory_serials (
  id uuid PRIMARY KEY,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  lot_id uuid REFERENCES inventory_lots(id),
  serial_number varchar(160) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'sold', 'returned', 'written_off')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE UNIQUE INDEX inventory_serial_product_unique_idx
  ON inventory_serials (product_id, serial_number) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_serial_material_unique_idx
  ON inventory_serials (raw_material_id, serial_number) WHERE raw_material_id IS NOT NULL;
CREATE INDEX inventory_serial_available_idx ON inventory_serials (location_id, status);

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES inventory_events(id),
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  lot_id uuid REFERENCES inventory_lots(id),
  serial_id uuid REFERENCES inventory_serials(id),
  quantity_delta numeric(14,3) NOT NULL CHECK (quantity_delta <> 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  value_delta numeric(14,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_movements_event_idx ON inventory_movements (event_id);
CREATE INDEX inventory_movements_item_idx ON inventory_movements (item_type, product_id, raw_material_id, created_at DESC);
CREATE INDEX inventory_movements_location_idx ON inventory_movements (location_id, created_at DESC);

CREATE TABLE inventory_stocktakes (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  count_date date NOT NULL,
  notes varchar(500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE inventory_stocktake_lines (
  id uuid PRIMARY KEY,
  stocktake_id uuid NOT NULL REFERENCES inventory_stocktakes(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  expected_quantity numeric(14,3) NOT NULL CHECK (expected_quantity >= 0),
  counted_quantity numeric(14,3) NOT NULL CHECK (counted_quantity >= 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  lot_number varchar(100),
  expiry_date date,
  expected_serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  ),
  UNIQUE (stocktake_id, product_id),
  UNIQUE (stocktake_id, raw_material_id)
);

ALTER TABLE products ADD COLUMN tracking_mode varchar(20) NOT NULL DEFAULT 'none'
  CHECK (tracking_mode IN ('none', 'batch_expiry', 'serial_number'));
ALTER TABLE raw_materials ADD COLUMN tracking_mode varchar(20) NOT NULL DEFAULT 'none'
  CHECK (tracking_mode IN ('none', 'batch_expiry', 'serial_number'));
ALTER TABLE sales ADD COLUMN warehouse_id uuid REFERENCES inventory_warehouses(id);
ALTER TABLE purchase_items ADD COLUMN lot_number varchar(100);
ALTER TABLE purchase_items ADD COLUMN expiry_date date;

INSERT INTO inventory_warehouses (id, code, name, is_pos_default)
VALUES ('e1600000-0000-4000-8000-000000000001', 'MAIN', 'Gudang Utama', true);
INSERT INTO inventory_locations (id, warehouse_id, code, name)
VALUES ('e1600000-0000-4000-8000-000000000002', 'e1600000-0000-4000-8000-000000000001', 'MAIN', 'Lokasi Utama');
INSERT INTO inventory_settings (id, default_warehouse_id)
VALUES ('default', 'e1600000-0000-4000-8000-000000000001');

INSERT INTO inventory_balances (id, item_type, product_id, location_id, on_hand, average_cost)
SELECT (md5('inventory-product-balance:' || id::text))::uuid, 'product', id,
       'e1600000-0000-4000-8000-000000000002', stock, cost_price
FROM products WHERE stock > 0;
INSERT INTO inventory_balances (id, item_type, raw_material_id, location_id, on_hand, average_cost)
SELECT (md5('inventory-material-balance:' || id::text))::uuid, 'raw-material', id,
       'e1600000-0000-4000-8000-000000000002', stock, unit_cost
FROM raw_materials WHERE stock > 0;
INSERT INTO inventory_lots (
  id, item_type, product_id, location_id, lot_number, received_quantity, on_hand, unit_cost
)
SELECT (md5('inventory-product-opening-lot:' || id::text))::uuid, 'product', id,
       'e1600000-0000-4000-8000-000000000002', 'OPENING', stock, stock, cost_price
FROM products WHERE stock > 0;
INSERT INTO inventory_lots (
  id, item_type, raw_material_id, location_id, lot_number, received_quantity, on_hand, unit_cost
)
SELECT (md5('inventory-material-opening-lot:' || id::text))::uuid, 'raw-material', id,
       'e1600000-0000-4000-8000-000000000002', 'OPENING', stock, stock, unit_cost
FROM raw_materials WHERE stock > 0;

INSERT INTO inventory_events (id, event_type, reference, notes)
VALUES ('e1600000-0000-4000-8000-000000000003', 'opening', 'MIGRATION-016', 'Saldo stok awal saat ledger inventory diaktifkan');
INSERT INTO inventory_movements (id, event_id, item_type, product_id, location_id, lot_id, quantity_delta, unit_cost, value_delta)
SELECT (md5('inventory-product-opening:' || id::text))::uuid,
       'e1600000-0000-4000-8000-000000000003', 'product', id,
       'e1600000-0000-4000-8000-000000000002',
       (md5('inventory-product-opening-lot:' || id::text))::uuid, stock, cost_price,
       round(stock * cost_price, 2)
FROM products WHERE stock > 0;
INSERT INTO inventory_movements (id, event_id, item_type, raw_material_id, location_id, lot_id, quantity_delta, unit_cost, value_delta)
SELECT (md5('inventory-material-opening:' || id::text))::uuid,
       'e1600000-0000-4000-8000-000000000003', 'raw-material', id,
       'e1600000-0000-4000-8000-000000000002',
       (md5('inventory-material-opening-lot:' || id::text))::uuid, stock, unit_cost,
       round(stock * unit_cost, 2)
FROM raw_materials WHERE stock > 0;
