CREATE TABLE customer_privacy_requests (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_type varchar(12) NOT NULL CHECK (request_type IN ('access', 'erasure')),
  status varchar(12) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'rejected', 'completed')),
  reason varchar(1000),
  decision_note varchar(1000),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  last_exported_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_privacy_requests_customer_idx
  ON customer_privacy_requests (customer_id, created_at DESC);
CREATE INDEX customer_privacy_requests_status_idx
  ON customer_privacy_requests (status, created_at);
CREATE UNIQUE INDEX customer_privacy_requests_one_open_type_idx
  ON customer_privacy_requests (customer_id, request_type)
  WHERE status IN ('submitted', 'approved');

CREATE TABLE customer_privacy_retention_policies (
  data_category varchar(40) PRIMARY KEY,
  retention_days integer NOT NULL CHECK (retention_days BETWEEN 1 AND 36500),
  legal_basis varchar(500) NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
