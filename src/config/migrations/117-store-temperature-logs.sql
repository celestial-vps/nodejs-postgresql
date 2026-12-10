CREATE TABLE store_temperature_logs (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  area varchar(120) NOT NULL,
  temperature_celsius numeric(5,2) NOT NULL CHECK (temperature_celsius BETWEEN -100 AND 100),
  minimum_celsius numeric(5,2) NOT NULL CHECK (minimum_celsius BETWEEN -100 AND 100),
  maximum_celsius numeric(5,2) NOT NULL CHECK (maximum_celsius BETWEEN -100 AND 100),
  within_range boolean NOT NULL,
  notes text,
  checked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (minimum_celsius < maximum_celsius),
  CHECK (within_range = (temperature_celsius BETWEEN minimum_celsius AND maximum_celsius))
);

CREATE INDEX store_temperature_logs_warehouse_time_idx
  ON store_temperature_logs (warehouse_id, created_at DESC);
