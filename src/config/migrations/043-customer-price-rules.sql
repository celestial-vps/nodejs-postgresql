ALTER TABLE pos_price_rules
  ADD COLUMN customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  ADD COLUMN minimum_quantity integer NOT NULL DEFAULT 1 CHECK (minimum_quantity > 0);

CREATE INDEX pos_price_rules_customer_scope_idx
  ON pos_price_rules (product_id, customer_id, channel, warehouse_id, active, effective_from DESC);
