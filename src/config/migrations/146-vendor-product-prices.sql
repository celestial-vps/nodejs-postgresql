CREATE TABLE vendor_product_prices (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, product_id)
);
CREATE INDEX vendor_product_prices_product_idx ON vendor_product_prices(product_id);
