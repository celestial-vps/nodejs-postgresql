ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS tip_amount numeric(10, 2) NOT NULL DEFAULT 0
  CHECK (tip_amount >= 0);

ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_total_check;
ALTER TABLE sales ADD CONSTRAINT sales_total_check
  CHECK (total = subtotal - discount_amount + tax_amount + tip_amount);

INSERT INTO accounting_accounts (id, code, name, type, normal_balance, system)
VALUES ('e1400000-0000-4000-8000-000000000011', '2220', 'Liabilitas Tip Staf', 'liability', 'credit', true)
ON CONFLICT (code) DO NOTHING;
