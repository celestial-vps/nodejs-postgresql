CREATE TABLE supplier_contracts (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  contract_number varchar(80) NOT NULL,
  title varchar(160) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  payment_term_days integer NOT NULL DEFAULT 0 CHECK (payment_term_days BETWEEN 0 AND 365),
  notes varchar(1000),
  status varchar(12) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  UNIQUE (vendor_id, contract_number)
);

CREATE INDEX supplier_contracts_vendor_dates_idx
  ON supplier_contracts (vendor_id, status, start_date, end_date);

CREATE TABLE supplier_contract_lines (
  id uuid PRIMARY KEY,
  contract_id uuid NOT NULL REFERENCES supplier_contracts(id) ON DELETE CASCADE,
  item_type varchar(20) NOT NULL CHECK (item_type IN ('product', 'raw-material')),
  product_id uuid REFERENCES products(id),
  raw_material_id uuid REFERENCES raw_materials(id),
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  CHECK (
    (item_type = 'product' AND product_id IS NOT NULL AND raw_material_id IS NULL) OR
    (item_type = 'raw-material' AND raw_material_id IS NOT NULL AND product_id IS NULL)
  )
);
CREATE UNIQUE INDEX supplier_contract_lines_product_idx
  ON supplier_contract_lines (contract_id, product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX supplier_contract_lines_raw_material_idx
  ON supplier_contract_lines (contract_id, raw_material_id) WHERE raw_material_id IS NOT NULL;

ALTER TABLE purchase_orders
  ADD COLUMN supplier_contract_id uuid REFERENCES supplier_contracts(id),
  ADD COLUMN supplier_payment_term_days integer CHECK (
    supplier_payment_term_days IS NULL OR supplier_payment_term_days BETWEEN 0 AND 365
  );
