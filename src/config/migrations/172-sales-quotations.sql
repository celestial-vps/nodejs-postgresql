CREATE TABLE sales_quotations (
  id uuid PRIMARY KEY,
  quote_number varchar(40) NOT NULL UNIQUE,
  customer_name varchar(160) NOT NULL,
  customer_contact varchar(160),
  issued_on date NOT NULL DEFAULT CURRENT_DATE,
  valid_until date,
  status varchar(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','sent','accepted','rejected','expired')),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines)='array' AND jsonb_array_length(lines)>0),
  subtotal numeric(14,2) NOT NULL CHECK (subtotal>=0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount>=0),
  tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
  tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount>=0),
  total numeric(14,2) NOT NULL CHECK (total>=0),
  notes varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_until>=issued_on)
);
CREATE INDEX sales_quotations_status_date_idx ON sales_quotations(status,issued_on DESC);
