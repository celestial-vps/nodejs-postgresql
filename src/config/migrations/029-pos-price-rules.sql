CREATE TABLE pos_price_rules (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id uuid REFERENCES inventory_warehouses(id) ON DELETE CASCADE,
  channel varchar(20) NOT NULL CHECK (channel IN ('in_store', 'online', 'phone', 'marketplace')),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  effective_from date NOT NULL,
  effective_to date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_from <= effective_to)
);

CREATE INDEX pos_price_rules_lookup_idx
  ON pos_price_rules (product_id, channel, warehouse_id, active, effective_from DESC);

ALTER TABLE sale_items
  ADD COLUMN price_rule_id uuid REFERENCES pos_price_rules(id) ON DELETE SET NULL;
