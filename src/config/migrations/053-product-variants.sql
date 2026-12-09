ALTER TABLE products
  ADD COLUMN parent_product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  ADD COLUMN variant_attributes jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(variant_attributes) = 'object');

ALTER TABLE products
  ADD CONSTRAINT products_not_own_parent_check
    CHECK (parent_product_id IS NULL OR parent_product_id <> id);

CREATE INDEX products_parent_product_idx
  ON products (parent_product_id)
  WHERE parent_product_id IS NOT NULL;

CREATE UNIQUE INDEX products_parent_variant_attributes_unique
  ON products (parent_product_id, variant_attributes)
  WHERE parent_product_id IS NOT NULL;
