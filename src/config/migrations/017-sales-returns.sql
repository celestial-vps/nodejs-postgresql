CREATE TABLE sale_returns (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id),
  idempotency_key varchar(120) UNIQUE,
  request_hash varchar(64),
  reason varchar(500) NOT NULL,
  refund_payment_method varchar(30) NOT NULL,
  refund_amount numeric(12,2) NOT NULL CHECK (refund_amount >= 0),
  revenue_amount numeric(12,2) NOT NULL CHECK (revenue_amount >= 0),
  tax_amount numeric(12,2) NOT NULL CHECK (tax_amount >= 0),
  restocked_cost numeric(12,2) NOT NULL CHECK (restocked_cost >= 0),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_returns_sale_created_idx ON sale_returns (sale_id, created_at DESC);
CREATE INDEX sale_returns_created_idx ON sale_returns (created_at DESC);

CREATE TABLE sale_return_lines (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES sale_returns(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id),
  source_movement_id uuid REFERENCES inventory_movements(id),
  serial_id uuid REFERENCES inventory_serials(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  restocked boolean NOT NULL DEFAULT false,
  revenue_amount numeric(12,2) NOT NULL CHECK (revenue_amount >= 0),
  tax_amount numeric(12,2) NOT NULL CHECK (tax_amount >= 0),
  cost_amount numeric(12,2) NOT NULL CHECK (cost_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (return_id, source_movement_id)
);
CREATE INDEX sale_return_lines_sale_item_idx ON sale_return_lines (sale_item_id);
CREATE INDEX sale_return_lines_source_movement_idx ON sale_return_lines (source_movement_id)
  WHERE source_movement_id IS NOT NULL;
