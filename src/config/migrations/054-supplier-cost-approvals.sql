CREATE TABLE supplier_cost_change_requests (
  id uuid PRIMARY KEY,
  raw_material_id uuid NOT NULL REFERENCES raw_materials(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  current_unit_cost numeric(10,2) NOT NULL CHECK (current_unit_cost >= 0),
  proposed_unit_cost numeric(10,2) NOT NULL CHECK (proposed_unit_cost >= 0),
  change_percent numeric(9,4) NOT NULL,
  reason varchar(1000) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note varchar(1000),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (current_unit_cost <> proposed_unit_cost)
);

CREATE UNIQUE INDEX supplier_cost_change_one_pending_material_idx
  ON supplier_cost_change_requests (raw_material_id)
  WHERE status = 'pending';
CREATE INDEX supplier_cost_change_status_created_idx
  ON supplier_cost_change_requests (status, created_at DESC);
