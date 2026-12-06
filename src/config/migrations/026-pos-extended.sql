CREATE TABLE cashier_shifts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  warehouse_id uuid REFERENCES inventory_warehouses(id),
  status varchar(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_float numeric(12,2) NOT NULL CHECK (opening_float >= 0),
  expected_cash numeric(12,2),
  counted_cash numeric(12,2),
  cash_difference numeric(12,2),
  opening_note varchar(500),
  closing_note varchar(500),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open' AND closed_at IS NULL) OR (status = 'closed' AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX cashier_shifts_one_open_per_user_idx
  ON cashier_shifts (user_id) WHERE status = 'open';
CREATE INDEX cashier_shifts_opened_at_idx ON cashier_shifts (opened_at DESC);

ALTER TABLE sales
  ADD COLUMN cashier_shift_id uuid REFERENCES cashier_shifts(id) ON DELETE SET NULL,
  ADD COLUMN channel varchar(20) NOT NULL DEFAULT 'in_store'
    CHECK (channel IN ('in_store', 'online', 'phone', 'marketplace')),
  ADD COLUMN fulfillment_type varchar(12) NOT NULL DEFAULT 'counter'
    CHECK (fulfillment_type IN ('counter', 'pickup', 'delivery')),
  ADD COLUMN promotion_id uuid,
  ADD COLUMN coupon_code varchar(40),
  ADD COLUMN payment_reference varchar(160),
  ADD COLUMN loyalty_points_redeemed integer NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0),
  ADD COLUMN loyalty_points_earned integer NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0),
  ADD COLUMN fulfillment_details jsonb;
CREATE INDEX sales_channel_created_at_idx ON sales (channel, created_at DESC);
CREATE INDEX sales_cashier_shift_idx ON sales (cashier_shift_id, created_at);
CREATE INDEX sales_payment_reference_idx ON sales (payment_reference) WHERE payment_reference IS NOT NULL;

ALTER TABLE customers
  ADD COLUMN loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  ADD COLUMN membership_tier varchar(20) NOT NULL DEFAULT 'standard'
    CHECK (membership_tier IN ('standard', 'silver', 'gold', 'platinum'));

CREATE TABLE pos_promotions (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  code varchar(40),
  promotion_type varchar(16) NOT NULL CHECK (promotion_type IN ('percent', 'amount', 'fixed_price')),
  value numeric(10,2) NOT NULL CHECK (value >= 0),
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,
  minimum_subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_subtotal >= 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  max_redemptions integer CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK ((promotion_type = 'fixed_price' AND product_id IS NOT NULL) OR promotion_type <> 'fixed_price')
);
CREATE UNIQUE INDEX pos_promotions_code_ci_idx ON pos_promotions (upper(code)) WHERE code IS NOT NULL;
CREATE INDEX pos_promotions_active_window_idx ON pos_promotions (active, starts_at, ends_at);
ALTER TABLE sales
  ADD CONSTRAINT sales_promotion_id_fk FOREIGN KEY (promotion_id) REFERENCES pos_promotions(id) ON DELETE SET NULL;
ALTER TABLE sale_items
  ADD COLUMN promotion_id uuid REFERENCES pos_promotions(id) ON DELETE SET NULL;

CREATE TABLE loyalty_transactions (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id),
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  points integer NOT NULL CHECK (points <> 0),
  transaction_type varchar(12) NOT NULL CHECK (transaction_type IN ('earn', 'redeem', 'reverse')),
  description varchar(300) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sale_id, transaction_type)
);
CREATE INDEX loyalty_transactions_customer_idx ON loyalty_transactions (customer_id, created_at DESC);

CREATE TABLE payment_settlement_imports (
  id uuid PRIMARY KEY,
  source_name varchar(120) NOT NULL,
  imported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL DEFAULT 0,
  matched_count integer NOT NULL DEFAULT 0,
  unmatched_count integer NOT NULL DEFAULT 0
);
CREATE TABLE payment_settlement_rows (
  id uuid PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES payment_settlement_imports(id) ON DELETE CASCADE,
  row_number integer NOT NULL,
  external_reference varchar(160) NOT NULL,
  payment_method varchar(30) NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  paid_at timestamptz,
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  status varchar(16) NOT NULL CHECK (status IN ('matched', 'amount_mismatch', 'unmatched')),
  note varchar(300),
  UNIQUE (import_id, row_number)
);
CREATE INDEX payment_settlement_rows_status_idx ON payment_settlement_rows (status, import_id);

CREATE TABLE pos_offline_submissions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  idempotency_key varchar(120) NOT NULL,
  request_hash varchar(64) NOT NULL,
  payload jsonb NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'syncing', 'submitted', 'payment_pending', 'completed', 'failed')),
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  error_code varchar(80),
  error_message varchar(500),
  attempts integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX pos_offline_submissions_user_status_idx ON pos_offline_submissions (user_id, status, created_at DESC);

ALTER TABLE fulfillment_orders
  ADD COLUMN fulfillment_type varchar(12) NOT NULL DEFAULT 'delivery'
    CHECK (fulfillment_type IN ('pickup', 'delivery')),
  ADD COLUMN pickup_location varchar(240),
  ADD COLUMN pickup_window_start timestamptz,
  ADD COLUMN pickup_window_end timestamptz;
ALTER TABLE fulfillment_orders ALTER COLUMN delivery_address DROP NOT NULL;
ALTER TABLE fulfillment_orders ALTER COLUMN recipient_name DROP NOT NULL;
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'fulfillment_orders'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) LIKE '%status%'
        OR pg_get_constraintdef(oid) LIKE '%carrier%'
      )
  LOOP
    EXECUTE format('ALTER TABLE fulfillment_orders DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;
ALTER TABLE fulfillment_orders
  ADD CONSTRAINT fulfillment_orders_status_check
    CHECK (status IN ('pending', 'picking', 'packed', 'ready', 'shipped', 'delivered', 'collected', 'cancelled')),
  ADD CONSTRAINT fulfillment_orders_tracking_check
    CHECK (fulfillment_type <> 'delivery' OR status NOT IN ('shipped', 'delivered') OR (carrier IS NOT NULL AND tracking_number IS NOT NULL));
ALTER TABLE fulfillment_orders
  ADD CONSTRAINT fulfillment_orders_destination_check CHECK (
    (fulfillment_type = 'pickup' AND pickup_location IS NOT NULL) OR
    (fulfillment_type = 'delivery' AND recipient_name IS NOT NULL AND delivery_address IS NOT NULL)
  );
