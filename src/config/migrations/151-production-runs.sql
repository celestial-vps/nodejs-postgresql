CREATE TABLE production_runs (
  id uuid PRIMARY KEY,
  reference varchar(80) NOT NULL UNIQUE,
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  notes varchar(500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE production_material_lines (
  id uuid PRIMARY KEY,
  production_run_id uuid NOT NULL REFERENCES production_runs(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0)
);
CREATE TABLE production_equipment_lines (
  id uuid PRIMARY KEY,
  production_run_id uuid NOT NULL REFERENCES production_runs(id) ON DELETE CASCADE,
  equipment_id uuid NOT NULL REFERENCES equipment(id)
);
CREATE INDEX production_runs_created_idx ON production_runs(created_at DESC);
