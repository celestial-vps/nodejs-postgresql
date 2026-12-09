CREATE TABLE customer_return_requests (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key varchar(120) NOT NULL UNIQUE,
  request_data jsonb NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decision_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decision_at timestamptz,
  sale_return_id uuid REFERENCES sale_returns(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_return_requests_customer_created_idx
  ON customer_return_requests (customer_id, created_at DESC);
CREATE INDEX customer_return_requests_status_created_idx
  ON customer_return_requests (status, created_at DESC);
CREATE UNIQUE INDEX customer_return_requests_one_pending_per_sale_idx
  ON customer_return_requests (sale_id) WHERE status = 'pending';
