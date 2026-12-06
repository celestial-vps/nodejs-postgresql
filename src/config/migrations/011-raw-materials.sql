CREATE TABLE IF NOT EXISTS raw_materials (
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

CREATE INDEX IF NOT EXISTS raw_materials_name_idx ON raw_materials (name);
