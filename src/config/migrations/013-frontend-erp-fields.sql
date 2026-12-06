CREATE TABLE IF NOT EXISTS product_categories (
  id uuid PRIMARY KEY,
  name varchar(100) NOT NULL UNIQUE,
  description varchar(1000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS barcode varchar(120),
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES product_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS brand varchar(100),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_unique_idx
  ON products (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_category_id_idx ON products (category_id);

INSERT INTO product_categories (id, name, active)
SELECT gen_random_uuid(), product_categories.category, true
FROM (
  SELECT DISTINCT trim(category) AS category
  FROM products
  WHERE trim(category) <> ''
) AS product_categories
ON CONFLICT (name) DO NOTHING;

UPDATE products
SET category_id = product_categories.id
FROM product_categories
WHERE products.category_id IS NULL
  AND trim(products.category) = product_categories.name;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS customer_code varchar(40),
  ADD COLUMN IF NOT EXISTS customer_type varchar(20),
  ADD COLUMN IF NOT EXISTS company_name varchar(160),
  ADD COLUMN IF NOT EXISTS latitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS longitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS image_url varchar(500);

CREATE UNIQUE INDEX IF NOT EXISTS customers_customer_code_unique_idx
  ON customers (customer_code) WHERE customer_code IS NOT NULL;
ALTER TABLE customers
  ADD CONSTRAINT customers_customer_type_check
  CHECK (customer_type IS NULL OR customer_type IN ('individual', 'business'));
ALTER TABLE customers
  ADD CONSTRAINT customers_latitude_check
  CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
ALTER TABLE customers
  ADD CONSTRAINT customers_longitude_check
  CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone varchar(30),
  ADD COLUMN IF NOT EXISTS employee_code varchar(40),
  ADD COLUMN IF NOT EXISTS territory varchar(160),
  ADD COLUMN IF NOT EXISTS commission_rate numeric(5,2),
  ADD COLUMN IF NOT EXISTS image_url varchar(500);

CREATE UNIQUE INDEX IF NOT EXISTS users_employee_code_unique_idx
  ON users (employee_code) WHERE employee_code IS NOT NULL;
ALTER TABLE users
  ADD CONSTRAINT users_commission_rate_check
  CHECK (commission_rate IS NULL OR commission_rate BETWEEN 0 AND 100);

ALTER TABLE raw_materials
  ADD COLUMN IF NOT EXISTS barcode varchar(120),
  ADD COLUMN IF NOT EXISTS storage_location varchar(160),
  ADD COLUMN IF NOT EXISTS preferred_vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS raw_materials_barcode_unique_idx
  ON raw_materials (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS raw_materials_preferred_vendor_idx
  ON raw_materials (preferred_vendor_id);

ALTER TABLE equipment
  ADD COLUMN IF NOT EXISTS asset_tag varchar(60),
  ADD COLUMN IF NOT EXISTS manufacturer varchar(100),
  ADD COLUMN IF NOT EXISTS model varchar(100),
  ADD COLUMN IF NOT EXISTS warranty_until date,
  ADD COLUMN IF NOT EXISTS last_maintenance_date date,
  ADD COLUMN IF NOT EXISTS next_maintenance_date date;

CREATE UNIQUE INDEX IF NOT EXISTS equipment_asset_tag_unique_idx
  ON equipment (asset_tag) WHERE asset_tag IS NOT NULL;
