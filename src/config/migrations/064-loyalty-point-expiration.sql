CREATE TABLE loyalty_point_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  source_transaction_id uuid NULL REFERENCES loyalty_transactions(id) ON DELETE SET NULL,
  earned_points integer NOT NULL CHECK (earned_points > 0),
  remaining_points integer NOT NULL CHECK (remaining_points >= 0 AND remaining_points <= earned_points),
  expires_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX loyalty_point_lots_source_transaction_idx
  ON loyalty_point_lots (source_transaction_id)
  WHERE source_transaction_id IS NOT NULL;
CREATE INDEX loyalty_point_lots_expiry_idx
  ON loyalty_point_lots (expires_at, customer_id)
  WHERE remaining_points > 0 AND expires_at IS NOT NULL;

CREATE TABLE loyalty_point_redemption_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_transaction_id uuid NOT NULL REFERENCES loyalty_transactions(id) ON DELETE CASCADE,
  lot_id uuid NOT NULL REFERENCES loyalty_point_lots(id) ON DELETE RESTRICT,
  points integer NOT NULL CHECK (points > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (loyalty_transaction_id, lot_id)
);

CREATE INDEX loyalty_point_redemption_allocations_lot_idx
  ON loyalty_point_redemption_allocations (lot_id);

INSERT INTO loyalty_point_lots (customer_id, earned_points, remaining_points, expires_at)
SELECT id, loyalty_points, loyalty_points, NULL
FROM customers
WHERE loyalty_points > 0;
