CREATE TABLE production_recipes (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  output_quantity numeric(14,3) NOT NULL CHECK (output_quantity > 0),
  notes varchar(500),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE production_recipe_materials (
  id uuid PRIMARY KEY,
  recipe_id uuid NOT NULL REFERENCES production_recipes(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  UNIQUE (recipe_id, raw_material_id)
);

ALTER TABLE production_runs
  ADD COLUMN recipe_id uuid REFERENCES production_recipes(id) ON DELETE SET NULL;

CREATE INDEX production_recipes_active_name_idx ON production_recipes(active, name);
