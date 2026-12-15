CREATE TABLE product_variants (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_product_id uuid NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(attributes) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variants_not_self_check CHECK (product_id <> variant_product_id),
  CONSTRAINT product_variants_product_attributes_unique UNIQUE (product_id, attributes)
);

INSERT INTO product_variants (id, product_id, variant_product_id, attributes, created_at, updated_at)
SELECT gen_random_uuid(), parent_product_id, id, variant_attributes, created_at, updated_at
FROM products
WHERE parent_product_id IS NOT NULL
ON CONFLICT (variant_product_id) DO UPDATE SET
  product_id = EXCLUDED.product_id,
  attributes = EXCLUDED.attributes,
  updated_at = now();

CREATE INDEX product_variants_product_idx ON product_variants(product_id, created_at, id);
