CREATE TABLE inventory_reorder_settings (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id),
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  reorder_point numeric(14,3) NOT NULL CHECK (reorder_point >= 0),
  reorder_quantity numeric(14,3) NOT NULL CHECK (reorder_quantity >= reorder_point),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE UNIQUE INDEX inventory_reorder_product_warehouse_idx
  ON inventory_reorder_settings (warehouse_id, product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_reorder_material_warehouse_idx
  ON inventory_reorder_settings (warehouse_id, raw_material_id) WHERE raw_material_id IS NOT NULL;
