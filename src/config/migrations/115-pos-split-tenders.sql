ALTER TABLE sales
  ADD COLUMN payment_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE sales
  ADD CONSTRAINT sales_payment_breakdown_array_check
  CHECK (jsonb_typeof(payment_breakdown) = 'array');
