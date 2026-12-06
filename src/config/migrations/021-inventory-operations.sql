CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id),
  status varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ordered', 'partially_received', 'received', 'cancelled')),
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_date date,
  notes varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expected_date IS NULL OR expected_date >= order_date)
);
CREATE INDEX purchase_orders_status_date_idx ON purchase_orders (status, order_date DESC);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY,
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  ordered_quantity numeric(14,3) NOT NULL CHECK (ordered_quantity > 0),
  received_quantity numeric(14,3) NOT NULL DEFAULT 0
    CHECK (received_quantity >= 0 AND received_quantity <= ordered_quantity),
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX purchase_order_lines_order_idx ON purchase_order_lines (purchase_order_id);
CREATE UNIQUE INDEX purchase_order_lines_product_idx
  ON purchase_order_lines (purchase_order_id, product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX purchase_order_lines_material_idx
  ON purchase_order_lines (purchase_order_id, raw_material_id) WHERE raw_material_id IS NOT NULL;

CREATE TABLE purchase_order_receipts (
  id uuid PRIMARY KEY,
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  invoice_number varchar(120),
  received_date date NOT NULL DEFAULT CURRENT_DATE,
  notes varchar(1000),
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_order_receipts_order_idx
  ON purchase_order_receipts (purchase_order_id, received_date DESC);

CREATE TABLE purchase_order_receipt_lines (
  id uuid PRIMARY KEY,
  receipt_id uuid NOT NULL REFERENCES purchase_order_receipts(id) ON DELETE CASCADE,
  purchase_order_line_id uuid NOT NULL REFERENCES purchase_order_lines(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  lot_number varchar(100),
  expiry_date date,
  serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX purchase_order_receipt_lines_receipt_idx
  ON purchase_order_receipt_lines (receipt_id);

CREATE TABLE supplier_returns (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  status varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'shipped', 'accepted', 'rejected', 'credited', 'cancelled')),
  supplier_reference varchar(120),
  reason varchar(500) NOT NULL,
  notes varchar(1000),
  resolution_note varchar(500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  shipped_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_returns_vendor_status_idx ON supplier_returns (vendor_id, status, created_at DESC);

CREATE TABLE supplier_return_lines (
  id uuid PRIMARY KEY,
  supplier_return_id uuid NOT NULL REFERENCES supplier_returns(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  description varchar(300),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX supplier_return_lines_return_idx ON supplier_return_lines (supplier_return_id);

CREATE TABLE inventory_cycle_count_schedules (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  name varchar(160) NOT NULL,
  frequency_days integer NOT NULL CHECK (frequency_days BETWEEN 1 AND 3650),
  next_due_date date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_cycle_schedules_due_idx
  ON inventory_cycle_count_schedules (next_due_date) WHERE active;

CREATE TABLE inventory_cycle_count_tasks (
  id uuid PRIMARY KEY,
  schedule_id uuid NOT NULL REFERENCES inventory_cycle_count_schedules(id),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  due_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'due'
    CHECK (status IN ('due', 'in_progress', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, due_date)
);
CREATE INDEX inventory_cycle_tasks_status_due_idx
  ON inventory_cycle_count_tasks (status, due_date);

ALTER TABLE inventory_stocktakes
  ADD COLUMN cycle_count_task_id uuid UNIQUE REFERENCES inventory_cycle_count_tasks(id);

ALTER TABLE inventory_lots
  ADD COLUMN is_on_hold boolean NOT NULL DEFAULT false;
ALTER TABLE inventory_serials
  ADD COLUMN is_on_hold boolean NOT NULL DEFAULT false;

CREATE TABLE inventory_recall_events (
  id uuid PRIMARY KEY,
  lot_id uuid REFERENCES inventory_lots(id),
  serial_id uuid REFERENCES inventory_serials(id),
  action varchar(10) NOT NULL CHECK (action IN ('hold', 'release')),
  reason varchar(500) NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lot_id IS NULL) <> (serial_id IS NULL))
);
CREATE INDEX inventory_recall_lot_history_idx ON inventory_recall_events (lot_id, created_at DESC);
CREATE INDEX inventory_recall_serial_history_idx ON inventory_recall_events (serial_id, created_at DESC);

CREATE TABLE fulfillment_orders (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL UNIQUE REFERENCES sales(id),
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'picking', 'packed', 'shipped', 'delivered', 'cancelled')),
  recipient_name varchar(160) NOT NULL,
  delivery_address varchar(1000) NOT NULL,
  carrier varchar(120),
  tracking_number varchar(160),
  notes varchar(500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  picked_at timestamptz,
  packed_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status NOT IN ('shipped', 'delivered') OR (carrier IS NOT NULL AND tracking_number IS NOT NULL))
  )
);
CREATE INDEX fulfillment_orders_status_created_idx ON fulfillment_orders (status, created_at DESC);
