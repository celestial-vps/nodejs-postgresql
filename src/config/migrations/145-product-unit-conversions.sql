CREATE TABLE product_unit_conversions (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_name varchar(30) NOT NULL,
  base_quantity integer NOT NULL CHECK (base_quantity > 1),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_unit_conversions_name_check CHECK (length(trim(unit_name)) > 0),
  UNIQUE (product_id, unit_name)
);

CREATE INDEX product_unit_conversions_product_active_idx
  ON product_unit_conversions (product_id, active, unit_name);
