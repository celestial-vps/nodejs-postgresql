ALTER TYPE enum_sales_status ADD VALUE IF NOT EXISTS 'voided';

CREATE TABLE IF NOT EXISTS sale_void_requests (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  reason varchar(500) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decision_at timestamptz,
  sale_return_id uuid UNIQUE REFERENCES sale_returns(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'pending' AND decision_at IS NULL AND decision_by IS NULL)
    OR (status IN ('approved', 'rejected') AND decision_at IS NOT NULL AND decision_by IS NOT NULL)),
  CHECK ((status = 'approved' AND sale_return_id IS NOT NULL)
    OR (status != 'approved' AND sale_return_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS sale_void_requests_one_pending_per_sale_idx
  ON sale_void_requests (sale_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS sale_void_requests_status_created_idx
  ON sale_void_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS sale_void_requests_sale_created_idx
  ON sale_void_requests (sale_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pos_transaction_reviews (
  id uuid PRIMARY KEY,
  event_type varchar(12) NOT NULL CHECK (event_type IN ('refund', 'void', 'discount')),
  event_id uuid NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'reviewed' CHECK (status IN ('open', 'reviewed')),
  note varchar(1000) NOT NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_type, event_id),
  CHECK ((status = 'reviewed' AND reviewed_at IS NOT NULL)
    OR (status = 'open' AND reviewed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS pos_transaction_reviews_status_updated_idx
  ON pos_transaction_reviews (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS pos_transaction_review_events (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL REFERENCES pos_transaction_reviews(id) ON DELETE CASCADE,
  status varchar(12) NOT NULL CHECK (status IN ('open', 'reviewed')),
  note varchar(1000) NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pos_transaction_review_events_history_idx
  ON pos_transaction_review_events (review_id, created_at);
