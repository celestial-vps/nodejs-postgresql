INSERT INTO user_roles (id, code, name, active)
VALUES ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7f', 'salesman', 'Salesman', true)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, active = true;

CREATE TABLE customers (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  phone varchar(30),
  email varchar(254),
  address varchar(500),
  notes text,
  salesman_id uuid NOT NULL REFERENCES users(id),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customers_salesman_active_idx ON customers (salesman_id, active);

CREATE TABLE vendors (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  phone varchar(30),
  email varchar(254),
  address varchar(500),
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vendors_name_idx ON vendors (name);

CREATE TABLE raw_materials (
  id uuid PRIMARY KEY,
  sku varchar(80) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  category varchar(100) NOT NULL,
  unit varchar(30) NOT NULL,
  stock numeric(12,3) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reorder_level numeric(12,3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  unit_cost numeric(10,2) NOT NULL CHECK (unit_cost >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX raw_materials_name_idx ON raw_materials (name);

CREATE TABLE purchases (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  purchase_date date NOT NULL,
  invoice_number varchar(120),
  total numeric(12,2) NOT NULL CHECK (total >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchases_date_idx ON purchases (purchase_date);

CREATE TABLE purchase_items (
  id uuid PRIMARY KEY,
  purchase_id uuid NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES raw_materials(id),
  material_name varchar(160) NOT NULL,
  sku varchar(80) NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(10,2) NOT NULL CHECK (unit_cost >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_items_purchase_idx ON purchase_items (purchase_id);

CREATE TABLE inventory_losses (
  id uuid PRIMARY KEY,
  inventory_type varchar(20) NOT NULL CHECK (inventory_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  item_name varchar(160) NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(10,2) NOT NULL CHECK (unit_cost >= 0),
  total_cost numeric(12,2) NOT NULL CHECK (total_cost >= 0),
  reason varchar(20) NOT NULL CHECK (reason IN ('expired', 'damaged')),
  occurred_at date NOT NULL,
  notes text,
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_losses_one_item CHECK (
    (inventory_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (inventory_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE INDEX inventory_losses_occurred_idx ON inventory_losses (occurred_at);

CREATE TABLE equipment (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  category varchar(100) NOT NULL,
  serial_number varchar(120),
  purchase_date date,
  purchase_cost numeric(10,2) NOT NULL CHECK (purchase_cost >= 0),
  location varchar(160),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'disposed')),
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX equipment_active_status_idx ON equipment (active, status);

ALTER TABLE sales ADD COLUMN customer_id uuid REFERENCES customers(id);
CREATE INDEX sales_customer_id_idx ON sales (customer_id);
ALTER TABLE sale_items ADD COLUMN cost_price numeric(10,2);
UPDATE sale_items si SET cost_price = p.cost_price
FROM products p WHERE p.id = si.product_id AND si.cost_price IS NULL;
UPDATE sale_items SET cost_price = 0 WHERE cost_price IS NULL;
ALTER TABLE sale_items ALTER COLUMN cost_price SET NOT NULL;
