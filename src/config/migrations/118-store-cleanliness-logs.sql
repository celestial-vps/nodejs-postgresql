CREATE TABLE store_cleanliness_logs (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  area varchar(120) NOT NULL,
  condition varchar(20) NOT NULL CHECK (condition IN ('clean', 'needs_attention')),
  notes text,
  checked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_cleanliness_logs_warehouse_time_idx
  ON store_cleanliness_logs (warehouse_id, created_at DESC);
