ALTER TABLE vendors
  ADD COLUMN portal_user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE supplier_portal_responses (
  id uuid PRIMARY KEY,
  purchase_order_id uuid NOT NULL UNIQUE REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  supplier_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status varchar(12) NOT NULL CHECK (status IN ('accepted', 'rejected')),
  expected_arrival_date date,
  asn_number varchar(120),
  asn_items jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(asn_items) = 'array' AND jsonb_array_length(asn_items) <= 500),
  note varchar(1000),
  idempotency_key varchar(120) NOT NULL UNIQUE,
  request_hash varchar(64) NOT NULL,
  responded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((asn_number IS NULL) = (jsonb_array_length(asn_items) = 0)),
  CHECK (status <> 'rejected' OR (asn_number IS NULL AND expected_arrival_date IS NULL))
);

CREATE INDEX supplier_portal_responses_vendor_date_idx
  ON supplier_portal_responses (vendor_id, responded_at DESC);
