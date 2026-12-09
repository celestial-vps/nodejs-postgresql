CREATE TABLE payment_disputes (
  id uuid PRIMARY KEY,
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  payment_reference varchar(160) NOT NULL,
  provider_reference varchar(160),
  payment_method varchar(30) NOT NULL
    CHECK (payment_method IN ('qris', 'edc', 'card', 'bank_transfer', 'other')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason varchar(500) NOT NULL,
  evidence_summary varchar(2000) NOT NULL,
  response_due_at timestamptz NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'submitted', 'won', 'lost', 'withdrawn')),
  resolution_note varchar(1000),
  resolved_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('won', 'lost', 'withdrawn') AND resolved_at IS NOT NULL AND resolution_note IS NOT NULL)
    OR (status IN ('open', 'submitted') AND resolved_at IS NULL))
);
CREATE INDEX payment_disputes_status_due_idx ON payment_disputes (status, response_due_at);
CREATE INDEX payment_disputes_sale_idx ON payment_disputes (sale_id) WHERE sale_id IS NOT NULL;

CREATE TABLE payment_dispute_events (
  id uuid PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES payment_disputes(id) ON DELETE CASCADE,
  event_type varchar(20) NOT NULL CHECK (event_type IN ('created', 'status_changed')),
  previous_status varchar(12),
  status varchar(12) NOT NULL CHECK (status IN ('open', 'submitted', 'won', 'lost', 'withdrawn')),
  note varchar(1000),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_dispute_events_history_idx ON payment_dispute_events (dispute_id, created_at);
