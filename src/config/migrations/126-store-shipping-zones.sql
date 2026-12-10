ALTER TABLE products
  ADD COLUMN IF NOT EXISTS shipping_weight_kg numeric(10,3) NOT NULL DEFAULT 0
  CHECK (shipping_weight_kg >= 0);

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS shipping_amount numeric(10,2) NOT NULL DEFAULT 0
  CHECK (shipping_amount >= 0);

ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_total_check;
ALTER TABLE sales ADD CONSTRAINT sales_total_check
  CHECK (total = subtotal - discount_amount + tax_amount + tip_amount + shipping_amount);

CREATE TABLE IF NOT EXISTS store_shipping_zones (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  postal_prefix varchar(12) NOT NULL UNIQUE CHECK (postal_prefix ~ '^[0-9]{1,10}$'),
  base_fee numeric(12,2) NOT NULL CHECK (base_fee >= 0),
  per_kg_fee numeric(12,2) NOT NULL CHECK (per_kg_fee >= 0),
  eta_min_days integer NOT NULL CHECK (eta_min_days >= 0),
  eta_max_days integer NOT NULL CHECK (eta_max_days >= eta_min_days),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_shipping_zones_active_idx
  ON store_shipping_zones (active, length(postal_prefix) DESC);
