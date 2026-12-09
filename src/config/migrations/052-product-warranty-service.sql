ALTER TABLE products
  ADD COLUMN warranty_days integer NOT NULL DEFAULT 0
    CHECK (warranty_days BETWEEN 0 AND 3650);

ALTER TABLE sale_items
  ADD COLUMN warranty_days integer NOT NULL DEFAULT 0
    CHECK (warranty_days BETWEEN 0 AND 3650);

CREATE TABLE product_warranty_claims (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  idempotency_key varchar(120) NOT NULL UNIQUE,
  request_hash varchar(64) NOT NULL,
  issue_description varchar(2000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'inspection', 'repairing', 'ready', 'completed', 'rejected')),
  resolution_notes varchar(1000),
  resolved_at timestamptz,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX product_warranty_claims_customer_created_idx
  ON product_warranty_claims (customer_id, created_at DESC);
CREATE INDEX product_warranty_claims_status_created_idx
  ON product_warranty_claims (status, created_at DESC);
CREATE INDEX product_warranty_claims_sale_item_idx
  ON product_warranty_claims (sale_item_id, status);

CREATE TABLE product_warranty_claim_events (
  id uuid PRIMARY KEY,
  claim_id uuid NOT NULL REFERENCES product_warranty_claims(id) ON DELETE CASCADE,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  note varchar(1000),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_status IS NULL OR from_status IN ('submitted', 'inspection', 'repairing', 'ready', 'completed', 'rejected')),
  CHECK (to_status IN ('submitted', 'inspection', 'repairing', 'ready', 'completed', 'rejected'))
);

CREATE INDEX product_warranty_claim_events_history_idx
  ON product_warranty_claim_events (claim_id, created_at, id);
