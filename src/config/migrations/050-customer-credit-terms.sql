ALTER TABLE customers
  ADD COLUMN credit_limit numeric(14,2)
    CHECK (credit_limit IS NULL OR credit_limit >= 0),
  ADD COLUMN credit_term_days integer NOT NULL DEFAULT 30
    CHECK (credit_term_days BETWEEN 0 AND 365);
