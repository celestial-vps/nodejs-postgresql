ALTER TABLE users
  ADD COLUMN max_transaction_amount numeric(14,2) CHECK (max_transaction_amount IS NULL OR max_transaction_amount >= 0);
