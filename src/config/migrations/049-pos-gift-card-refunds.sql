ALTER TABLE sale_returns
  ADD COLUMN gift_card_refund_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (gift_card_refund_amount >= 0 AND gift_card_refund_amount <= refund_amount);

ALTER TABLE pos_gift_card_transactions
  ADD COLUMN sale_return_id uuid REFERENCES sale_returns(id);

ALTER TABLE pos_gift_card_transactions
  DROP CONSTRAINT IF EXISTS pos_gift_card_transactions_transaction_type_check,
  DROP CONSTRAINT IF EXISTS pos_gift_card_transactions_check,
  ADD CONSTRAINT pos_gift_card_transactions_source_check CHECK (
    (transaction_type = 'issue' AND sale_id IS NULL AND sale_return_id IS NULL) OR
    (transaction_type = 'redeem' AND sale_id IS NOT NULL AND sale_return_id IS NULL) OR
    (transaction_type = 'refund' AND sale_id IS NOT NULL AND sale_return_id IS NOT NULL)
  ),
  ADD CONSTRAINT pos_gift_card_transactions_type_check
    CHECK (transaction_type IN ('issue', 'redeem', 'refund'));

CREATE UNIQUE INDEX pos_gift_card_refunds_return_idx
  ON pos_gift_card_transactions (sale_return_id)
  WHERE transaction_type = 'refund';
