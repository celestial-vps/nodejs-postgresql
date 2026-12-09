CREATE TABLE sale_exchanges (
  id uuid PRIMARY KEY,
  source_sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  sale_return_id uuid NOT NULL UNIQUE REFERENCES sale_returns(id) ON DELETE RESTRICT,
  replacement_sale_id uuid NOT NULL UNIQUE REFERENCES sales(id) ON DELETE RESTRICT,
  idempotency_key varchar(120) NOT NULL UNIQUE,
  request_hash varchar(64) NOT NULL,
  refund_amount numeric(12, 2) NOT NULL CHECK (refund_amount >= 0),
  store_credit_used numeric(12, 2) NOT NULL CHECK (store_credit_used >= 0 AND store_credit_used <= refund_amount),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sale_exchanges_source_sale_idx ON sale_exchanges (source_sale_id, created_at DESC);
