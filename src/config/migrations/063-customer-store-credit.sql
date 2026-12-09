ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS store_credit_balance numeric(14, 2) NOT NULL DEFAULT 0
  CHECK (store_credit_balance >= 0);

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS store_credit_amount numeric(12, 2) NOT NULL DEFAULT 0
  CHECK (store_credit_amount >= 0);

ALTER TABLE sale_returns
  ADD COLUMN IF NOT EXISTS store_credit_refund_amount numeric(12, 2) NOT NULL DEFAULT 0
  CHECK (store_credit_refund_amount >= 0);

ALTER TABLE sale_returns
  ADD CONSTRAINT sale_returns_credit_refunds_within_total
  CHECK (gift_card_refund_amount + store_credit_refund_amount <= refund_amount);

INSERT INTO accounting_accounts (id, code, name, type, normal_balance, system)
VALUES ('e1400000-0000-4000-8000-000000000010', '2210', 'Liabilitas Store Credit Pelanggan', 'liability', 'credit', true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS customer_store_credit_transactions (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  transaction_type varchar(12) NOT NULL
    CHECK (transaction_type IN ('credit', 'redeem', 'reverse')),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  balance_after numeric(14, 2) NOT NULL CHECK (balance_after >= 0),
  sale_id uuid NULL REFERENCES sales(id) ON DELETE RESTRICT,
  sale_return_id uuid NULL REFERENCES sale_returns(id) ON DELETE RESTRICT,
  created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (transaction_type = 'credit' AND sale_return_id IS NOT NULL AND sale_id IS NULL) OR
    (transaction_type = 'redeem' AND sale_id IS NOT NULL AND sale_return_id IS NULL) OR
    (transaction_type = 'reverse' AND sale_id IS NOT NULL AND sale_return_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS customer_store_credit_return_unique
  ON customer_store_credit_transactions (sale_return_id)
  WHERE transaction_type = 'credit';

CREATE UNIQUE INDEX IF NOT EXISTS customer_store_credit_sale_action_unique
  ON customer_store_credit_transactions (sale_id, transaction_type)
  WHERE sale_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS customer_store_credit_history_idx
  ON customer_store_credit_transactions (customer_id, created_at DESC, id DESC);
