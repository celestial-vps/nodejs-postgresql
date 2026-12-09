CREATE TABLE product_barcode_aliases (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  barcode varchar(120) NOT NULL,
  label varchar(80),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX product_barcode_aliases_active_barcode_idx
  ON product_barcode_aliases (barcode)
  WHERE active = true;

CREATE INDEX product_barcode_aliases_product_idx
  ON product_barcode_aliases (product_id, active, barcode);
