ALTER TABLE customers
  ALTER COLUMN salesman_id DROP NOT NULL;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS customers_user_id_unique_idx
  ON customers (user_id)
  WHERE user_id IS NOT NULL;
