CREATE TABLE inventory_approvals (
  id uuid PRIMARY KEY,
  request_type varchar(20) NOT NULL CHECK (request_type IN ('adjustment', 'writeoff', 'stocktake')),
  payload jsonb NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid NOT NULL REFERENCES users(id),
  decision_by uuid REFERENCES users(id),
  decision_at timestamptz,
  decision_note varchar(500),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'pending' AND decision_by IS NULL AND decision_at IS NULL) OR
    (status IN ('approved', 'rejected') AND decision_by IS NOT NULL AND decision_at IS NOT NULL)
  )
);
CREATE INDEX inventory_approvals_status_created_idx
  ON inventory_approvals (status, created_at DESC);
CREATE INDEX inventory_approvals_requester_idx
  ON inventory_approvals (requested_by, created_at DESC);
