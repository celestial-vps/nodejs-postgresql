INSERT INTO accounting_accounts (id, code, name, type, normal_balance, system)
VALUES ('e1400000-0000-4000-8000-00000000000f', '2200', 'Liabilitas Gift Card', 'liability', 'credit', true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE pos_gift_cards (
  id uuid PRIMARY KEY,
  code_hash char(64) NOT NULL UNIQUE,
  last_four char(4) NOT NULL,
  initial_balance numeric(12,2) NOT NULL CHECK (initial_balance > 0),
  balance numeric(12,2) NOT NULL CHECK (balance >= 0 AND balance <= initial_balance),
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  expires_at timestamptz,
  status varchar(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'depleted', 'void')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_gift_cards_customer_idx ON pos_gift_cards (customer_id, created_at DESC);
CREATE INDEX pos_gift_cards_status_idx ON pos_gift_cards (status, expires_at);

CREATE TABLE pos_gift_card_transactions (
  id uuid PRIMARY KEY,
  gift_card_id uuid NOT NULL REFERENCES pos_gift_cards(id),
  transaction_type varchar(12) NOT NULL CHECK (transaction_type IN ('issue', 'redeem')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  balance_after numeric(12,2) NOT NULL CHECK (balance_after >= 0),
  sale_id uuid REFERENCES sales(id),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((transaction_type = 'issue' AND sale_id IS NULL) OR
         (transaction_type = 'redeem' AND sale_id IS NOT NULL))
);
CREATE UNIQUE INDEX pos_gift_card_redemptions_sale_idx
  ON pos_gift_card_transactions (sale_id) WHERE transaction_type = 'redeem';
CREATE INDEX pos_gift_card_transactions_card_idx
  ON pos_gift_card_transactions (gift_card_id, created_at DESC);

ALTER TABLE sales
  ADD COLUMN gift_card_id uuid REFERENCES pos_gift_cards(id) ON DELETE SET NULL,
  ADD COLUMN gift_card_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (gift_card_amount >= 0 AND gift_card_amount <= total);
