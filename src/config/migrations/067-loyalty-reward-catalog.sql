ALTER TABLE loyalty_transactions
  DROP CONSTRAINT loyalty_transactions_transaction_type_check;
ALTER TABLE loyalty_transactions
  ADD CONSTRAINT loyalty_transactions_transaction_type_check
  CHECK (transaction_type IN ('earn', 'redeem', 'reverse', 'expire'));

CREATE TABLE loyalty_rewards (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  description varchar(1000) NULL,
  points_cost integer NOT NULL CHECK (points_cost > 0),
  quota integer NOT NULL CHECK (quota > 0),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0 AND redemption_count <= quota),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at > starts_at)
);

CREATE INDEX loyalty_rewards_active_window_idx
  ON loyalty_rewards (starts_at, expires_at)
  WHERE active;

CREATE TABLE loyalty_reward_redemptions (
  id uuid PRIMARY KEY,
  reward_id uuid NOT NULL REFERENCES loyalty_rewards(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  loyalty_transaction_id uuid NOT NULL UNIQUE REFERENCES loyalty_transactions(id) ON DELETE RESTRICT,
  idempotency_key varchar(120) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled')),
  fulfilled_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  fulfilled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, idempotency_key)
);

CREATE INDEX loyalty_reward_redemptions_customer_idx
  ON loyalty_reward_redemptions (customer_id, created_at DESC);
