ALTER TABLE pos_business_policies
  ADD COLUMN minimum_margin_percent numeric(5,2) NOT NULL DEFAULT 0
  CHECK (minimum_margin_percent BETWEEN 0 AND 100);
