CREATE TABLE purchase_requisitions (
  id uuid PRIMARY KEY,
  reference varchar(40) NOT NULL UNIQUE,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL,
  requested_by uuid NOT NULL REFERENCES users(id),
  needed_by date,
  purpose varchar(1000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_note varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_requisitions_status_created_idx ON purchase_requisitions(status, created_at DESC);

CREATE TABLE purchase_requisition_lines (
  id uuid PRIMARY KEY,
  requisition_id uuid NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES raw_materials(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  estimated_unit_cost numeric(14,2) CHECK (estimated_unit_cost IS NULL OR estimated_unit_cost >= 0),
  notes varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(requisition_id, raw_material_id)
);

CREATE TABLE purchase_rfq_quotes (
  id uuid PRIMARY KEY,
  requisition_id uuid NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  quote_reference varchar(120) NOT NULL,
  quoted_amount numeric(14,2) NOT NULL CHECK (quoted_amount >= 0),
  valid_until date,
  notes varchar(1000),
  attachment_url varchar(1000),
  recorded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(requisition_id, vendor_id, quote_reference)
);
