ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS split_bill_group_id uuid,
  ADD COLUMN IF NOT EXISTS split_bill_label varchar(80);

CREATE INDEX IF NOT EXISTS sales_split_bill_group_idx
  ON sales (split_bill_group_id)
  WHERE split_bill_group_id IS NOT NULL;
